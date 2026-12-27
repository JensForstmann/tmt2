import { ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { AddressInfo, createServer } from 'node:net';
import path from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { getDefined } from '../src/getDefined';

const getFreePort = async () => {
	const server = createServer().listen(0, '127.0.0.1');
	await once(server, 'listening');
	const { port } = server.address() as AddressInfo;
	server.close();
	await once(server, 'close');
	return port;
};

/** Waits until the function returns something. */
export const waitFor = async <T>(fn: () => T | undefined | Promise<T | undefined>): Promise<T> => {
	const deadline = Date.now() + 4000;
	while (Date.now() < deadline) {
		const result = await fn();
		if (result !== undefined) {
			return result;
		}
		await setTimeout(20);
	}
	throw new Error('waited too long');
};

interface IRequestOptions {
	token?: string;
	/** Will be sent as JSON, but as plain text if it's a string. */
	body?: unknown;
}

/**
 * The complete backend, running in its own process with an own storage folder.
 * Time is mocked: it only passes with `tick()`.
 */
export class TestBackend {
	static readonly TOKEN = 'global-token';

	private constructor(
		private readonly process: ChildProcess,
		readonly url: string,
		readonly storageFolder: string
	) {}

	/**
	 * @param storageFolder of a previous backend to simulate a restart, by default a new one
	 * @param env additional environment variables, by default a free port is used
	 */
	static async start(
		storageFolder = TestBackend.createStorageFolder(),
		env: Record<string, string> = {}
	) {
		const port = Number(env['TMT_PORT'] ?? (await getFreePort()));
		const url = `http://127.0.0.1:${port}`;
		const child = spawn(
			process.execPath,
			['--import', 'tsx', '--import', './test/mockTime.ts', 'src/index.ts'],
			{
				stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
				cwd: path.join(__dirname, '..'),
				env: {
					...process.env,
					TMT_STORAGE_FOLDER: storageFolder,
					TMT_PORT: port.toString(),
					TMT_LOG_ADDRESS: url,
					...env,
				},
			}
		);
		// if the tests are aborted
		process.once('exit', () => child.kill());

		let output = '';
		const listening = new Promise<void>((resolve, reject) => {
			const onData = (data: Buffer) => {
				output += data.toString();
				if (output.includes('App listening on port')) {
					resolve();
				}
			};
			child.stdout?.on('data', onData);
			child.stderr?.on('data', onData);
			child.once('exit', () => {
				reject(new Error(`The backend could not be started:\n${output}`));
			});
		});
		await listening;
		return new TestBackend(child, url, storageFolder);
	}

	private static createStorageFolder() {
		// is removed together with the storage folder of the test process, see setup.ts
		const storageFolder = mkdtempSync(
			path.join(getDefined(process.env['TMT_STORAGE_FOLDER']), 'backend-')
		);
		writeFileSync(
			path.join(storageFolder, 'access_tokens.json'),
			JSON.stringify({ [TestBackend.TOKEN]: { comment: 'test' } })
		);
		return storageFolder;
	}

	async tick(milliseconds: number) {
		const done = once(this.process, 'message');
		this.process.send(milliseconds);
		await done;
	}

	/**
	 * Stops the backend like `docker stop` (SIGTERM), so it can save everything before.
	 * @returns exit code
	 */
	async stop() {
		const exit = once(this.process, 'exit');
		this.process.kill('SIGTERM');
		const [code] = (await exit) as [number | null];
		return code;
	}

	/** Kills the backend without a chance to save anything (like a crash). */
	async kill() {
		if (this.process.exitCode !== null || this.process.signalCode !== null) {
			return; // already exited
		}
		const exit = once(this.process, 'exit');
		this.process.kill('SIGKILL');
		await exit;
	}

	/** Sends a HTTP request, the response body is parsed if it's JSON. */
	async request(method: string, pathOrUrl: string, { token, body }: IRequestOptions = {}) {
		const isText = typeof body === 'string';
		const response = await fetch(new URL(pathOrUrl, this.url), {
			method,
			headers: {
				...(token === undefined ? {} : { Authorization: token }),
				...(body === undefined
					? {}
					: { 'Content-Type': isText ? 'text/plain' : 'application/json' }),
			},
			body: body === undefined ? undefined : isText ? body : JSON.stringify(body),
		});
		const text = await response.text();
		const isJson = response.headers.get('Content-Type')?.includes('application/json');
		return {
			status: response.status,
			location: response.headers.get('Location'),
			body: (isJson ? JSON.parse(text) : text) as unknown,
		};
	}
}
