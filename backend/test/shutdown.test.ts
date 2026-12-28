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
const BOB = { name: 'Bob', steamId64: '76561197960278074' };
const CHANGED = 'changed';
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

	const createMatch = async (electionSteps?: IMatchCreateDto['electionSteps']) => {
		const dto: IMatchCreateDto = {
			mapPool: ['de_dust2'],
			teamA: { name: 'Alpha' },
			teamB: { name: 'Beta' },
			electionSteps: electionSteps ?? [{ map: { mode: 'AGREE' }, side: { mode: 'KNIFE' } }],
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

	const changeMatch = async (match: IMatch) => {
		const response = await getBackend().request('PATCH', `/api/matches/${match.id}`, {
			token: GLOBAL,
			body: { passthrough: CHANGED },
		});
		assert.equal(response.status, 204);
	};

	const sendLog = async (match: IMatch, ...lines: string[]) => {
		const body = lines.map((line) => `12/22/2026 - 20:00:00.000 - ${line}\n`).join('');
		const response = await getBackend().request(
			'POST',
			`/api/matches/${match.id}/server/log/${match.logSecret}`,
			{ body }
		);
		assert.equal(response.status, 200);
	};

	const connectAlice = async (match: IMatch) => {
		await sendLog(
			match,
			`"${ALICE.name}<2><[U:1:12345]><>" connected, address "127.0.0.1:27005"`
		);
		await waitFor(async () =>
			(await getMatch(match.id)).players.some((p) => p.name === ALICE.name) ? true : undefined
		);
	};

	const readDb = <T>(storageFolder: string, sql: string, matchId: string) => {
		const db = new Database(path.join(storageFolder, 'sqlite3.db'), { readonly: true });
		try {
			return db.prepare<[string], T>(sql).all(matchId);
		} finally {
			db.close();
		}
	};
	const getSavedPlayers = (storageFolder: string, matchId: string) =>
		readDb<{ steamId64: string }>(
			storageFolder,
			'SELECT steamId64 FROM matchPlayer WHERE matchId = ? ORDER BY steamId64',
			matchId
		).map((row) => row.steamId64);
	const isChangeSaved = (storageFolder: string, matchId: string) =>
		readDb<{ passthrough: string | null }>(
			storageFolder,
			'SELECT passthrough FROM match WHERE id = ?',
			matchId
		)[0]?.passthrough === CHANGED;
	const getLastSavedAt = (storageFolder: string, matchId: string) =>
		readDb<{ lastSavedAt: number }>(
			storageFolder,
			'SELECT lastSavedAt FROM match WHERE id = ?',
			matchId
		)[0]?.lastSavedAt ?? 0;
	const getSavedKills = (storageFolder: string, matchId: string) =>
		readDb<{ from: string; to: string }>(
			storageFolder,
			'SELECT "from", "to" FROM matchPlayerEventKill WHERE matchId = ?',
			matchId
		);

	const getSaid = () =>
		gameServer.commands.filter((c) => c.startsWith('say ')).map((c) => removeColors(c));

	it('saves the matches and continues them after the restart', async () => {
		const match = await createMatch();
		await connectAlice(match);
		await changeMatch(match);
		const { storageFolder } = getBackend();

		assert.equal(await getBackend().stop(), 0);
		// the database is closed properly: the WAL file was merged into the database
		assert.equal(existsSync(path.join(storageFolder, 'sqlite3.db-wal')), false);
		assert.equal(isChangeSaved(storageFolder, match.id), true);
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
		const { storageFolder } = getBackend();
		const lastSavedAt = getLastSavedAt(storageFolder, match.id);
		await getBackend().tick(1);
		// only this command: an earlier message might still be on its way, and would block the next ones
		const isRestartMessage = (command: string) => removeColors(command) === RESTART_MESSAGE;
		gameServer.respond = (command) =>
			isRestartMessage(command) ? null : `response to ${command}`;

		const exitCode = getBackend().stop();
		await waitFor(() =>
			getLastSavedAt(storageFolder, match.id) > lastSavedAt ? true : undefined
		);
		// the time must not pass before the command is sent, otherwise it never times out
		await waitFor(() => (gameServer.commands.some(isRestartMessage) ? true : undefined));
		// the rcon command times out after 2 seconds
		await getBackend().tick(2000);
		assert.equal(await exitCode, 0);
		backend = undefined;
	});

	it('saves changes right away, so they are not lost if TMT is killed', async () => {
		const match = await createMatch();
		await changeMatch(match);
		const { storageFolder } = getBackend();
		// no time passes in the backend
		await waitFor(() => (isChangeSaved(storageFolder, match.id) ? true : undefined));
		await getBackend().kill();
		backend = undefined;
		assert.equal(isChangeSaved(storageFolder, match.id), true);
	});

	it('knows the players of all saved events if TMT is killed', async () => {
		const match = await createMatch([
			{
				map: { mode: 'FIXED', fixed: 'de_dust2' },
				side: { mode: 'FIXED', fixed: 'TEAM_A_CT' },
			},
		]);
		const { storageFolder } = getBackend();
		const waitForMapState = (state: string) =>
			waitFor(async () =>
				(await getMatch(match.id)).matchMaps[0]?.state === state ? true : undefined
			);
		await waitForMapState('MAP_CHANGE');
		await getBackend().tick(15_000);
		await waitForMapState('WARMUP');
		const response = await getBackend().request(
			'PATCH',
			`/api/matches/${match.id}/matchMap/0`,
			{ token: GLOBAL, body: { state: 'IN_PROGRESS' } }
		);
		assert.equal(response.status, 204);
		await getBackend().tick(2000); // saves the map

		// both players are new
		await sendLog(
			match,
			'Starting Freeze period',
			'MatchStatus: Score: 0:0 on map "de_dust2" RoundsPlayed: 0',
			'World triggered "Round_Start"',
			`"${ALICE.name}<2><[U:1:12345]><CT>" [0 0 0] killed "${BOB.name}<3><[U:1:12346]><TERRORIST>" [1 1 1] with "awp"`
		);
		await waitFor(() => (getSavedKills(storageFolder, match.id).length > 0 ? true : undefined));
		await getBackend().kill();
		backend = undefined;

		assert.deepEqual(getSavedKills(storageFolder, match.id), [
			{ from: ALICE.steamId64, to: BOB.steamId64 },
		]);
		assert.deepEqual(getSavedPlayers(storageFolder, match.id), [
			ALICE.steamId64,
			BOB.steamId64,
		]);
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

	it('is created if the folder does not exist yet', async () => {
		const storageFolder = path.join(Storage.STORAGE_FOLDER, 'missing', 'storage');
		const backend = await TestBackend.start(storageFolder);
		await backend.kill();
		assert.ok(existsSync(path.join(storageFolder, 'sqlite3.db')));
		assert.ok(existsSync(path.join(storageFolder, 'access_tokens.json')));
	});
});
