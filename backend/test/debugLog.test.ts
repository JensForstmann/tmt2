import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { IMatch, IMatchCreateDto } from '../../common';
import { FakeRconServer } from './fakeRconServer';
import { TestBackend, waitFor } from './testBackend';

const RCON_PASSWORD = 'secret';
const GLOBAL = `Bearer ${TestBackend.TOKEN}`;
const DEBUG_LOG = { TMT_DEBUG_LOG: 'true' };
/** `2026-12-22T19:48:11.749Z GAME  <line>`: the text starts in column 31 */
const LINE_PATTERN = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z (GAME |MATCH|TMT {2}) /;

describe('debug log', () => {
	let backend: TestBackend | undefined;
	let gameServer: FakeRconServer | undefined;

	afterEach(async () => {
		await backend?.kill();
		await gameServer?.stop();
		backend = undefined;
		gameServer = undefined;
	});

	const start = async (env: Record<string, string> = DEBUG_LOG, storageFolder?: string) => {
		gameServer ??= await FakeRconServer.start(RCON_PASSWORD);
		backend = await TestBackend.start(storageFolder, env);
		return backend;
	};

	const getBackend = () => {
		assert.ok(backend);
		return backend;
	};

	const createMatch = async () => {
		assert.ok(gameServer);
		const dto: IMatchCreateDto = {
			mapPool: ['de_dust2'],
			teamA: { name: 'Alpha' },
			teamB: { name: 'Beta' },
			electionSteps: [{ map: { mode: 'AGREE' }, side: { mode: 'KNIFE' } }],
			gameServer: { ip: '127.0.0.1', port: gameServer.port, rconPassword: RCON_PASSWORD },
		};
		const response = await getBackend().request('POST', '/api/matches', {
			token: GLOBAL,
			body: dto,
		});
		assert.equal(response.status, 201);
		return response.body as IMatch;
	};

	const sendLog = async (matchId: string, secret: string, body: string) =>
		(
			await getBackend().request('POST', `/api/matches/${matchId}/server/log/${secret}`, {
				body,
			})
		).status;

	const getFile = (matchId: string) =>
		path.join(getBackend().storageFolder, 'debug-logs', `${matchId}.log`);

	const readLines = (matchId: string) => {
		const file = getFile(matchId);
		return existsSync(file) ? readFileSync(file, 'utf8').split('\n').slice(0, -1) : [];
	};

	/** Lines without timestamp, but with prefix */
	const readEntries = (matchId: string) => readLines(matchId).map((line) => line.slice(25));

	const waitForEntry = (matchId: string, entry: string) =>
		waitFor(() => (readEntries(matchId).includes(entry) ? true : undefined));

	it('writes the game server lines unchanged, the match messages and the TMT events', async () => {
		await start();
		const match = await createMatch();
		const lastLine = '12/22/2026 - 20:00:00.001 - \tanything\r';
		const lines = ['12/22/2026 - 20:00:00.000 - "Console<0>" say "  spaces  "  ', '', lastLine];
		assert.equal(await sendLog(match.id, match.logSecret, `${lines.join('\n')}\n`), 200);
		await waitForEntry(match.id, `GAME  ${lastLine}`);

		const entries = readEntries(match.id);
		assert.match(entries[0] ?? '', /^TMT {3}Debug log opened \(TMT .*, commit .*, build .*\)$/);
		assert.equal(entries[1], 'MATCH Create new match');
		const gameEntries = entries.filter((entry) => entry.startsWith('GAME '));
		assert.deepEqual(
			gameEntries.slice(-3),
			lines.map((line) => `GAME  ${line}`)
		);
		for (const line of readLines(match.id)) {
			assert.match(line, LINE_PATTERN);
		}
	});

	it('ignores logs with a wrong secret or for unknown matches', async () => {
		await start();
		const match = await createMatch();
		await sendLog(match.id, 'wrong', 'injected\n');
		await sendLog('unknown', match.logSecret, 'injected\n');
		await sendLog(match.id, match.logSecret, 'valid\n');
		await waitForEntry(match.id, 'GAME  valid');
		assert.ok(!readEntries(match.id).includes('GAME  injected'));
		assert.equal(existsSync(getFile('unknown')), false);
	});

	it('closes the file when the match is stopped', async () => {
		await start();
		const match = await createMatch();
		const response = await getBackend().request('DELETE', `/api/matches/${match.id}`, {
			token: GLOBAL,
		});
		assert.equal(response.status, 204);
		await waitForEntry(match.id, 'TMT   Debug log closed');
		assert.equal(readEntries(match.id).at(-1), 'TMT   Debug log closed');
	});

	it('writes the shutdown and appends to the file after the restart', async () => {
		const { storageFolder } = await start();
		const match = await createMatch();
		assert.equal(await getBackend().stop(), 0);
		const afterShutdown = readEntries(match.id);
		assert.equal(afterShutdown.at(-1), 'TMT   Debug log closed');
		assert.ok(afterShutdown.includes('TMT   Shut down (SIGTERM)'));

		await start(DEBUG_LOG, storageFolder);
		await waitForEntry(match.id, 'MATCH Load match from storage (TMT restarted)');
		const entries = readEntries(match.id);
		assert.deepEqual(entries.slice(0, afterShutdown.length), afterShutdown);
		assert.match(entries[afterShutdown.length] ?? '', /^TMT {3}Debug log opened /);
	});

	it('writes nothing if TMT_DEBUG_LOG is not set', async () => {
		await start({});
		const match = await createMatch();
		assert.equal(await sendLog(match.id, match.logSecret, 'line\n'), 200);
		assert.equal(await getBackend().stop(), 0);
		assert.equal(existsSync(path.join(getBackend().storageFolder, 'debug-logs')), false);
	});
});
