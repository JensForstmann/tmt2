import assert from 'node:assert/strict';
import { before, describe, it, mock } from 'node:test';
import * as ManagedGameServers from '../src/managedGameServers';
import * as MatchService from '../src/matchService';
import { runMigrations } from '../src/migrations/migrations';

describe('create match', () => {
	before(() => {
		runMigrations();
	});

	it('does not reserve a managed game server if the election steps are invalid', async () => {
		mock.method(console, 'error', () => undefined);
		const gameServer = { ip: '127.0.0.1', port: 27015, rconPassword: 'secret' };
		ManagedGameServers.add({ ...gameServer, canBeUsed: true, usedBy: null });

		const creating = MatchService.create({
			mapPool: ['de_dust2'],
			teamA: { name: 'Alpha' },
			teamB: { name: 'Beta' },
			electionSteps: [],
			gameServer: null,
		});
		await assert.rejects(creating, { status: 400 });

		const managedGameServer = ManagedGameServers.get(gameServer.ip, gameServer.port);
		assert.equal(managedGameServer?.usedBy, null);
		assert.equal(managedGameServer.canBeUsed, true);
	});
});
