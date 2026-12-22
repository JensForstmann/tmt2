import Database from 'better-sqlite3';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { IMatch, IMatchCreateDto } from '../../common';
import { removeColors } from '../src/gameServer';
import * as Storage from '../src/storage';
import { FakeRconServer } from './fakeRconServer';
import { TestBackend, waitFor } from './testBackend';

const RCON_PASSWORD = 'secret';
const GLOBAL = `Bearer ${TestBackend.TOKEN}`;
const ALICE = { name: 'Alice', steamId64: '76561197960278073' };
const RESTART_MESSAGE = 'say [TMT] TMT IS RESTARTING, THE MATCH CONTINUES';

describe('shutdown', () => {
	let backend: TestBackend | undefined;
	let gameServer: FakeRconServer;

	beforeEach(async () => {
		gameServer = await FakeRconServer.start(RCON_PASSWORD);
		backend = await TestBackend.start();
	});

	afterEach(async () => {
		await backend?.kill();
		await gameServer.stop();
	});

	const getBackend = () => {
		assert.ok(backend);
		return backend;
	};

	const createMatch = async () => {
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
		const match = response.body as IMatch;
		// TMT ignores the logs of the game server for the first two seconds
		await getBackend().tick(2000);
		return match;
	};

	const getMatch = async (id: string) =>
		(await getBackend().request('GET', `/api/matches/${id}`, { token: GLOBAL })).body as IMatch;

	/** Changes the match in memory only: it's saved every two seconds, but time is mocked. */
	const connectAlice = async (match: IMatch) => {
		const line = `12/22/2026 - 20:00:00.000 - "${ALICE.name}<2><[U:1:12345]><>" connected, address "127.0.0.1:27005"`;
		const response = await getBackend().request(
			'POST',
			`/api/matches/${match.id}/server/log/${match.logSecret}`,
			{ body: `${line}\n` }
		);
		assert.equal(response.status, 200);
		await waitFor(async () =>
			(await getMatch(match.id)).players.some((p) => p.name === ALICE.name) ? true : undefined
		);
	};

	const getSavedPlayers = (storageFolder: string, matchId: string) => {
		const db = new Database(path.join(storageFolder, 'sqlite3.db'), { readonly: true });
		try {
			return db
				.prepare<[string], { steamId64: string }>(
					'SELECT steamId64 FROM matchPlayer WHERE matchId = ?'
				)
				.all(matchId)
				.map((row) => row.steamId64);
		} finally {
			db.close();
		}
	};

	const getSaid = () =>
		gameServer.commands.filter((c) => c.startsWith('say ')).map((c) => removeColors(c));

	it('saves the matches and continues them after the restart', async () => {
		const match = await createMatch();
		await connectAlice(match);
		const { storageFolder } = getBackend();

		assert.equal(await getBackend().stop(), 0);
		// the database is closed properly: the WAL file was merged into the database
		assert.equal(existsSync(path.join(storageFolder, 'sqlite3.db-wal')), false);
		assert.deepEqual(getSavedPlayers(storageFolder, match.id), [ALICE.steamId64]);

		backend = await TestBackend.start(storageFolder);
		await waitFor(async () => ((await getMatch(match.id)).isLive ? true : undefined));
		const restarted = await getMatch(match.id);
		assert.equal(restarted.isStopped, false);
		assert.deepEqual(
			restarted.players.map((p) => p.steamId64),
			[ALICE.steamId64]
		);
	});

	it('tells the players that TMT restarts', async () => {
		await createMatch();
		assert.equal(await getBackend().stop(), 0);
		assert.equal(getSaid().at(-1), RESTART_MESSAGE);
		// the match is not stopped
		assert.ok(!getSaid().some((said) => said.includes('TMT IS OFFLINE')));
	});

	it('saves before it waits for a game server which does not answer', async () => {
		const match = await createMatch();
		await connectAlice(match);
		const { storageFolder } = getBackend();
		gameServer.respond = (command) =>
			command.startsWith('say ') ? null : `response to ${command}`;

		const exitCode = getBackend().stop();
		await waitFor(() =>
			getSavedPlayers(storageFolder, match.id).length > 0 ? true : undefined
		);
		// the rcon command times out after 2 seconds
		await getBackend().tick(2000);
		assert.equal(await exitCode, 0);
		backend = undefined;
	});

	it('does not save the matches if TMT is killed', async () => {
		const match = await createMatch();
		await connectAlice(match);
		const { storageFolder } = getBackend();
		await getBackend().kill();
		backend = undefined;
		assert.deepEqual(getSavedPlayers(storageFolder, match.id), []);
	});
});

describe('storage', () => {
	const file = path.join(Storage.STORAGE_FOLDER, 'test.json');
	const readTestFile = () => JSON.parse(readFileSync(file, 'utf8')) as unknown;
	const getTempFiles = () =>
		readdirSync(Storage.STORAGE_FOLDER).filter((name) => name.endsWith('.tmp'));

	it('writes a file and leaves no temporary file', () => {
		Storage.write('test.json', { value: 1 });
		assert.deepEqual(readTestFile(), { value: 1 });
		assert.deepEqual(getTempFiles(), []);
	});

	it('keeps the last content if the same file is written several times', () => {
		for (let value = 0; value < 20; value++) {
			Storage.write('test.json', { value });
		}
		assert.deepEqual(readTestFile(), { value: 19 });
		assert.deepEqual(getTempFiles(), []);
	});

	it('ignores a temporary file which is left from a crash', () => {
		writeFileSync(`${file}.tmp`, '{ "value": "cut o');
		Storage.write('test.json', { value: 2 });
		assert.deepEqual(readTestFile(), { value: 2 });
		assert.deepEqual(getTempFiles(), []);
	});
});
