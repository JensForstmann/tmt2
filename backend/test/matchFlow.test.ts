import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { AddressInfo } from 'node:net';
import { afterEach, describe, it } from 'node:test';
import { getKnifeWinnerSide, IElectionStep, IMatchCreateDto, TTeamAB } from '../../common';
import { db } from '../src/database';
import { getDefined } from '../src/getDefined';
import * as MatchService from '../src/matchService';
import { Settings } from '../src/settings';
import { TestMatch } from './testMatch';

// Alice is always in team Alpha, Bob always in team Beta
const ALICE = '"Alice<2><[U:1:12345]>';
const BOB = '"Bob<3><[U:1:12346]>';

const TEAMS = {
	teamA: { name: 'Alpha', playerSteamIds64: ['76561197960278073'] },
	teamB: { name: 'Beta', playerSteamIds64: ['76561197960278074'] },
};

const KNIFE_STEPS: IElectionStep[] = [
	{ map: { mode: 'FIXED', fixed: 'de_dust2' }, side: { mode: 'KNIFE' } },
];

const fixedMaps = (...maps: string[]): IElectionStep[] =>
	maps.map((map) => ({
		map: { mode: 'FIXED', fixed: map },
		side: { mode: 'FIXED', fixed: 'TEAM_A_CT' },
	}));

