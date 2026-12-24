import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { IMatchCreateDto } from '../../common';
import { db } from '../src/database';
import { getDefined } from '../src/getDefined';
import * as ManagedGameServers from '../src/managedGameServers';
import * as MatchService from '../src/matchService';
import { runMigrations } from '../src/migrations/migrations';
import { FakeRconServer } from './fakeRconServer';

runMigrations();

describe('create match with a managed game server', () => {
	const ip = '127.0.0.1';
	let port: number;

	const create = (dto: Partial<IMatchCreateDto>) =>
		MatchService.create({
			mapPool: ['de_dust2'],
			teamA: { name: 'Alpha' },
			teamB: { name: 'Beta' },
			electionSteps: [{ map: { mode: 'AGREE' }, side: { mode: 'KNIFE' } }],
			gameServer: null,
			...dto,
		});

	beforeEach(async () => {
		mock.method(console, 'error', () => undefined);
		mock.timers.enable({ apis: ['setTimeout'] });

		// use a port without a running server
		const server = await FakeRconServer.start('secret');
		port = server.port;
		await server.stop();
		ManagedGameServers.add({
			ip,
			port,
			rconPassword: 'secret',
			canBeUsed: true,
			usedBy: null,
		});
	});

	afterEach(() => {
		ManagedGameServers.remove({ ip, port });
		mock.timers.reset();
		mock.restoreAll();
	});

	it('keeps the game server available if the election steps are invalid', async () => {
		await assert.rejects(create({ electionSteps: [] }), { status: 400 });
		const gameServer = ManagedGameServers.get(ip, port);
		assert.equal(gameServer?.usedBy, null);
		assert.equal(gameServer.canBeUsed, true);
	});

	it('keeps the game server available if the log address is invalid', async () => {
		await assert.rejects(create({ tmtLogAddress: 'ftp://127.0.0.1' }), {
			status: 400,
			message: 'invalid tmtLogAddress',
		});
		const gameServer = ManagedGameServers.get(ip, port);
		assert.equal(gameServer?.usedBy, null);
		assert.equal(gameServer.canBeUsed, true);
	});

	it('does not use the game server again if it cannot be reached', async () => {
		await assert.rejects(create({}), { code: 'ECONNREFUSED' });
		const gameServer = ManagedGameServers.get(ip, port);
		assert.equal(gameServer?.usedBy, null);
		assert.equal(gameServer.canBeUsed, false);
	});

	it('keeps the game server available if the match cannot be saved', async () => {
		// the only managed game server which can be reached
		ManagedGameServers.update({ ip, port, canBeUsed: false });
		const server = await FakeRconServer.start('secret');
		const reachable = { ip, port: server.port };
		ManagedGameServers.add({
			...reachable,
			rconPassword: 'secret',
			canBeUsed: true,
			usedBy: null,
		});
		db.exec(
			`CREATE TEMP TRIGGER failingInsert BEFORE INSERT ON match
			BEGIN SELECT RAISE(ABORT, 'cannot be saved'); END`
		);
		try {
			await assert.rejects(create({}), { message: 'cannot be saved' });
			const gameServer = ManagedGameServers.get(ip, server.port);
			assert.equal(gameServer?.usedBy, null);
			assert.equal(gameServer.canBeUsed, true);
			await server.waitForDisconnect();
		} finally {
			db.exec('DROP TRIGGER failingInsert');
			ManagedGameServers.remove(reachable);
			await server.stop();
		}
		assert.deepEqual(MatchService.getAll(), []);

		// nothing is still running for the match
		mock.timers.tick(60_000);
		assert.deepEqual(MatchService.getAll(), []);
	});
});

describe('server password and CSTV', () => {
	it('are known right after the match was created, with the values of the rcon init commands', async () => {
		mock.timers.enable({ apis: ['setTimeout'] });
		const server = await FakeRconServer.start('secret');
		const configVars = new Map([
			['sv_password', 'old'],
			['tv_enable', 'true'],
			['tv_port', '27020'],
			['tv_password', ''],
			['tv_delay', '105'],
			['tv_enable1', 'false'],
		]);
		server.respond = (command) => {
			const [name = '', value] = command.split(' ');
			if (!configVars.has(name)) {
				return '';
			}
			if (value !== undefined) {
				configVars.set(name, value);
			}
			return `${name} = ${configVars.get(name) ?? ''}`;
		};
		const { data } = await MatchService.create({
			mapPool: ['de_dust2'],
			teamA: { name: 'Alpha' },
			teamB: { name: 'Beta' },
			electionSteps: [{ map: { mode: 'AGREE' }, side: { mode: 'KNIFE' } }],
			gameServer: { ip: '127.0.0.1', port: server.port, rconPassword: 'secret' },
			rconCommands: { init: ['sv_password new', 'tv_password cast', 'tv_delay 30'] },
		});
		try {
			// no time has passed, so the periodic job wasn't executed yet
			assert.equal(data.serverPassword, 'new');
			assert.equal(data.tvPort, 27020);
			assert.equal(data.tvPassword, 'cast');
			assert.equal(data.tvDelay, 30);
			assert.equal(data.tvPort1, null);
		} finally {
			await MatchService.remove(data.id);
			await server.stop();
			mock.timers.reset();
		}
	});
});

