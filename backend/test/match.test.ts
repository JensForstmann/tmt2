import assert from 'node:assert/strict';
import { afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import { IMatchCreateDto } from '../../common';
import * as ManagedGameServers from '../src/managedGameServers';
import * as MatchService from '../src/matchService';
import { runMigrations } from '../src/migrations/migrations';
import { FakeRconServer } from './fakeRconServer';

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

	before(() => {
		runMigrations();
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
});