describe('match flow', () => {
	let match: TestMatch;

	const startWarmup = async (dto: Partial<IMatchCreateDto> = {}) => {
		match = await TestMatch.createWarmup({ ...TEAMS, ...dto });
		match.clearCommands();
	};

	const startLive = async (dto: Partial<IMatchCreateDto> = {}) => {
		match = await TestMatch.createLive({ ...TEAMS, ...dto });
		match.matchMap.maxRounds = 24;
		match.clearCommands();
	};

	const say = async (player: string, message: string, side: 'CT' | 'TERRORIST') => {
		await match.log(`${player}<${side}>" say "${message}"`);
	};
	const alice = (message: string) => say(ALICE, message, 'CT');
	const bob = (message: string) => say(BOB, message, 'TERRORIST');

	/** Plays the knife round, the winner has to choose a side afterwards. */
	const playKnifeRound = async (winner: 'CT' | 'TERRORIST') => {
		await startWarmup({ electionSteps: KNIFE_STEPS });
		await alice('.ready');
		await bob('.ready');
		await match.tick(4000);
		await match.startRound(0, 0);
		await match.endRound(winner, winner === 'CT' ? 1 : 0, winner === 'CT' ? 0 : 1);
		match.clearCommands();
	};

	/** Wins the current map 13:4, no matter in which state it is. */
	const winMap = async (winner: TTeamAB) => {
		match.matchMap.state = 'IN_PROGRESS';
		match.matchMap.maxRounds = 24;
		// second half: Beta is CT, Alpha is T
		if (winner === 'TEAM_A') {
			match.matchMap.score = { teamA: 12, teamB: 4 };
			await match.endRound('TERRORIST', 4, 13);
			await match.endMap(4, 13);
		} else {
			match.matchMap.score = { teamA: 4, teamB: 12 };
			await match.endRound('CT', 13, 4);
			await match.endMap(13, 4);
		}
	};

	/** Returns which of these commands were sent in which order. */
	const getSent = (...commands: string[]) =>
		match.rconCommands.filter((command) => commands.includes(command));

	const getEventTypes = () =>
		match.events.map((event) => event.type).filter((type) => type !== 'LOG' && type !== 'CHAT');

	afterEach(async () => {
		await match.stop();
	});

	describe('needs attention', () => {
		const getAttentionEvents = () =>
			match.events.flatMap((event) => (event.type === 'NEEDS_ATTENTION' ? event : []));

		it('sends an event when a player calls an admin, but not again until it is reset', async () => {
			await startWarmup();
			await bob('.admin');
			assert.notEqual(match.data.needsAttentionSince, null);
			await alice('.admin');
			const events = getAttentionEvents();
			assert.equal(events.length, 1);
			assert.deepEqual(
				[events[0]?.player?.name, events[0]?.playerTeam?.name],
				['Bob', 'Beta']
			);

			await match.update({ needsAttentionSince: null });
			assert.equal(getAttentionEvents().length, 1);
			await alice('.admin');
			assert.deepEqual(
				getAttentionEvents().map((event) => event.player?.name),
				['Bob', 'Alice']
			);
		});

		it('sends an event without a player when it is set via the API', async () => {
			await startWarmup();
			await match.update({ needsAttentionSince: null });
			assert.deepEqual(getAttentionEvents(), []);
			await match.update({ needsAttentionSince: 1000 });
			await match.update({ needsAttentionSince: 2000 });
			await match.update({ passthrough: 'other' });
			const events = getAttentionEvents();
			assert.equal(events.length, 1);
			assert.deepEqual([events[0]?.player, events[0]?.playerTeam], [null, null]);
		});

		it('sends the event as webhook', async () => {
			const bodies: string[] = [];
			const received = Promise.withResolvers<undefined>();
			const server = createServer((req, res) => {
				let body = '';
				req.on('data', (chunk: Buffer) => (body += chunk.toString()));
				req.on('end', () => {
					bodies.push(body);
					res.end();
					if (body.includes('NEEDS_ATTENTION')) {
						received.resolve(undefined);
					}
				});
			}).listen(0, '127.0.0.1');
			await once(server, 'listening');
			try {
				const { port } = server.address() as AddressInfo;
				await startWarmup({ webhookUrl: `http://127.0.0.1:${port}` });
				await alice('.admin');
				await received.promise;
				const events = bodies.map((body) => JSON.parse(body) as unknown);
				assert.deepEqual(
					events.filter((e) => (e as { type: string }).type === 'NEEDS_ATTENTION'),
					getAttentionEvents()
				);
			} finally {
				server.closeAllConnections();
				server.close();
			}
		});

		it('cancels the webhook request after the timeout and does not repeat it', async (t) => {
			t.mock.property(Settings, 'WEBHOOK_TIMEOUT', 100);
			const warn = t.mock.method(console, 'warn', () => undefined);
			let requestCount = 0;
			const closed = Promise.withResolvers<undefined>();
			// never sends a response
			const server = createServer((req, res) => {
				let body = '';
				req.on('data', (chunk: Buffer) => (body += chunk.toString()));
				req.on('end', () => {
					if (body.includes('NEEDS_ATTENTION')) {
						requestCount++;
						res.on('close', () => closed.resolve(undefined));
					}
				});
			}).listen(0, '127.0.0.1');
			// also closes the server if the request is never canceled
			t.after(() => {
				server.closeAllConnections();
				server.close();
			});
			await once(server, 'listening');
			const { port } = server.address() as AddressInfo;
			await startWarmup({ webhookUrl: `http://127.0.0.1:${port}` });
			await alice('.admin');
			await closed.promise;
			// enough time for another request (setTimeout is mocked)
			await once(AbortSignal.timeout(300), 'abort');
			assert.equal(requestCount, 1);
			const warnings = warn.mock.calls
				.map((call) => String(call.arguments[0]))
				.filter((warning) => warning.includes('NEEDS_ATTENTION webhook'));
			assert.equal(warnings.length, 1);
			assert.match(getDefined(warnings[0]), /TimeoutError/);
		});
	});

	describe('warmup', () => {
		it('starts the map as soon as both teams are ready', async () => {
			await startWarmup({
				rconCommands: { match: ['exec match_%TMT_MAP_NUMBER%_%TMT_MAP_NAME%'] },
			});
			await alice('.ready');
			assert.deepEqual(match.chat, ['Alpha IS READY']);
			assert.equal(match.matchMap.state, 'WARMUP');
			assert.deepEqual(match.matchMap.readyTeams, { teamA: true, teamB: false });

			await bob('.rdy');
			assert.equal(match.matchMap.state, 'IN_PROGRESS');
			const commands = [
				'mp_warmup_end',
				'exec match_1_de_dust2',
				'mp_unpause_match',
				'mp_restartgame 10',
			];
			assert.deepEqual(getSent(...commands), commands);

			// live after the restart of the game server
			await match.tick(10_000);
			assert.ok(!match.chat.includes('MAP IS LIVE!'));
			assert.ok(!getEventTypes().includes('MAP_START'));
			await match.tick(1000);
			assert.equal(match.chat.at(-1), 'MAP IS LIVE!');
			assert.equal(getEventTypes().at(-1), 'MAP_START');
		});

		it('waits for a team which is not ready any more', async () => {
			await startWarmup();
			await alice('.ready');
			await alice('.unready');
			assert.equal(match.chat.at(-1), 'Alpha IS NOT READY');
			await bob('.ready');
			assert.equal(match.matchMap.state, 'WARMUP');
			await bob('.unready');
			await alice('.ready');
			assert.equal(match.matchMap.state, 'WARMUP');
			await bob('.ready');
			assert.equal(match.matchMap.state, 'IN_PROGRESS');
		});

		it('does not count players without a team', async () => {
			await startWarmup();
			await alice('.ready');
			await match.log('"Carol<4><[U:1:12347]><TERRORIST>" say ".ready"');
			assert.equal(match.matchMap.state, 'WARMUP');
			assert.ok(match.chat.includes('PLAYER Carol NOT ASSIGNED!'));
		});

		it('knows the players right after the election', async () => {
			match = await TestMatch.createElection({ ...TEAMS, electionSteps: KNIFE_STEPS });
			assert.equal(match.data.state, 'MATCH_MAP');
			await match.log('"Carol<4><[U:1:12347]>" switched from team <Unassigned> to <CT>');
			assert.equal(match.matchMap.playerStats.length, 1);
		});

		it('reads the number of rounds from the game server', async () => {
			await startWarmup();
			match.setConfigVar('mp_maxrounds', '16');
			match.setConfigVar('mp_overtime_enable', 'false');
			match.setConfigVar('mp_overtime_maxrounds', '4');
			await alice('.ready');
			await bob('.ready');
			assert.equal(match.matchMap.maxRounds, 16);
			assert.equal(match.matchMap.overTimeEnabled, false);
			assert.equal(match.matchMap.overTimeMaxRounds, 4);
		});

		describe('number of rounds after a restart of TMT', () => {
			/** Starts a Wingman map: 16 rounds, no overtime. */
			const startWingman = async () => {
				await startWarmup();
				match.setConfigVar('mp_maxrounds', '16');
				match.setConfigVar('mp_overtime_enable', 'false');
				match.setConfigVar('mp_overtime_maxrounds', '4');
				await alice('.ready');
				await bob('.ready');
				await match.tick(11_000);
			};

			/** The game server does not tell the settings any more, e.g. rcon fails. */
			const hideSettings = () => {
				['mp_maxrounds', 'mp_overtime_enable', 'mp_overtime_maxrounds'].forEach((name) =>
					match.setResponse(name, 'Unknown command')
				);
			};

			it('is saved', async () => {
				await startWingman();
				MatchService.save(match.data);
				const savedMatch = MatchService.getMatchFromDatabase(match.data.id);
				assert.ok(savedMatch);
				const { maxRounds, overTimeEnabled, overTimeMaxRounds } = getDefined(
					savedMatch.matchMaps[0]
				);
				assert.deepEqual(
					{ maxRounds, overTimeEnabled, overTimeMaxRounds },
					{ maxRounds: 16, overTimeEnabled: false, overTimeMaxRounds: 4 }
				);
			});

			it('is loaded from the database', async () => {
				await startWingman();
				hideSettings();
				await match.restartTmt();
				assert.equal(match.matchMap.state, 'IN_PROGRESS');
				assert.equal(match.matchMap.maxRounds, 16);
				assert.equal(match.matchMap.overTimeEnabled, false);
				assert.equal(match.matchMap.overTimeMaxRounds, 4);
			});

			it('credits the rounds after the half-time to the right team', async () => {
				await startWingman();
				// first half: Alpha is CT and wins all 8 rounds
				match.matchMap.score = { teamA: 7, teamB: 0 };
				await match.endRound('CT', 8, 0);
				assert.deepEqual(match.matchMap.score, { teamA: 8, teamB: 0 });
				hideSettings();
				await match.restartTmt();
				// second half: Alpha is T
				await match.startRound(0, 8);
				await match.endRound('TERRORIST', 0, 9);
				assert.deepEqual(match.matchMap.score, { teamA: 9, teamB: 0 });
			});

			it('is read from the game server right away', async () => {
				await startWingman();
				// changed while TMT was offline
				match.setConfigVar('mp_maxrounds', '20');
				await match.restartTmt();
				assert.equal(match.matchMap.maxRounds, 20);
			});

			it('is read from the game server right away, also if the map is paused', async () => {
				await startWingman();
				await alice('.pause');
				assert.equal(match.matchMap.state, 'PAUSED');
				match.setConfigVar('mp_maxrounds', '20');
				await match.restartTmt();
				assert.equal(match.matchMap.state, 'PAUSED');
				assert.equal(match.matchMap.maxRounds, 20);
			});

			it('is read from the game server after loading a round backup', async () => {
				// e.g. after a restart of the game server: the map is in the warmup again
				await startWarmup();
				match.setConfigVar('mp_maxrounds', '16');
				match.setConfigVar('mp_overtime_enable', 'false');
				match.setConfigVar('mp_overtime_maxrounds', '4');
				const file = `round_backup_${match.data.id}_20260101_120000_de_dust2_round09_score_05_03.txt`;
				assert.equal(await match.loadRoundBackupFile(file), true);
				assert.equal(match.matchMap.state, 'PAUSED');
				assert.equal(match.matchMap.maxRounds, 16);
				assert.equal(match.matchMap.overTimeEnabled, false);
				assert.equal(match.matchMap.overTimeMaxRounds, 4);
			});
		});

		it('ignores commands which are not available', async () => {
			await startWarmup();
			await alice('.pause');
			await alice('.tac');
			await alice('.stay');
			await alice('.switch');
			await alice('.restart');
			assert.equal(match.matchMap.state, 'WARMUP');
			assert.deepEqual(match.rconCommands, []);
		});
	});

	describe('knife round', () => {
		it('starts as soon as both teams are ready', async () => {
			await startWarmup({
				electionSteps: KNIFE_STEPS,
				rconCommands: { knife: ['exec knife'], match: ['exec match'] },
			});
			await alice('.ready');
			await bob('.ready');
			assert.equal(match.matchMap.state, 'KNIFE');
			const commands = [
				'mp_warmup_end',
				'exec knife',
				'mp_unpause_match',
				'mp_restartgame 3',
			];
			assert.deepEqual(getSent(...commands, 'exec match'), commands);
			assert.ok(!match.chat.includes('KNIFE FOR SIDE'));
			await match.tick(4000);
			assert.equal(match.chat.at(-1), 'KNIFE FOR SIDE');
		});

		it('pauses afterwards and does not count for the score', async () => {
			await startWarmup({ electionSteps: KNIFE_STEPS });
			await alice('.ready');
			await bob('.ready');
			await match.tick(4000);
			await match.startRound(0, 0);
			match.clearCommands();
			await match.endRound('TERRORIST', 0, 1);

			assert.equal(match.matchMap.state, 'AFTER_KNIFE');
			assert.equal(match.matchMap.knifeWinner, 'TEAM_B');
			assert.equal(getKnifeWinnerSide(match.matchMap), null); // not chosen yet
			assert.deepEqual(match.matchMap.score, { teamA: 0, teamB: 0 });
			assert.deepEqual(getSent('mp_pause_match'), ['mp_pause_match']);
			assert.equal(match.chat[0], 'Beta WON THE KNIFE');
			const event = match.events.find((event) => event.type === 'KNIFE_END');
			assert.equal(event?.winnerTeam.name, 'Beta');
			assert.ok(!getEventTypes().includes('ROUND_END'));
		});

		it('lets only the winner choose a side', async () => {
			await playKnifeRound('CT');
			for (const command of ['.stay', '.switch', '.ct', '.t']) {
				match.clearCommands();
				await bob(command);
				assert.equal(match.matchMap.state, 'AFTER_KNIFE');
				assert.deepEqual(match.chat, [
					'ONLY THE WINNER OF THE KNIFE ROUND CAN CHOOSE THE SIDE!',
				]);
			}
			assert.ok(!getEventTypes().includes('KNIFE_SIDE_CHOSEN'));
		});

		const choices = [
			{ winner: 'CT', command: '.stay', startAsCtTeam: 'TEAM_A', chosenSide: 'CT' },
			{ winner: 'CT', command: '.switch', startAsCtTeam: 'TEAM_B', chosenSide: 'T' },
			{ winner: 'CT', command: '.ct', startAsCtTeam: 'TEAM_A', chosenSide: 'CT' },
			{ winner: 'CT', command: '.t', startAsCtTeam: 'TEAM_B', chosenSide: 'T' },
			{ winner: 'TERRORIST', command: '.stay', startAsCtTeam: 'TEAM_A', chosenSide: 'T' },
			{ winner: 'TERRORIST', command: '.switch', startAsCtTeam: 'TEAM_B', chosenSide: 'CT' },
			{ winner: 'TERRORIST', command: '.ct', startAsCtTeam: 'TEAM_B', chosenSide: 'CT' },
			{ winner: 'TERRORIST', command: '.t', startAsCtTeam: 'TEAM_A', chosenSide: 'T' },
		] as const;
		choices.forEach(({ winner, command, startAsCtTeam, chosenSide }) => {
			it(`starts the map after ${command} of the ${winner} team`, async () => {
				await playKnifeRound(winner);
				await (winner === 'CT' ? alice(command) : bob(command));
				assert.equal(match.matchMap.state, 'IN_PROGRESS');
				assert.equal(match.matchMap.startAsCtTeam, startAsCtTeam);
				assert.equal(getKnifeWinnerSide(match.matchMap), chosenSide);
				const event = match.events.find((event) => event.type === 'KNIFE_SIDE_CHOSEN');
				const ctTeam = startAsCtTeam === 'TEAM_A' ? 'Alpha' : 'Beta';
				const tTeam = startAsCtTeam === 'TEAM_A' ? 'Beta' : 'Alpha';
				assert.deepEqual(
					[
						event?.winnerTeam.name,
						event?.winnerSide,
						event?.ctTeam.name,
						event?.tTeam.name,
					],
					[winner === 'CT' ? 'Alpha' : 'Beta', chosenSide, ctTeam, tTeam]
				);
				assert.deepEqual([event?.mapIndex, event?.mapName], [0, 'de_dust2']);
				// the teams have to be swapped before the map starts
				assert.deepEqual(
					getSent('mp_swapteams', 'mp_restartgame 10'),
					startAsCtTeam === 'TEAM_B'
						? ['mp_swapteams', 'mp_restartgame 10']
						: ['mp_restartgame 10']
				);
			});
		});

		it('is restarted if both teams agree', async () => {
			await startWarmup({ electionSteps: KNIFE_STEPS });
			await alice('.ready');
			await bob('.ready');
			await match.tick(4000);
			match.clearCommands();

			await alice('.restart');
			assert.deepEqual(match.chat, [
				'Alpha WANTS TO RESTART THE KNIFE ROUND',
				'AGREE WITH .restart',
			]);
			assert.deepEqual(getSent('mp_restartgame 3'), []);
			await bob('.restart');
			assert.deepEqual(getSent('mp_restartgame 3'), ['mp_restartgame 3']);
			assert.deepEqual(match.matchMap.knifeRestart, { teamA: false, teamB: false });
		});

		it('is restarted afterwards if the winner wants it', async () => {
			await playKnifeRound('CT');
			await alice('.restart');
			assert.equal(match.matchMap.state, 'KNIFE');
			assert.equal(match.matchMap.knifeWinner, null);
			assert.deepEqual(getSent('mp_restartgame 3'), ['mp_restartgame 3']);
		});

		it('is not restarted afterwards if only the loser wants it', async () => {
			await playKnifeRound('CT');
			await bob('.restart');
			assert.equal(match.matchMap.state, 'AFTER_KNIFE');
			assert.deepEqual(getSent('mp_restartgame 3'), []);
		});

		describe('after the team internals were switched', () => {
			const switchTeamInternals = () =>
				match.updateMatchMap(0, { _switchTeamInternals: true });

			it('lets the other team choose the side', async () => {
				// TMT thinks Alpha is CT and won the knife round
				await playKnifeRound('CT');
				assert.equal(match.matchMap.knifeWinner, 'TEAM_A');
				// but Beta is CT and won it
				await switchTeamInternals();
				assert.equal(match.matchMap.knifeWinner, 'TEAM_B');

				// really on these sides, the helpers alice() and bob() use the other ones
				match.clearCommands();
				await say(ALICE, '.stay', 'TERRORIST');
				assert.equal(match.matchMap.state, 'AFTER_KNIFE');
				assert.deepEqual(match.chat, [
					'ONLY THE WINNER OF THE KNIFE ROUND CAN CHOOSE THE SIDE!',
				]);
				await say(BOB, '.stay', 'CT');
				assert.equal(match.matchMap.state, 'IN_PROGRESS');
				assert.equal(match.matchMap.startAsCtTeam, 'TEAM_B');
				assert.equal(getKnifeWinnerSide(match.matchMap), 'CT');
			});

			it('keeps the chosen side, but not the team which chose it', async () => {
				await playKnifeRound('CT');
				await alice('.t');
				assert.deepEqual(
					[match.matchMap.knifeWinner, getKnifeWinnerSide(match.matchMap)],
					['TEAM_A', 'T']
				);
				await switchTeamInternals();
				assert.deepEqual(
					[match.matchMap.knifeWinner, getKnifeWinnerSide(match.matchMap)],
					['TEAM_B', 'T']
				);
			});

			it('changes nothing for a map without a knife winner', async () => {
				await startLive();
				await switchTeamInternals();
				assert.equal(match.matchMap.knifeWinner, null);
			});
		});
	});

	describe('pause', () => {
		it('lasts until both teams are ready', async () => {
			await startLive();
			await bob('.pause');
			assert.equal(match.matchMap.state, 'PAUSED');
			assert.deepEqual(match.rconCommands.slice(-1), ['mp_pause_match']);
			assert.deepEqual(match.chat, ['Beta PAUSED THE MAP']);

			// the current round is played to the end
			await match.endRound('CT', 1, 0);
			assert.deepEqual(match.matchMap.score, { teamA: 1, teamB: 0 });
			await match.startFreezeTime(1, 0);

			await bob('.ready');
			assert.equal(match.matchMap.state, 'PAUSED');
			assert.deepEqual(getSent('mp_unpause_match'), []);
			await alice('.unpause');
			assert.equal(match.matchMap.state, 'IN_PROGRESS');
			assert.deepEqual(getSent('mp_unpause_match'), ['mp_unpause_match']);
			assert.equal(match.chat.at(-1), 'CONTINUE MAP');
			assert.deepEqual(match.matchMap.readyTeams, { teamA: false, teamB: false });
		});

		it('starts again without a ready team', async () => {
			await startLive();
			match.matchMap.readyTeams = { teamA: true, teamB: true };
			await alice('.pause');
			assert.deepEqual(match.matchMap.readyTeams, { teamA: false, teamB: false });
			await bob('.ready');
			assert.equal(match.matchMap.state, 'PAUSED');
		});

		it('ignores .ready if the map is not paused', async () => {
			await startLive();
			await alice('.ready');
			await bob('.ready');
			assert.deepEqual(match.rconCommands, []);
		});

		it('requests a tactical timeout for the side of the player', async () => {
			await startLive();
			match.setResponse('timeout_ct_start', 'Match pause is enabled - TimeOutCTs');
			match.setResponse('timeout_terrorist_start', 'Match pause is enabled - TimeOutTs');
			await alice('.tac');
			assert.equal(match.rconCommands[0], 'timeout_ct_start');
			assert.deepEqual(match.chat, ['Alpha TOOK A TACTICAL TIMEOUT']);
			match.clearCommands();
			await bob('.tac');
			assert.equal(match.rconCommands[0], 'timeout_terrorist_start');
			assert.deepEqual(match.chat, ['Beta TOOK A TACTICAL TIMEOUT']);
			assert.equal(match.matchMap.state, 'IN_PROGRESS');
		});

		it('does not announce a tactical timeout which was refused', async () => {
			await startLive();
			match.setResponse('timeout_ct_start', '');
			await alice('.tac');
			assert.deepEqual(match.rconCommands, ['timeout_ct_start']);
		});
	});

	describe('round backup', () => {
		const getFile = () =>
			`round_backup_${match.data.id}_20260101_120000_de_dust2_round03_score_02_01.txt`;

		it('is loaded and pauses the map', async () => {
			await startLive();
			const file = getFile();
			assert.equal(await match.loadRoundBackupFile(file), true);
			const loadCommand = `mp_backup_restore_load_file "${file}"`;
			assert.deepEqual(getSent('mp_warmup_end', loadCommand), ['mp_warmup_end', loadCommand]);
			assert.equal(match.matchMap.state, 'PAUSED');
		});

		it('is rejected if it is not a round backup of this match', async () => {
			await startLive();
			const otherMatch = 'round_backup_otherMatchId_20260101_120000_de_dust2_round03.txt';
			const invalidFiles = [
				otherMatch,
				'backup_round03.txt',
				`${getFile()}"; rcon_password hacked; echo "`,
				`${getFile()}\nrcon_password hacked`,
				`${getFile()}/../../cfg/server.cfg`,
			];
			for (const file of invalidFiles) {
				await assert.rejects(match.loadRoundBackupFile(file), { status: 400 });
			}
			assert.deepEqual(match.rconCommands, []);
			assert.equal(match.matchMap.state, 'IN_PROGRESS');
		});
	});

	describe('rcon commands with names', () => {
		/** Every character which would end a quoted value or a command. */
		const INJECTION = '"; rcon_password hacked\nquit\r';

		const assertNoInjection = () => {
			const injected = match.rconCommands.filter((command) => /[;\r\n]/.test(command));
			assert.deepEqual(injected, []);
		};

		it('cannot be ended by a map name', async () => {
			// only possible for matches saved before map names were validated by the HTTP API
			await startWarmup({ electionSteps: fixedMaps(`de_dust2${INJECTION}`) });
			// the first map change is already done, so load the map again
			void match.updateMatchMap(0, { _restart: true });
			await match.tick(16_000);
			assert.deepEqual(getSent('changelevel de_dust2 rcon_password hackedquit'), [
				'changelevel de_dust2 rcon_password hackedquit',
			]);
			assertNoInjection();
		});

		it('cannot be ended by the friendly map name in rcon commands', async () => {
			await startWarmup({ electionSteps: fixedMaps(`de_dust2/dust2${INJECTION}`) });
			await match.update({
				rconCommands: { init: ['hostname "%TMT_MAP_NAME%"'] },
				_execRconCommandsInit: true,
			});
			assert.deepEqual(match.rconCommands, ['hostname "dust2 rcon_password hackedquit"']);
		});

		it('cannot be ended by the log secret', async () => {
			await startWarmup();
			await match.update({ logSecret: `secret${INJECTION}` });
			const logAddress = match.rconCommands.filter((command) =>
				command.startsWith('logaddress_add_http')
			);
			assert.deepEqual(logAddress, [
				`logaddress_add_http "http://127.0.0.1:8080/api/matches/${match.data.id}/server/log/secret rcon_password hackedquit"`,
			]);
			assertNoInjection();
		});
	});

	describe('restart of the current map', () => {
		const kill = `${ALICE}<CT>" [0 0 0] killed ${BOB}<TERRORIST>" [0 0 0] with "awp"`;
		const getAliceKills = () =>
			match.matchMap.playerStats.find(
				(stats) => stats.steamId64 === TEAMS.teamA.playerSteamIds64[0]
			)?.kills;
		const countKillRows = () =>
			db
				.prepare<[string], { count: number }>(
					'SELECT COUNT(*) AS count FROM matchPlayerEventKill WHERE matchId = ? AND mapIndex = 0'
				)
				.get(match.data.id)?.count;

		it('loads the map again and keeps the player stats until the first round starts', async () => {
			await startLive();
			await match.log(kill);
			await match.endRound('CT', 1, 0);
			await match.startRound(1, 0);
			await match.log(kill);
			assert.equal(getAliceKills(), 2);
			assert.deepEqual(match.matchMap.score, { teamA: 1, teamB: 0 });

			void match.updateMatchMap(0, { _restart: true });
			// 15 seconds, but they start after a chat message
			await match.tick(16_000);
			assert.deepEqual(getSent('changelevel de_dust2'), ['changelevel de_dust2']);
			assert.equal(match.matchMap.state, 'WARMUP');
			assert.deepEqual(match.matchMap.score, { teamA: 0, teamB: 0 });
			// kept: the map might have been restarted by mistake
			assert.equal(getAliceKills(), 2);
			assert.equal(countKillRows(), 2);

			match.matchMap.state = 'IN_PROGRESS';
			await match.startRound(0, 0);
			assert.equal(getAliceKills(), 0);
			assert.equal(countKillRows(), 0);
		});

		it('is only possible for the current map', async () => {
			await startLive({ electionSteps: fixedMaps('de_dust2', 'de_nuke') });
			await assert.rejects(match.updateMatchMap(1, { _restart: true }), { status: 409 });
			await match.tick(16_000);
			assert.equal(match.data.currentMap, 0);
			assert.equal(match.matchMap.state, 'IN_PROGRESS');
			assert.deepEqual(getSent('changelevel de_dust2', 'changelevel de_nuke'), []);
		});

		it('loads the map only once if it is renamed at the same time', async () => {
			await startLive();
			void match.updateMatchMap(0, { name: 'de_nuke', _restart: true });
			await match.tick(32_000);
			assert.deepEqual(getSent('changelevel de_nuke'), ['changelevel de_nuke']);
			assert.equal(match.matchMap.state, 'WARMUP');
		});
	});

	describe('map end', () => {
		it('announces the winner and loads the next map', async () => {
			await startLive({ electionSteps: fixedMaps('de_dust2', 'de_nuke', 'de_mirage') });
			await winMap('TEAM_A');
			const [dust2] = match.data.matchMaps;
			assert.equal(dust2?.state, 'FINISHED');
			assert.deepEqual(dust2.score, { teamA: 13, teamB: 4 });
			assert.ok(match.chat.includes('1. MAP FINISHED (WINNER: Alpha)'));
			assert.equal(match.chat.at(-1), 'MAP WILL BE CHANGED TO de_nuke IN 25 SECONDS');
			const event = match.events.find((event) => event.type === 'MAP_END');
			assert.equal(event?.winnerTeam?.name, 'Alpha');
			assert.deepEqual([event.mapIndex, event.scoreTeamA, event.scoreTeamB], [0, 13, 4]);

			// the game server shows the scoreboard first
			await match.tick(24_000);
			assert.equal(match.matchMap.state, 'MAP_CHANGE');
			assert.deepEqual(getSent('changelevel de_nuke'), []);
			await match.tick(1000);
			assert.deepEqual(getSent('changelevel de_nuke'), ['changelevel de_nuke']);
			assert.equal(match.matchMap.name, 'de_nuke');
			assert.equal(match.matchMap.state, 'WARMUP');
			assert.equal(match.data.state, 'MATCH_MAP');
		});

		it('can be a draw', async () => {
			await startLive();
			match.matchMap.overTimeEnabled = false;
			match.matchMap.score = { teamA: 11, teamB: 12 };
			await match.endRound('TERRORIST', 12, 12);
			await match.endMap(12, 12);
			assert.equal(match.matchMap.state, 'FINISHED');
			assert.ok(match.chat.includes('1. MAP FINISHED (DRAW)'));
			const mapEnd = match.events.find((event) => event.type === 'MAP_END');
			assert.equal(mapEnd?.winnerTeam, null);
			const matchEnd = match.events.find((event) => event.type === 'MATCH_END');
			assert.equal(matchEnd?.winnerTeam, null);
		});

		it('is ignored if the map is not live', async () => {
			await startWarmup();
			await match.endMap(0, 0);
			assert.equal(match.matchMap.state, 'WARMUP');
			assert.ok(!getEventTypes().includes('MAP_END'));
		});

		it('ends the match as soon as it is decided', async () => {
			await startLive({
				electionSteps: fixedMaps('de_dust2', 'de_nuke', 'de_mirage'),
				canClinch: true,
			});
			await winMap('TEAM_B');
			assert.equal(match.data.state, 'MATCH_MAP');
			await match.tick(25_000);
			await winMap('TEAM_B');
			assert.equal(match.data.state, 'FINISHED');
			const event = match.events.find((event) => event.type === 'MATCH_END');
			assert.equal(event?.winnerTeam?.name, 'Beta');
			assert.deepEqual([event.wonMapsTeamA, event.wonMapsTeamB], [0, 2]);
			assert.deepEqual(
				event.mapResults.map((map) => [map.mapName, map.scoreTeamA, map.scoreTeamB]),
				[
					['de_dust2', 4, 13],
					['de_nuke', 4, 13],
				]
			);
		});

		it('includes the advantage of a team', async () => {
			await startLive({
				electionSteps: fixedMaps('de_dust2', 'de_nuke', 'de_mirage'),
				teamA: { ...TEAMS.teamA, advantage: 1 },
				canClinch: true,
			});
			await winMap('TEAM_A');
			assert.equal(match.data.state, 'FINISHED');
		});

		it('continues until all maps are played if wanted', async () => {
			await startLive({
				electionSteps: fixedMaps('de_dust2', 'de_nuke', 'de_mirage'),
				canClinch: false,
			});
			await winMap('TEAM_A');
			await match.tick(25_000);
			await winMap('TEAM_A');
			assert.equal(match.data.state, 'MATCH_MAP');
			await match.tick(25_000);
			await winMap('TEAM_B');
			assert.equal(match.data.state, 'FINISHED');
			const event = match.events.find((event) => event.type === 'MATCH_END');
			assert.deepEqual([event?.wonMapsTeamA, event?.wonMapsTeamB], [2, 1]);
		});

		it('ends the match if it is already decided when clinching is switched on', async () => {
			await startLive({
				electionSteps: fixedMaps('de_dust2', 'de_nuke', 'de_mirage'),
				canClinch: false,
			});
			await winMap('TEAM_A');
			await match.tick(25_000);
			await winMap('TEAM_A');
			await match.tick(25_000);
			assert.equal(match.data.state, 'MATCH_MAP');
			await match.update({ canClinch: true });
			assert.equal(match.data.state, 'FINISHED');
			const event = match.events.find((event) => event.type === 'MATCH_END');
			assert.deepEqual([event?.wonMapsTeamA, event?.wonMapsTeamB], [2, 0]);
		});

		it('continues if it is not decided yet when clinching is switched on', async () => {
			await startLive({
				electionSteps: fixedMaps(
					'de_dust2',
					'de_nuke',
					'de_mirage',
					'de_inferno',
					'de_anubis'
				),
				canClinch: false,
			});
			await winMap('TEAM_A');
			await match.tick(25_000);
			await winMap('TEAM_A');
			await match.tick(25_000);
			// 2:0 in a best of five: three wins are needed
			await match.update({ canClinch: true });
			assert.equal(match.data.state, 'MATCH_MAP');
			assert.equal(match.matchMap.name, 'de_mirage');
			assert.ok(!getEventTypes().includes('MATCH_END'));
		});
	});

	describe('match end', () => {
		it('stops the match after a delay', async () => {
			await startLive({ matchEndAction: 'NONE', rconCommands: { end: ['exec end'] } });
			match.setResponse('status', getStatus('Alice'));
			await winMap('TEAM_A');
			assert.equal(match.chat.at(-1), 'MATCH IS FINISHED');
			await match.tick(59_000);
			assert.equal(match.data.isLive, true);
			assert.deepEqual(getSent('exec end'), []);

			await match.tick(1000);
			assert.equal(match.data.isLive, false);
			assert.equal(match.data.isStopped, true);
			assert.deepEqual(getSent('exec end', 'quit', 'kickid 2'), ['exec end']);
			assert.equal(match.chat.at(-1), 'TMT IS OFFLINE');
			assert.deepEqual(getEventTypes().slice(-3), ['MAP_END', 'MATCH_END', 'MATCH_STOP']);
		});

		it('waits longer if the game server does', async () => {
			await startLive();
			match.setConfigVar('mp_match_restart_delay', '90');
			await winMap('TEAM_A');
			await match.tick(89_000);
			assert.equal(match.data.isLive, true);
			await match.tick(1000);
			assert.equal(match.data.isLive, false);
		});

		it('kicks all players', async () => {
			await startLive({ matchEndAction: 'KICK_ALL' });
			match.setResponse('status', getStatus('Alice'));
			await winMap('TEAM_A');
			assert.equal(match.chat.at(-1), 'IN 60 SECONDS ALL PLAYERS GET KICKED');
			await match.tick(59_000);
			assert.deepEqual(getSent('kickid 2'), []);
			await match.tick(1000);
			assert.deepEqual(getSent('kickid 2', 'kickid 65535'), ['kickid 2']);
			assert.equal(match.data.isLive, false);
		});

		it('shuts down the game server', async () => {
			await startLive({ matchEndAction: 'QUIT_SERVER' });
			await winMap('TEAM_A');
			assert.equal(match.chat.at(-1), 'IN 60 SECONDS THE SERVER SHUTS DOWN');
			await match.tick(59_000);
			assert.deepEqual(getSent('quit'), []);
			await match.tick(1000);
			assert.deepEqual(getSent('quit'), ['quit']);
			assert.equal(match.data.isLive, false);
		});

		it('starts again in loop mode', async () => {
			await startLive({ mode: 'LOOP' });
			const countSavedStats = () =>
				['matchPlayerStats', 'matchPlayerEventKill'].map((table) =>
					db
						.prepare<[string]>(`SELECT count(*) FROM ${table} WHERE matchId = ?`)
						.pluck()
						.get(match.data.id)
				);
			await match.log(`${ALICE}<CT>" [0 0 0] killed ${BOB}<TERRORIST>" [0 0 0] with "ak47"`);
			await winMap('TEAM_A');
			assert.equal(match.data.players.length, 2);
			MatchService.save(match.data);
			assert.deepEqual(countSavedStats(), [2, 1]);
			await match.tick(61_000);
			assert.ok(match.chat.includes('ELECTION PROCESS RESTARTED'));
			assert.equal(match.data.state, 'MATCH_MAP');
			await match.tick(15_000);
			assert.equal(match.data.isLive, true);
			assert.equal(match.matchMap.state, 'WARMUP');
			assert.deepEqual(match.matchMap.score, { teamA: 0, teamB: 0 });
			assert.deepEqual(match.data.players, []);
			assert.deepEqual(match.matchMap.playerStats, []);
			assert.deepEqual(countSavedStats(), [0, 0]);

			// the second match
			await alice('.ready');
			await bob('.ready');
			assert.equal(match.matchMap.state, 'IN_PROGRESS');
			await match.tick(11_000);
			await winMap('TEAM_B');
			assert.equal(match.data.state, 'FINISHED');
			const matchEnds = match.events.filter((event) => event.type === 'MATCH_END');
			assert.deepEqual(
				matchEnds.map((event) => event.winnerTeam?.name),
				['Alpha', 'Beta']
			);
		});
	});

	describe('map change after a restart of TMT', () => {
		const getMapChanges = () =>
			match.rconCommands.filter((command) => command.startsWith('changelevel'));

		(['MAP_CHANGE', 'PENDING'] as const).forEach((state) => {
			it(`is started again if the state was ${state}`, async () => {
				match = await TestMatch.createElection(TEAMS);
				await match.tick(5000);
				// PENDING: TMT was killed after the election was finished, but before the announcement
				match.matchMap.state = state;
				match.clearCommands();

				await match.restartTmt();
				assert.equal(match.matchMap.state, 'MAP_CHANGE');
				assert.deepEqual(getMapChanges(), []);

				await match.tick(60_000);
				assert.equal(match.matchMap.state, 'WARMUP');
				assert.equal(getMapChanges().length, 1);
			});
		});

		it('is not done again if the map was already changed', async () => {
			await startWarmup();
			await match.restartTmt();
			await match.tick(60_000);
			assert.equal(match.matchMap.state, 'WARMUP');
			assert.deepEqual(getMapChanges(), []);
		});
	});

	describe('log during a delay', () => {
		const getChat = () =>
			match.events.flatMap((event) => (event.type === 'CHAT' ? event.message : []));

		it('is processed while the map goes live', async () => {
			await startWarmup();
			await alice('.ready');
			await bob('.ready');
			assert.equal(match.matchMap.state, 'IN_PROGRESS');
			await alice('.pause');
			assert.equal(match.matchMap.state, 'PAUSED');
			assert.ok(!match.chat.includes('MAP IS LIVE!'));
			await match.tick(11_000);
			assert.ok(match.chat.includes('MAP IS LIVE!'));
			assert.ok(getEventTypes().includes('MAP_START'));
		});

		it('is processed during the map change', async () => {
			await startLive({ electionSteps: fixedMaps('de_dust2', 'de_nuke') });
			await winMap('TEAM_A');
			assert.equal(match.matchMap.state, 'MAP_CHANGE');
			await alice('gg');
			assert.ok(getChat().includes('gg'));
			await match.tick(25_000);
			assert.deepEqual(getSent('changelevel de_nuke'), ['changelevel de_nuke']);
			assert.equal(match.matchMap.state, 'WARMUP');
		});

		it('is processed until the match is stopped after the match end', async () => {
			await startLive();
			await winMap('TEAM_A');
			assert.equal(match.data.state, 'FINISHED');
			await alice('gg');
			assert.ok(getChat().includes('gg'));
			assert.equal(match.data.isLive, true);
			await match.tick(60_000);
			assert.equal(match.data.isLive, false);
		});

		it('drops a pending map change if the election is restarted', async () => {
			await startLive({ electionSteps: fixedMaps('de_dust2', 'de_nuke') });
			await winMap('TEAM_A');
			await match.restartElection();
			await match.tick(30_000);
			assert.deepEqual(getSent('changelevel de_nuke', 'changelevel de_dust2'), [
				'changelevel de_dust2',
			]);
			assert.equal(match.matchMap.name, 'de_dust2');
			assert.equal(match.matchMap.state, 'WARMUP');
		});

		it('skips the match end actions if the map is restarted in the meantime', async () => {
			await startLive({ matchEndAction: 'KICK_ALL' });
			match.setResponse('status', getStatus('Alice'));
			await winMap('TEAM_A');
			assert.equal(match.data.state, 'FINISHED');
			await match.updateMatchMap(0, { _restart: true });
			await match.tick(61_000);
			assert.equal(match.data.state, 'MATCH_MAP');
			assert.equal(match.matchMap.state, 'WARMUP');
			assert.equal(match.data.isLive, true);
			assert.deepEqual(getSent('kickid 2'), []);
		});
	});

	describe('loop mode', () => {
		const CAROL = '"Carol<4><[U:1:12347]>';

		const getRestarts = () =>
			match.chat.filter((message) => message === 'ELECTION PROCESS RESTARTED').length;

		/** What the game server logs when a player leaves. */
		const leave = (player: string) => [
			`${player}<CT>" disconnected (reason "NETWORK_DISCONNECT_DISCONNECT_BY_USER")`,
			`${player}<CT>" [0 0 0] committed suicide with "world"`,
		];

		it('keeps the team of players who choose it during the map change', async () => {
			await startLive({ mode: 'LOOP' });
			await say(CAROL, '.team b', 'CT');
			await winMap('TEAM_A');
			await match.tick(61_000);
			assert.equal(match.data.players.length, 0);
			assert.equal(match.matchMap.state, 'MAP_CHANGE');
			await say(CAROL, '.team a', 'CT');
			await match.tick(20_000);
			assert.equal(match.matchMap.state, 'WARMUP');
			assert.deepEqual(
				match.data.players.map((player) => [player.name, player.team]),
				[['Carol', 'TEAM_A']]
			);
			await say(CAROL, '.ready', 'CT');
			assert.deepEqual(match.matchMap.readyTeams, { teamA: true, teamB: false });
		});

		it('starts again if the last player leaves', async () => {
			await startLive({ mode: 'LOOP' });
			await alice('hi');
			await bob('hi');
			match.setResponse('status', getStatus('Alice'));
			await match.log(...leave(BOB));
			await match.tick(2000);
			assert.equal(getRestarts(), 0);

			match.setResponse('status', getStatus());
			await match.log(...leave(ALICE));
			await match.tick(1000);
			assert.equal(getRestarts(), 1);
			await match.tick(20_000);
			assert.equal(match.matchMap.state, 'WARMUP');
			assert.deepEqual(match.data.players, []);
		});

		it('starts again only once if all players leave at the same time', async () => {
			await startLive({ mode: 'LOOP' });
			match.setResponse('status', getStatus());
			await winMap('TEAM_A');
			await match.log(...leave(ALICE), ...leave(BOB), ...leave(CAROL));
			await match.tick(120_000);
			assert.equal(getRestarts(), 1);
			assert.equal(match.matchMap.state, 'WARMUP');
			assert.deepEqual(match.data.players, []);

			// and again the next time
			await match.log(...leave(ALICE));
			await match.tick(20_000);
			assert.equal(getRestarts(), 2);
		});

		it('does not start again if the match was stopped', async () => {
			await startLive({ mode: 'LOOP' });
			await winMap('TEAM_A');
			await match.tick(60_000);
			await MatchService.remove(match.data.id);
			await match.tick(5000);
			assert.equal(match.data.state, 'FINISHED');
		});

		it('starts again if it is switched on during the match', async () => {
			await startLive({ mode: 'SINGLE' });
			await match.update({ mode: 'LOOP' });
			await winMap('TEAM_A');
			await match.tick(61_000);
			assert.equal(getRestarts(), 1);
			assert.equal(match.data.isLive, true);
			assert.equal(match.data.isStopped, false);
		});

		it('stops the match if it is switched off during the match', async () => {
			await startLive({ mode: 'LOOP' });
			await match.update({ mode: 'SINGLE' });
			await winMap('TEAM_A');
			await match.tick(61_000);
			assert.equal(getRestarts(), 0);
			assert.equal(match.data.isLive, false);
			assert.equal(match.data.isStopped, true);
		});

		it('stops the match if it is switched off right before the restart', async () => {
			await startLive({ mode: 'LOOP' });
			await winMap('TEAM_A');
			// the restart is delayed by one second after the match end delay
			await match.tick(60_000);
			await match.update({ mode: 'SINGLE' });
			await match.tick(5000);
			assert.equal(getRestarts(), 0);
			assert.equal(match.data.state, 'FINISHED');
			assert.equal(match.data.isLive, false);
			assert.equal(match.data.isStopped, true);
		});

		it('does not start again if it is switched off right after the last player left', async () => {
			await startLive({ mode: 'LOOP' });
			match.setResponse('status', getStatus());
			await match.log(...leave(ALICE));
			await match.update({ mode: 'SINGLE' });
			await match.tick(5000);
			assert.equal(getRestarts(), 0);
			assert.equal(match.data.state, 'MATCH_MAP');
			assert.equal(match.matchMap.state, 'IN_PROGRESS');
			assert.equal(match.data.isLive, true);
		});
	});

	it('plays a complete match', async () => {
		await startWarmup({
			electionSteps: [
				...KNIFE_STEPS,
				...fixedMaps('de_nuke'),
				{ map: { mode: 'FIXED', fixed: 'de_mirage' }, side: { mode: 'KNIFE' } },
			],
		});

		let score = { ct: 0, t: 0 };
		const playRounds = async (winner: 'CT' | 'TERRORIST', count: number) => {
			for (let i = 0; i < count; i++) {
				await match.startRound(score.ct, score.t);
				score[winner === 'CT' ? 'ct' : 't']++;
				await match.endRound(winner, score.ct, score.t);
			}
		};
		const switchSides = () => {
			assert.equal(match.chat.at(-1), 'SWITCHING SIDES');
			score = { ct: score.t, t: score.ct };
		};
		const endMap = async () => {
			await match.endMap(score.ct, score.t);
			score = { ct: 0, t: 0 };
		};

		// 1. map: Beta wins the knife round and starts as CT
		await alice('.ready');
		await bob('.ready');
		await match.tick(4000);
		await match.startRound(0, 0);
		await match.endRound('TERRORIST', 0, 1);
		await bob('.ct');
		await match.tick(11_000);
		await playRounds('CT', 5);
		await say(BOB, '.pause', 'CT');
		await playRounds('TERRORIST', 1);
		await say(ALICE, '.ready', 'TERRORIST');
		await say(BOB, '.ready', 'CT');
		await match.log('Match pause is disabled - mp_unpause_match');
		await playRounds('TERRORIST', 6);
		assert.deepEqual(match.matchMap.score, { teamA: 7, teamB: 5 });
		switchSides();
		await playRounds('CT', 6);
		assert.deepEqual(match.matchMap.score, { teamA: 13, teamB: 5 });
		await endMap();
		await match.tick(25_000);

		// 2. map: no knife round, Alpha starts as CT
		assert.equal(match.matchMap.name, 'de_nuke');
		await alice('.ready');
		await bob('.ready');
		await match.tick(11_000);
		await playRounds('TERRORIST', 12);
		switchSides();
		await playRounds('CT', 1);
		await endMap();
		await match.tick(25_000);

		// 3. map: Alpha wins the knife round and stays CT, decided in overtime
		assert.equal(match.matchMap.name, 'de_mirage');
		await alice('.ready');
		await bob('.ready');
		await match.tick(4000);
		await match.startRound(0, 0);
		await match.endRound('CT', 1, 0);
		await alice('.stay');
		await match.tick(11_000);
		await playRounds('CT', 12);
		switchSides();
		await playRounds('CT', 12);
		assert.deepEqual(match.matchMap.score, { teamA: 12, teamB: 12 });
		// no side switch before the overtime
		await playRounds('TERRORIST', 3);
		switchSides();
		await playRounds('CT', 1);
		await endMap();
		await match.tick(60_000);

		assert.equal(match.data.isLive, false);
		assert.deepEqual(match.logErrors, []);
		assert.deepEqual(
			getEventTypes().filter((type) => type !== 'ROUND_END'),
			[
				'MATCH_CREATE',
				...['ELECTION_MAP_STEP', 'ELECTION_SIDE_STEP'],
				...['ELECTION_MAP_STEP', 'ELECTION_SIDE_STEP'],
				...['ELECTION_MAP_STEP', 'ELECTION_SIDE_STEP'],
				'MAP_ELECTION_END',
				...['KNIFE_END', 'KNIFE_SIDE_CHOSEN', 'MAP_START', 'MAP_END'],
				...['MAP_START', 'MAP_END'],
				...['KNIFE_END', 'KNIFE_SIDE_CHOSEN', 'MAP_START', 'MAP_END'],
				'MATCH_END',
				'MATCH_STOP',
			]
		);
		const event = match.events.find((event) => event.type === 'MATCH_END');
		assert.equal(event?.winnerTeam?.name, 'Alpha');
		assert.deepEqual([event.wonMapsTeamA, event.wonMapsTeamB], [2, 1]);
		assert.deepEqual(
			event.mapResults.map((map) => [
				map.mapName,
				map.winnerTeam?.name,
				map.scoreTeamA,
				map.scoreTeamB,
			]),
			[
				['de_dust2', 'Alpha', 13, 5],
				['de_nuke', 'Beta', 0, 13],
				['de_mirage', 'Alpha', 16, 12],
			]
		);
	});
});

/** Response for the command `status` with an empty slot and these players. */
const getStatus = (...names: string[]) => `---------players--------
  id     time ping loss      state   rate adr name
65535 [NoChan]    0    0 challenging      0unknown ''
${names.map((name, i) => `   ${i + 2}    00:40    0    0     active 786432 127.0.0.1:65498 '${name}'\n`).join('')}#end`;
