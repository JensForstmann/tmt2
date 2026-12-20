import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { Rcon } from '../../src/rcon-client';
import { FakeRconServer } from '../fakeRconServer';

const PASSWORD = 'secret';
const TIMEOUT = 2000;

describe('Rcon', () => {
	let server: FakeRconServer;

	const createRcon = (password = PASSWORD) => {
		const rcon = new Rcon({ host: '127.0.0.1', port: server.port, password, timeout: TIMEOUT });
		// depending on the timing a lost connection is also reported as an error
		rcon.on('error', () => undefined);
		return rcon;
	};

	beforeEach(async () => {
		server = await FakeRconServer.start(PASSWORD);
		// time only passes with mock.timers.tick()
		mock.timers.enable({ apis: ['setTimeout'] });
	});

	afterEach(async () => {
		mock.timers.reset();
		await server.stop();
	});

	describe('connect', () => {
		it('logs in with the correct password', async () => {
			const rcon = createRcon();
			await rcon.connect();
			assert.equal(rcon.authenticated, true);
		});

		it('fails with a wrong password and closes the connection', async () => {
			const rcon = createRcon('wrong');
			await assert.rejects(rcon.connect(), { message: 'Rcon authentication failed' });
			assert.equal(rcon.authenticated, false);
			await server.waitForDisconnect();
		});

		it('fails if it is already connected', async () => {
			const rcon = createRcon();
			await rcon.connect();
			await assert.rejects(rcon.connect(), { message: 'Already connected or connecting' });
		});

		it('fails if there is no server', async () => {
			const rcon = createRcon();
			await server.stop();
			await assert.rejects(rcon.connect(), { code: 'ECONNREFUSED' });
			// afterEach() needs a running server
			server = await FakeRconServer.start(PASSWORD);
		});

		it('fails if the server does not answer the login and closes the connection', async () => {
			server.answerLogin = false;
			const connecting = createRcon().connect();
			await server.waitForLogin();
			mock.timers.tick(TIMEOUT);
			await assert.rejects(connecting, { message: /^Timeout for packet id/ });
			await server.waitForDisconnect();
		});

		it('fails if the server cannot be reached in time', async () => {
			const connecting = createRcon().connect();
			mock.timers.tick(TIMEOUT);
			await assert.rejects(connecting, { message: 'Connection timeout' });
		});
	});

	describe('send', () => {
		it('returns the response of the server', async () => {
			const rcon = createRcon();
			await rcon.connect();
			server.respond = (command) => `"${command}" → äöü 🎮`;
			assert.equal(await rcon.send('say ñ'), '"say ñ" → äöü 🎮');
			assert.deepEqual(server.commands, ['say ñ']);
		});

		it('fails without a connection', async () => {
			await assert.rejects(createRcon().send('status'), { message: 'Not connected' });
		});

		it('waits for the response before it sends the next command', async () => {
			const rcon = createRcon();
			await rcon.connect();
			const first = Promise.withResolvers<string>();
			server.respond = (command) => (command === 'first' ? first.promise : 'second response');

			const results = Promise.all([rcon.send('first'), rcon.send('second')]);
			await server.waitForCommands(1);
			assert.deepEqual(server.commands, ['first']);

			first.resolve('first response');
			assert.deepEqual(await results, ['first response', 'second response']);
			assert.deepEqual(server.commands, ['first', 'second']);
		});

		it('fails after the timeout and ignores a late response', async () => {
			const rcon = createRcon();
			await rcon.connect();
			const slow = Promise.withResolvers<string>();
			server.respond = (command) => (command === 'slow' ? slow.promise : 'next response');

			const slowResult = rcon.send('slow');
			await server.waitForCommands(1);
			mock.timers.tick(TIMEOUT);
			await assert.rejects(slowResult, { message: /^Timeout for packet id/ });

			slow.resolve('late response');
			assert.equal(await rcon.send('next'), 'next response');
		});
	});

	describe('lost connection', () => {
		it('rejects the running and all waiting commands', async () => {
			const rcon = createRcon();
			await rcon.connect();
			server.respond = () => null;

			const results = Promise.allSettled([
				rcon.send('running'),
				rcon.send('waiting 1'),
				rcon.send('waiting 2'),
			]);
			await server.waitForCommands(1);
			server.disconnectClients();

			const rejected = { status: 'rejected', reason: new Error('Connection closed') };
			assert.deepEqual(await results, [rejected, rejected, rejected]);
			assert.deepEqual(server.commands, ['running']);
		});

		it('emits "end" and rejects new commands', async () => {
			const rcon = createRcon();
			await rcon.connect();
			const ended = new Promise<void>((resolve) => rcon.once('end', resolve));
			server.disconnectClients();
			await ended;
			await assert.rejects(rcon.send('status'), { message: 'Not connected' });
		});

		it('can connect again', async () => {
			const rcon = createRcon();
			await rcon.connect();
			const ended = new Promise<void>((resolve) => rcon.once('end', resolve));
			server.disconnectClients();
			await ended;
			await rcon.connect();
			assert.equal(await rcon.send('status'), 'response to status');
		});

		it('fails to connect if the connection is lost during the login', async () => {
			server.answerLogin = false;
			const connecting = createRcon().connect();
			await server.waitForLogin();
			server.disconnectClients();
			await assert.rejects(connecting, { message: 'Connection closed' });
		});
	});

	describe('end', () => {
		it('closes the connection', async () => {
			const rcon = createRcon();
			await rcon.connect();
			await rcon.end();
			assert.equal(rcon.authenticated, false);
			await assert.rejects(rcon.send('status'), { message: 'Not connected' });
		});

		it('fails without a connection', async () => {
			await assert.rejects(createRcon().end(), { message: 'Not connected' });
		});
	});
});
