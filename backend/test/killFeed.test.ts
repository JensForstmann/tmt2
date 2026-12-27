import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { after, afterEach, before, describe, it } from 'node:test';
import { KillAssistEvent, KillEvent, Message, WebSocketEvent } from '../../common';
import { db } from '../src/database';
import * as WebSocketServer from '../src/webSocket';
import { TestMatch } from './testMatch';

const ALICE = '"Alice<2><[U:1:12345]><CT>"';
const BOB = '"Bob<3><[U:1:12346]><TERRORIST>"';
const BOT = '"Rex<5><BOT><CT>"';

const PLAYERS = {
	alice: { steamId64: '76561197960278073', name: 'Alice', side: 'CT' },
	bob: { steamId64: '76561197960278074', name: 'Bob', side: 'T' },
	bot: { steamId64: 'BOT_Rex', name: 'Rex', side: 'CT' },
};

const NO_DETAILS = {
	headShot: false,
	noScope: false,
	penetrated: false,
	throughSmoke: false,
	attackerInAir: false,
	attackerBlind: false,
};

const kill = (from: string, to: string, weapon: string, details = '') =>
	`${from} [2465 -309 -299] killed ${to} [2504 -344 -352] with "${weapon}"${details}`;
const suicide = (player: string, weapon = 'world') =>
	`${player} [287 -1299 -751] committed suicide with "${weapon}"`;