describe('lastSavedAt', () => {
	const RCON_PASSWORD = 'secret';
	let server: FakeRconServer;
	let matchIds: string[];

	beforeEach(async () => {
		mock.method(console, 'error', () => undefined);
		mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.UTC(2026, 0, 1) });
		server = await FakeRconServer.start(RCON_PASSWORD);
		matchIds = [];
	});

	afterEach(async () => {
		for (const id of matchIds) {
			// otherwise they would be loaded by the next test
			if (!(await MatchService.remove(id))) {
				MatchService.removeStopped(id);
			}
		}
		await server.stop();
		mock.timers.reset();
		mock.restoreAll();
	});

	const create = async (name: string) => {
		const match = await MatchService.create({
			mapPool: ['de_dust2'],
			teamA: { name },
			teamB: { name: 'Beta' },
			electionSteps: [{ map: { mode: 'AGREE' }, side: { mode: 'KNIFE' } }],
			gameServer: { ip: '127.0.0.1', port: server.port, rconPassword: RCON_PASSWORD },
		});
		matchIds.push(match.data.id);
		return match.data;
	};

	/** Creates a match which is not live, but not stopped either (like after TMT was closed). */
	const createNotLive = async (name: string) => {
		const { id } = await create(name);
		await MatchService.remove(id);
		const match = getFromDatabase(id);
		match.isStopped = false;
		MatchService.save(match);
		return id;
	};

	const getFromDatabase = (id: string) => getDefined(MatchService.getMatchFromDatabase(id));

	it('is the time of the last save', async () => {
		const createdAt = Date.now();
		const match = await create('Alpha');
		assert.equal(match.lastSavedAt, createdAt);
		assert.equal(getFromDatabase(match.id).lastSavedAt, createdAt);

		mock.timers.setTime(createdAt + 5000);
		assert.equal(getFromDatabase(match.id).lastSavedAt, createdAt);
		MatchService.save(match);
		assert.equal(match.lastSavedAt, createdAt + 5000);
		assert.equal(getFromDatabase(match.id).lastSavedAt, createdAt + 5000);
	});

	for (const last of ['older', 'newer'] as const) {
		it(`loads the ${last} match if it was saved last and both use the same game server`, async () => {
			const older = await createNotLive('older');
			mock.timers.tick(1000);
			const newer = await createNotLive('newer');
			mock.timers.tick(1000);
			const [expected, other] = last === 'older' ? [older, newer] : [newer, older];
			MatchService.save(getFromDatabase(expected));
			const { port } = server;

			// the order must not change if the game server is offline when TMT is started
			await server.stop();
			for (let i = 0; i < 2; i++) {
				mock.timers.tick(1000);
				await MatchService.setup();
				for (const id of [older, newer]) {
					assert.equal(MatchService.get(id), undefined);
					assert.equal(getFromDatabase(id).isStopped, false);
				}
			}

			server = await FakeRconServer.start(RCON_PASSWORD, port);
			mock.timers.tick(1000);
			await MatchService.setup();
			assert.equal(MatchService.get(expected)?.data.isLive, true);
			assert.equal(MatchService.get(other), undefined);
			assert.equal(getFromDatabase(other).isStopped, true);
		});
	}

	it('keeps trying to load a match if it could not be revived', async () => {
		const { id } = await create('Alpha');
		await MatchService.remove(id);
		const { port } = server;
		await server.stop();
		await assert.rejects(MatchService.revive(id), { code: 'ECONNREFUSED' });
		assert.equal(getFromDatabase(id).isStopped, false);

		server = await FakeRconServer.start(RCON_PASSWORD, port);
		await MatchService.setup();
		assert.equal(MatchService.get(id)?.data.isLive, true);
	});
});
