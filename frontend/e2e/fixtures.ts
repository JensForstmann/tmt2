import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test as base, expect, Page } from '@playwright/test';
import { IMatch, IMatchCreateDto, IMatchMapUpdateDto } from '../../common';
import { TestBackend } from '../../backend/test/testBackend';
import { GameServer } from './gameServer';

export { expect };

/** Collects everything which must not happen on a page. */
export const collectProblems = (page: Page) => {
	const problems: string[] = [];
	page.on('pageerror', (error) => problems.push(String(error)));
	page.on('console', (message) => {
		// the last one is a missing translation, see locale.ts
		if (message.type() === 'error' || message.text().startsWith('No entry for')) {
			problems.push(`${message.text()} (${message.location().url})`);
		}
	});
	return problems;
};

/** Logs in like a previous visit, must be called before the page is opened. */
export const logIn = async (page: Page) => {
	await page.addInitScript((token) => {
		localStorage.setItem('TMT_token', token);
	}, TestBackend.TOKEN);
};

/** The real backend, which also serves the built web interface. */
export class Tmt {
	private constructor(
		private backend: TestBackend,
		private readonly port: string
	) {}

	/** @param storageFolder the backend creates its own storage folder in it */
	static async start(storageFolder: string) {
		process.env['TMT_STORAGE_FOLDER'] = storageFolder;
		const backend = await TestBackend.start();
		return new Tmt(backend, new URL(backend.url).port);
	}

	get url() {
		return this.backend.url;
	}

	async api<T>(method: string, apiPath: string, body?: unknown) {
		const response = await this.backend.request(method, `/api${apiPath}`, {
			token: TestBackend.TOKEN,
			body,
		});
		if (response.status >= 400) {
			throw new Error(`${method} ${apiPath}: ${response.status} ${String(response.body)}`);
		}
		return response.body as T;
	}

	async getMatch(id: string) {
		return await this.api<IMatch>('GET', `/matches/${id}`);
	}

	/** Lets time pass for the backend (its clock is mocked) until the condition is true. */
	async tickUntil(condition: () => boolean | Promise<boolean>) {
		await expect
			.poll(
				async () => {
					await this.backend.tick(1000);
					return await condition();
				},
				{ intervals: [20] }
			)
			.toBe(true);
	}

	/** Creates a match on de_dust2 and de_nuke. The first map is live, Alpha is CT. */
	async createLiveMatch(gameServer: GameServer, dto: Partial<IMatchCreateDto> = {}) {
		const { id } = await this.api<IMatch>('POST', '/matches', {
			teamA: { name: 'Alpha' },
			teamB: { name: 'Beta' },
			mapPool: ['de_dust2', 'de_nuke'],
			electionSteps: ['de_dust2', 'de_nuke'].map((map) => ({
				map: { mode: 'FIXED', fixed: map },
				side: { mode: 'FIXED', fixed: 'TEAM_A_CT' },
			})),
			gameServer: gameServer.address,
			...dto,
		} satisfies IMatchCreateDto);
		await this.tickUntil(
			async () => (await this.getMatch(id)).matchMaps[0]?.state === 'WARMUP'
		);
		await this.api('PATCH', `/matches/${id}/matchMap/0`, {
			state: 'IN_PROGRESS',
		} satisfies IMatchMapUpdateDto);
		return await this.getMatch(id);
	}

	async stop() {
		await this.backend.stop();
	}

	/** Starts TMT again with the same data and address. */
	async restart() {
		this.backend = await TestBackend.start(this.backend.storageFolder, { TMT_PORT: this.port });
	}
}

interface ITestFixtures {
	gameServer: GameServer;
	/** Fails the test if there was an error on the page, remove the expected ones. */
	problems: string[];
	/** Own TMT for a test which stops it. */
	ownTmt: Tmt;
}

interface IWorkerFixtures {
	/** Is a parent folder of the storage folders of all backends. */
	storageFolder: string;
	/** Shared by all tests of a process, so other matches can exist. */
	tmt: Tmt;
}

export const test = base.extend<ITestFixtures, IWorkerFixtures>({
	storageFolder: [
		// eslint-disable-next-line no-empty-pattern -- Playwright needs the destructuring
		async ({}, use) => {
			const folder = mkdtempSync(path.join(tmpdir(), 'tmt-e2e-'));
			await use(folder);
			rmSync(folder, { recursive: true, force: true });
		},
		{ scope: 'worker' },
	],
	tmt: [
		async ({ storageFolder }, use) => {
			const tmt = await Tmt.start(storageFolder);
			await use(tmt);
			await tmt.stop();
		},
		{ scope: 'worker' },
	],
	ownTmt: async ({ storageFolder }, use) => {
		const tmt = await Tmt.start(storageFolder);
		await use(tmt);
		await tmt.stop();
	},
	// eslint-disable-next-line no-empty-pattern -- Playwright needs the destructuring
	gameServer: async ({}, use) => {
		const gameServer = await GameServer.start();
		await use(gameServer);
		await gameServer.stop();
	},
	problems: [
		async ({ page }, use) => {
			const problems = collectProblems(page);
			await use(problems);
			expect(problems).toEqual([]);
		},
		{ auto: true },
	],
});