describe('kill feed', () => {
	let httpServer: Server;
	let ws: WebSocket;
	let received: WebSocketEvent[];
	let match: TestMatch;

	before(async () => {
		httpServer = createServer();
		WebSocketServer.setup(httpServer);
		httpServer.listen(0, '127.0.0.1');
		await once(httpServer, 'listening');
	});

	after(() => {
		WebSocketServer.closeAll();
		httpServer.close();
	});

	afterEach(async () => {
		ws.close();
		await match.stop();
	});

	/** Connects like the frontend. */
	const connect = async (testMatch: TestMatch, secret = testMatch.data.tmtSecret) => {
		match = testMatch;
		received = [];
		ws = new WebSocket(`ws://127.0.0.1:${(httpServer.address() as AddressInfo).port}/ws`);
		await once(ws, 'open');
		ws.onmessage = (msg) => {
			const message = JSON.parse(String(msg.data)) as Message;
			if (message.type === 'EVENT') {
				received.push(message.payload as WebSocketEvent);
			}
		};
		await request({ request: 'GET_MATCHES', matches: [{ id: match.data.id, secret }] });
	};

	/** Waits for the response: everything sent before has been received then. */
	const request = async (payload: object) => {
		const response = new Promise<void>((resolve) => {
			const onMessage = (msg: MessageEvent) => {
				if ((JSON.parse(String(msg.data)) as Message).type === 'RESPONSE') {
					ws.removeEventListener('message', onMessage);
					resolve();
				}
			};
			ws.addEventListener('message', onMessage);
		});
		ws.send(JSON.stringify({ type: 'REQUEST', msgId: 1, payload }));
		await response;
	};

	/** The kill feed events since the last call, without the common properties of all events. */
	const getFeed = async () => {
		await request({ request: 'PING' });
		const feed = received.filter(
			(event): event is KillEvent | KillAssistEvent =>
				event.type === 'KILL' || event.type === 'KILL_ASSIST'
		);
		received = [];
		return feed.map(({ timestamp, matchId, matchPassthrough, ...event }) => {
			assert.ok(timestamp);
			assert.equal(matchId, match.data.id);
			assert.equal(matchPassthrough, null);
			return event;
		});
	};

	const getSavedKills = () =>
		db.prepare('SELECT * FROM matchPlayerEventKill WHERE matchId = ?').all(match.data.id);

	it('contains kills with all details', async () => {
		await connect(await TestMatch.createLive());
		await match.log(
			kill(ALICE, BOB, 'awp', ' (headshot noscope attackerinair)'),
			kill(BOB, BOT, 'ak47', ' (penetrated throughsmoke attackerblind)'),
			kill(BOB, ALICE, 'knife_t')
		);
		assert.deepEqual(await getFeed(), [
			{
				...NO_DETAILS,
				type: 'KILL',
				killer: PLAYERS.alice,
				victim: PLAYERS.bob,
				weapon: 'awp',
				headShot: true,
				noScope: true,
				attackerInAir: true,
			},
			{
				...NO_DETAILS,
				type: 'KILL',
				killer: PLAYERS.bob,
				victim: PLAYERS.bot,
				weapon: 'ak47',
				penetrated: true,
				throughSmoke: true,
				attackerBlind: true,
			},
			{
				...NO_DETAILS,
				type: 'KILL',
				killer: PLAYERS.bob,
				victim: PLAYERS.alice,
				weapon: 'knife_t',
			},
		]);
	});

	it('contains assists and flash assists, both count for the stats', async () => {
		await connect(await TestMatch.createLive());
		await match.log(
			kill(ALICE, BOB, 'ak47'),
			`${BOT} assisted killing ${BOB}`,
			kill(ALICE, BOB, 'ak47'),
			`${BOT} flash-assisted killing ${BOB}`
		);
		const assist = { type: 'KILL_ASSIST', assister: PLAYERS.bot, victim: PLAYERS.bob };
		assert.deepEqual(
			(await getFeed()).filter((event) => event.type === 'KILL_ASSIST'),
			[
				{ ...assist, isFlashAssist: false },
				{ ...assist, isFlashAssist: true },
			]
		);
		const stats = match.matchMap.playerStats.find(
			(ps) => ps.steamId64 === PLAYERS.bot.steamId64
		);
		assert.equal(stats?.assists, 2);
	});

	it('contains deaths without a killer only once', async () => {
		await connect(await TestMatch.createLive());
		await match.log(
			`${ALICE} [287 -1299 -751] was killed by the bomb.`,
			suicide(ALICE),
			suicide(BOB, 'hegrenade'),
			suicide(BOT)
		);
		await match.tick(1000);
		const death = { ...NO_DETAILS, type: 'KILL', killer: null };
		assert.deepEqual(await getFeed(), [
			{ ...death, victim: PLAYERS.alice, weapon: 'planted_c4' },
			{ ...death, victim: PLAYERS.bob, weapon: 'hegrenade' },
			{ ...death, victim: PLAYERS.bot, weapon: 'world' },
		]);
	});

	it('ignores players who leave or are removed by loading a round backup', async () => {
		await connect(await TestMatch.createLive());
		await match.log(`${ALICE} disconnected (reason "NETWORK_DISCONNECT_DISCONNECTED")`);
		await match.log(suicide(ALICE));
		await match.loadRoundBackup(0, 0, { playerLines: [suicide(BOB), suicide(BOT)] });
		await match.tick(1000);
		assert.deepEqual(await getFeed(), []);
	});

	it('contains kills of the knife round, which do not count for the stats', async () => {
		await connect(
			await TestMatch.createWarmup({
				electionSteps: [
					{ map: { mode: 'FIXED', fixed: 'de_dust2' }, side: { mode: 'KNIFE' } },
				],
			})
		);
		await match.log(kill(ALICE, BOB, 'ak47'), suicide(ALICE));
		await match.tick(1000);
		assert.deepEqual(await getFeed(), [], 'nothing during the warmup');

		match.matchMap.state = 'KNIFE';
		await match.startRound(0, 0);
		await match.log(kill(ALICE, BOB, 'knife'), `${BOT} assisted killing ${BOB}`);
		assert.deepEqual(
			(await getFeed()).map((event) => event.type),
			['KILL', 'KILL_ASSIST']
		);
		await match.endRound('CT', 1, 0);
		assert.equal(match.matchMap.state, 'AFTER_KNIFE');
		await match.log(kill(ALICE, BOB, 'knife'));
		assert.deepEqual(await getFeed(), [], 'nothing after the knife round');
		assert.deepEqual(getSavedKills(), []);

		match.matchMap.state = 'IN_PROGRESS';
		await match.startRound(0, 0);
		await match.log(
			`${ALICE} left buyzone with [ weapon_knife ]`,
			`${BOB} left buyzone with [ weapon_knife ]`,
			`${BOT} left buyzone with [ weapon_knife ]`
		);
		assert.equal(match.matchMap.playerStats.length, 3);
		match.matchMap.playerStats.forEach(({ kills, deaths, assists, damage, headshots }) => {
			assert.deepEqual([kills, deaths, assists, damage, headshots], [0, 0, 0, 0, 0]);
		});
		await match.log(kill(ALICE, BOB, 'ak47'));
		assert.equal(getSavedKills().length, 1);
	});

	it('is not saved and only sent to clients with access to the match', async () => {
		await connect(await TestMatch.createLive());
		await match.log(kill(ALICE, BOB, 'ak47'), `${BOT} assisted killing ${BOB}`);
		assert.equal((await getFeed()).length, 2);
		assert.deepEqual(
			match.events.filter((event) => event.type.startsWith('KILL')),
			[]
		);
		ws.close();
		await connect(match, 'wrong secret');
		await match.log(kill(ALICE, BOB, 'ak47'));
		assert.deepEqual(await getFeed(), []);
	});
});
