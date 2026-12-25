import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { IElectionStepAdd, IElectionStepSkip, ITeam, TSideFixed, TTeamAB } from '../../common';
import { db } from '../src/database';
import * as Election from '../src/election';
import { getLatestEventsFromDatabase } from '../src/events';
import * as MatchService from '../src/matchService';
import { createPlayer, TestMatch } from './testMatch';

type TSteps = (IElectionStepAdd | IElectionStepSkip)[];

const MAP_POOL = ['de_ancient', 'de_dust2', 'de_mirage', 'de_nuke'];
const KNIFE = { mode: 'KNIFE' } as const;

const alice = createPlayer('Alice', 'TEAM_A');
const bob = createPlayer('Bob', 'TEAM_B');
const nobody = createPlayer('Nobody', null);

const getName = (team: ITeam | null) => team?.name ?? '-';

describe('automatic election steps', () => {
	let match: TestMatch;

	afterEach(async () => {
		await match.stop();
	});

	it('lets the team choose the side after a step with a fixed map and side', async () => {
		match = await TestMatch.create({
			mapPool: MAP_POOL,
			electionSteps: [
				{
					map: { mode: 'FIXED', fixed: 'de_dust2' },
					side: { mode: 'FIXED', fixed: 'TEAM_A_CT' },
				},
				{
					map: { mode: 'FIXED', fixed: 'de_nuke' },
					side: { mode: 'PICK', who: 'TEAM_A' },
				},
			],
		});
		assert.equal(match.data.state, 'ELECTION');
		assert.equal(match.data.matchMaps.length, 1);
		await match.command(alice, 'T');
		assert.equal(match.data.state, 'MATCH_MAP');
		assert.deepEqual(
			match.data.matchMaps.map((map) => [map.name, map.startAsCtTeam]),
			[
				['de_dust2', 'TEAM_A'],
				['de_nuke', 'TEAM_B'],
			]
		);
	});

	it('finishes the election after a restart of TMT if only that was missing', async () => {
		match = await TestMatch.create({
			mapPool: MAP_POOL,
			electionSteps: [
				{
					map: { mode: 'FIXED', fixed: 'de_dust2' },
					side: { mode: 'PICK', who: 'TEAM_A' },
				},
			],
		});
		await match.command(alice, 'CT');
		// what is saved after the last step was recorded, but before the election was finished
		match.data.state = 'ELECTION';
		match.data.election.state = 'IN_PROGRESS';
		await match.restartTmt();
		assert.equal(match.data.election.state, 'FINISHED');
		assert.equal(match.data.state, 'MATCH_MAP');
		assert.equal(match.data.matchMaps.length, 1);
	});
});

describe('election configuration', () => {
	it('starts with the first step and all maps in lower case', () => {
		const election = Election.create(
			['DE_Dust2', '123/My_Map'],
			[{ map: { mode: 'AGREE' }, side: KNIFE }]
		);
		assert.equal(election.state, 'NOT_STARTED');
		assert.equal(election.currentStep, 0);
		assert.equal(election.currentSubStep, 'MAP');
		assert.deepEqual(election.remainingMaps, ['de_dust2', '123/my_map']);
	});

	it('needs a map in the map pool for every step except for fixed maps', () => {
		const steps: TSteps = [
			{ map: { mode: 'BAN', who: 'TEAM_A' } },
			{ map: { mode: 'FIXED', fixed: 'de_train' }, side: KNIFE },
			{ map: { mode: 'RANDOM_PICK' }, side: KNIFE },
		];
		assert.doesNotThrow(() => Election.create(['de_dust2', 'de_nuke'], steps));
		assert.throws(() => Election.create(['de_dust2'], steps), { status: 400 });
	});

	it('needs at least one step which results in a map', () => {
		assert.throws(() => Election.create(MAP_POOL, [{ map: { mode: 'RANDOM_BAN' } }]), {
			status: 400,
		});
		assert.throws(() => Election.create(MAP_POOL, []), { status: 400 });
	});

	describe('sides fixed to TEAM_X or TEAM_Y', () => {
		const agree = { mode: 'AGREE' } as const;
		const fixedSide: TSteps[number] = {
			map: agree,
			side: { mode: 'FIXED', fixed: 'TEAM_X_CT' },
		};

		(['TEAM_X_CT', 'TEAM_X_T', 'TEAM_Y_CT', 'TEAM_Y_T'] as const).forEach((fixed) => {
			it(`rejects ${fixed} if nobody can be TEAM_X or TEAM_Y`, () => {
				assert.throws(
					() =>
						Election.create(MAP_POOL, [{ map: agree, side: { mode: 'FIXED', fixed } }]),
					{ status: 400, message: /TEAM_X or TEAM_Y/ }
				);
			});
		});

		it('rejects them if the teams are determined too late or by other teams', () => {
			const invalidSteps: TSteps[] = [
				[fixedSide, { map: { mode: 'BAN', who: 'TEAM_X' } }],
				[{ map: { mode: 'BAN', who: 'TEAM_A' } }, fixedSide],
				[{ map: agree, side: { mode: 'PICK', who: 'TEAM_B' } }, fixedSide],
			];
			invalidSteps.forEach((steps) => {
				assert.throws(() => Election.create(MAP_POOL, steps), { status: 400 });
			});
		});

		it('allows them after a ban or pick by TEAM_X or TEAM_Y', () => {
			const validSteps: TSteps[] = [
				[{ map: { mode: 'BAN', who: 'TEAM_X' } }, fixedSide],
				[{ map: { mode: 'PICK', who: 'TEAM_Y' }, side: KNIFE }, fixedSide],
				[{ map: agree, side: { mode: 'PICK', who: 'TEAM_Y' } }, fixedSide],
				// map and side in the same step
				[{ map: { mode: 'PICK', who: 'TEAM_X' }, side: fixedSide.side }],
			];
			validSteps.forEach((steps) => {
				assert.doesNotThrow(() => Election.create(MAP_POOL, steps));
			});
		});
	});
});

describe('election', () => {
	let match: TestMatch;

	const start = async (electionSteps: TSteps, mapPool = MAP_POOL) => {
		match = await TestMatch.create({ mapPool, electionSteps });
	};

	const getMaps = () =>
		match.data.matchMaps.map(
			(map) =>
				`${map.name}: ${map.knifeForSide ? 'knife' : `${map.startAsCtTeam} starts as CT`}`
		);

	const getElectionEvents = () =>
		getLatestEventsFromDatabase(match.data.id).flatMap((event) => {
			switch (event.type) {
				case 'ELECTION_MAP_STEP':
					return `${event.mode} ${event.mapName} by ${getName(event.pickerTeam)}`;
				case 'ELECTION_SIDE_STEP':
					return `${event.mode} side ${event.pickerSide ?? '-'} by ${getName(event.pickerTeam)}, CT: ${getName(event.ctTeam)}, T: ${getName(event.tTeam)}`;
				case 'MAP_ELECTION_END':
					return `END ${event.mapNames.join(' ')}`;
				default:
					return [];
			}
		});

	const getHistory = () =>
		match.data.election.history.map((entry) => {
			const mapStep = `${entry.step} ${entry.mapMode} ${entry.map} by ${entry.mapTeam ?? '-'}`;
			if (!entry.sideMode) {
				return mapStep;
			}
			return `${mapStep}, ${entry.sideMode} side by ${entry.sideTeam ?? '-'}, CT: ${entry.startAsCtTeam ?? '-'}, map ${entry.matchMapIndex ?? '-'}`;
		});

	afterEach(async () => {
		mock.restoreAll();
		await match.stop();
	});

	it('elects three maps with bans, picks and a random last map', async () => {
		await start([
			{ map: { mode: 'BAN', who: 'TEAM_A' } },
			{ map: { mode: 'PICK', who: 'TEAM_B' }, side: { mode: 'PICK', who: 'TEAM_A' } },
			{ map: { mode: 'PICK', who: 'TEAM_A' }, side: { mode: 'PICK', who: 'TEAM_B' } },
			{ map: { mode: 'RANDOM_PICK' }, side: KNIFE },
		]);
		assert.equal(match.data.election.state, 'NOT_STARTED');

		await match.command(alice, 'BAN', 'de_nuke');
		assert.equal(match.data.election.state, 'IN_PROGRESS');
		assert.deepEqual(match.data.election.remainingMaps, [
			'de_ancient',
			'de_dust2',
			'de_mirage',
		]);

		await match.command(bob, 'PICK', 'de_mirage');
		assert.deepEqual(match.data.election.remainingMaps, ['de_ancient', 'de_dust2']);
		// the side is not chosen yet
		assert.deepEqual(getHistory(), ['0 BAN de_nuke by TEAM_A', '1 PICK de_mirage by TEAM_B']);
		await match.command(alice, 'T');
		await match.command(alice, 'PICK', 'de_dust2');
		assert.equal(match.data.state, 'ELECTION');
		await match.command(bob, 'CT');

		assert.equal(match.data.election.state, 'FINISHED');
		assert.equal(match.data.state, 'MATCH_MAP');
		assert.deepEqual(getMaps(), [
			'de_mirage: TEAM_B starts as CT',
			'de_dust2: TEAM_B starts as CT',
			'de_ancient: knife',
		]);
		assert.deepEqual(getElectionEvents(), [
			'BAN de_nuke by Alpha',
			'PICK de_mirage by Beta',
			'PICK side T by Alpha, CT: Beta, T: Alpha',
			'PICK de_dust2 by Alpha',
			'PICK side CT by Beta, CT: Beta, T: Alpha',
			'RANDOM_PICK de_ancient by -',
			'KNIFE side - by -, CT: -, T: -',
			'END de_mirage de_dust2 de_ancient',
		]);
		assert.deepEqual(getHistory(), [
			'0 BAN de_nuke by TEAM_A',
			'1 PICK de_mirage by TEAM_B, PICK side by TEAM_A, CT: TEAM_B, map 0',
			'2 PICK de_dust2 by TEAM_A, PICK side by TEAM_B, CT: TEAM_B, map 1',
			'3 RANDOM_PICK de_ancient by -, KNIFE side by -, CT: -, map 2',
		]);
	});

	it('changes to the first map 15 seconds after the election', async () => {
		await start([{ map: { mode: 'FIXED', fixed: 'de_dust2' }, side: KNIFE }]);
		assert.equal(match.data.matchMaps[0]?.state, 'MAP_CHANGE');

		await match.tick(14_999);
		assert.ok(!match.rconCommands.includes('changelevel de_dust2'));
		await match.tick(1);
		assert.ok(match.rconCommands.includes('changelevel de_dust2'));
		assert.equal(match.data.matchMaps[0].state, 'WARMUP');
	});

	it('uses the friendly name of a workshop map for the players and the id for the server', async () => {
		await start(
			[{ map: { mode: 'PICK', who: 'TEAM_A' }, side: KNIFE }],
			['123456/My_Map', 'de_dust2']
		);
		await match.command(alice, 'PICK', '123456');
		assert.equal(match.data.election.state, 'NOT_STARTED');

		await match.command(alice, 'PICK', 'MY_MAP');
		await match.tick(15_000);
		assert.deepEqual(getMaps(), ['123456/my_map: knife']);
		assert.ok(match.rconCommands.includes('host_workshop_map 123456'));
	});

	describe('TEAM_X and TEAM_Y', () => {
		const steps: TSteps = [
			{ map: { mode: 'BAN', who: 'TEAM_X' } },
			{ map: { mode: 'PICK', who: 'TEAM_Y' }, side: { mode: 'PICK', who: 'TEAM_X' } },
		];

		it('makes the team which starts to TEAM_X', async () => {
			await start(steps);
			assert.equal(match.data.election.teamX, null);

			await match.command(bob, 'BAN', 'de_nuke');
			assert.equal(match.data.election.teamX, 'TEAM_B');
			assert.equal(match.data.election.teamY, 'TEAM_A');

			await match.command(bob, 'PICK', 'de_dust2');
			assert.equal(match.data.election.currentSubStep, 'MAP');
			await match.command(alice, 'PICK', 'de_dust2');
			await match.command(alice, 'CT');
			assert.deepEqual(getMaps(), []);
			await match.command(bob, 'CT');
			assert.deepEqual(getMaps(), ['de_dust2: TEAM_B starts as CT']);
			assert.deepEqual(getHistory(), [
				'0 BAN de_nuke by TEAM_B',
				'1 PICK de_dust2 by TEAM_A, PICK side by TEAM_B, CT: TEAM_B, map 0',
			]);
		});

		it('makes the team which starts to TEAM_Y if it is the turn of TEAM_Y', async () => {
			await start([{ map: { mode: 'BAN', who: 'TEAM_Y' } }, ...steps]);
			await match.command(alice, 'BAN', 'de_nuke');
			assert.equal(match.data.election.teamX, 'TEAM_B');
			assert.equal(match.data.election.teamY, 'TEAM_A');
		});
	});

	describe('AGREE', () => {
		it('takes a map as soon as both teams want the same', async () => {
			await start([{ map: { mode: 'AGREE' }, side: KNIFE }]);

			await match.command(alice, 'AGREE', 'de_nuke');
			await match.command(alice, 'AGREE', 'de_dust2');
			await match.command(bob, 'AGREE', 'de_mirage');
			assert.deepEqual(match.data.election.currentAgree, {
				teamA: 'de_dust2',
				teamB: 'de_mirage',
			});
			assert.deepEqual(getMaps(), []);

			await match.command(alice, 'AGREE', 'de_mirage');
			assert.deepEqual(getMaps(), ['de_mirage: knife']);
			// both teams agreed: neither the event nor the history names a team
			assert.equal(getElectionEvents()[0], 'AGREE de_mirage by -');
			assert.deepEqual(getHistory(), [
				'0 AGREE de_mirage by -, KNIFE side by -, CT: -, map 0',
			]);
		});

		it('takes a map with .pick like with .agree', async () => {
			await start([
				{ map: { mode: 'AGREE' }, side: KNIFE },
				{ map: { mode: 'AGREE' }, side: KNIFE },
			]);
			await match.command(bob, 'HELP');
			assert.ok(match.chat.includes('COMMANDS: .agree, .map, .pick, .restart'));

			await match.command(alice, 'PICK', 'de_nuke');
			assert.deepEqual(match.data.election.currentAgree, { teamA: 'de_nuke', teamB: null });
			await match.command(bob, 'PICK', 'de_nuke');
			// mixed with .agree
			await match.command(alice, 'PICK', 'de_dust2');
			await match.command(bob, 'AGREE', 'de_dust2');
			assert.deepEqual(getMaps(), ['de_nuke: knife', 'de_dust2: knife']);
			assert.deepEqual(getElectionEvents().slice(0, 1), ['AGREE de_nuke by -']);
		});

		it('tells a player without a team only once about it with .pick', async () => {
			await start([{ map: { mode: 'AGREE' }, side: KNIFE }]);
			await match.command(nobody, 'PICK', 'de_nuke');
			const notAssigned = match.chat.filter((message) => message.includes('NOT ASSIGNED'));
			assert.deepEqual(notAssigned, ['PLAYER Nobody NOT ASSIGNED!']);
			assert.deepEqual(match.data.election.currentAgree, { teamA: null, teamB: null });
		});

		it('does not keep the wanted maps for the next step', async () => {
			const step = { map: { mode: 'AGREE' }, side: KNIFE } as const;
			await start([step, step]);
			await match.command(alice, 'AGREE', 'de_nuke');
			await match.command(bob, 'AGREE', 'de_nuke');
			assert.deepEqual(match.data.election.currentAgree, { teamA: null, teamB: null });
			assert.deepEqual(match.data.election.remainingMaps, [
				'de_ancient',
				'de_dust2',
				'de_mirage',
			]);
		});
	});

	describe('random steps', () => {
		const steps: TSteps = [
			{ map: { mode: 'RANDOM_BAN' } },
			{ map: { mode: 'RANDOM_PICK' }, side: { mode: 'RANDOM' } },
			{ map: { mode: 'PICK', who: 'TEAM_A' }, side: KNIFE },
		];

		it('uses the first map and TEAM_A as CT for the lowest random number', async () => {
			mock.method(Math, 'random', () => 0);
			await start(steps);
			assert.deepEqual(getMaps(), ['de_dust2: TEAM_A starts as CT']);
			assert.deepEqual(match.data.election.remainingMaps, ['de_mirage', 'de_nuke']);
			assert.deepEqual(getHistory(), [
				'0 RANDOM_BAN de_ancient by -',
				'1 RANDOM_PICK de_dust2 by -, RANDOM side by -, CT: TEAM_A, map 0',
			]);
		});

		it('uses the last map and TEAM_B as CT for the highest random number', async () => {
			mock.method(Math, 'random', () => 1 - Number.EPSILON);
			await start(steps);
			assert.deepEqual(getMaps(), ['de_mirage: TEAM_B starts as CT']);
			assert.deepEqual(match.data.election.remainingMaps, ['de_ancient', 'de_dust2']);
		});
	});

	describe('fixed sides', () => {
		// TEAM_B starts, so it is TEAM_X
		const expectedCtTeams: Record<TSideFixed, TTeamAB> = {
			TEAM_A_CT: 'TEAM_A',
			TEAM_A_T: 'TEAM_B',
			TEAM_B_CT: 'TEAM_B',
			TEAM_B_T: 'TEAM_A',
			TEAM_X_CT: 'TEAM_B',
			TEAM_X_T: 'TEAM_A',
			TEAM_Y_CT: 'TEAM_A',
			TEAM_Y_T: 'TEAM_B',
		};

		Object.entries(expectedCtTeams).forEach(([side, ctTeam]) => {
			it(`${side}: ${ctTeam} starts as CT`, async () => {
				const fixed = side as TSideFixed;
				await start([
					{ map: { mode: 'BAN', who: 'TEAM_X' } },
					{ map: { mode: 'FIXED', fixed: 'de_train' }, side: { mode: 'FIXED', fixed } },
				]);
				await match.command(bob, 'BAN', 'de_nuke');
				assert.deepEqual(getMaps(), [`de_train: ${ctTeam} starts as CT`]);

				const teams = ctTeam === 'TEAM_A' ? 'CT: Alpha, T: Beta' : 'CT: Beta, T: Alpha';
				assert.equal(getElectionEvents()[2], `FIXED side - by -, ${teams}`);
				assert.equal(
					getHistory()[1],
					`1 FIXED de_train by -, FIXED side by -, CT: ${ctTeam}, map 0`
				);
			});
		});
	});

	describe('invalid commands', () => {
		const steps: TSteps = [
			{ map: { mode: 'BAN', who: 'TEAM_A' } },
			{ map: { mode: 'PICK', who: 'TEAM_A' }, side: { mode: 'PICK', who: 'TEAM_B' } },
		];

		it('rejects the wrong team', async () => {
			await start(steps);
			await match.command(bob, 'BAN', 'de_nuke');
			assert.equal(match.chat.at(-1), 'NOT YOUR TURN!');
			assert.equal(match.data.election.currentStep, 0);

			await match.command(alice, 'BAN', 'de_nuke');
			await match.command(bob, 'PICK', 'de_dust2');
			assert.equal(match.chat.at(-1), 'NOT YOUR TURN!');
			await match.command(alice, 'PICK', 'de_dust2');
			await match.command(alice, 'T');
			assert.equal(match.chat.at(-1), 'NOT YOUR TURN!');
			await match.command(alice, 'CT');
			assert.equal(match.chat.at(-1), 'NOT YOUR TURN!');
			assert.deepEqual(getMaps(), []);
		});

		it('rejects unknown, missing and already banned maps', async () => {
			await start(steps);
			await match.command(alice, 'BAN', 'de_train');
			assert.ok(match.chat.includes('INVALID MAP: de_train'));
			await match.command(alice, 'BAN');
			assert.ok(match.chat.includes('INVALID MAP: '));
			assert.equal(match.data.election.currentStep, 0);

			await match.command(alice, 'BAN', 'de_nuke');
			await match.command(alice, 'PICK', 'de_nuke');
			assert.ok(match.chat.includes('INVALID MAP: de_nuke'));
			assert.equal(match.data.election.currentSubStep, 'MAP');
		});

		it('rejects players without a team', async () => {
			const agreeSteps: TSteps = [{ map: { mode: 'AGREE' }, side: KNIFE }];
			await start(agreeSteps);
			await match.command(nobody, 'AGREE', 'de_nuke');
			assert.ok(match.chat.includes('PLAYER Nobody NOT ASSIGNED!'));
			assert.deepEqual(match.data.election, Election.create(MAP_POOL, agreeSteps));
		});

		it('ignores commands which do not fit to the current step', async () => {
			await start(steps);
			await match.command(alice, 'PICK', 'de_nuke');
			await match.command(alice, 'AGREE', 'de_nuke');
			await match.command(alice, 'CT');
			await match.command(alice, 'T');
			assert.deepEqual(match.data.election, Election.create(MAP_POOL, steps));
		});

		it('ignores commands after the election', async () => {
			await start([{ map: { mode: 'PICK', who: 'TEAM_A' }, side: KNIFE }]);
			await match.command(alice, 'PICK', 'de_nuke');
			await match.command(alice, 'PICK', 'de_dust2');
			assert.deepEqual(getMaps(), ['de_nuke: knife']);
		});
	});

	describe('restart', () => {
		const steps: TSteps = [
			{ map: { mode: 'PICK', who: 'TEAM_A' }, side: KNIFE },
			{ map: { mode: 'PICK', who: 'TEAM_B' }, side: KNIFE },
			{ map: { mode: 'PICK', who: 'TEAM_A' }, side: KNIFE },
		];

		it('starts from scratch if both teams want it', async () => {
			await start(steps);
			await match.command(alice, 'PICK', 'de_nuke');
			MatchService.save(match.data);
			assert.equal(match.data.election.history.length, 1);

			await match.command(alice, 'RESTART');
			await match.command(alice, 'RESTART');
			assert.deepEqual(getMaps(), ['de_nuke: knife']);

			await match.command(bob, 'RESTART');
			assert.deepEqual(match.data.election, Election.create(MAP_POOL, steps));
			assert.deepEqual(getMaps(), []);
			assert.deepEqual(MatchService.getMatchFromDatabase(match.data.id)?.matchMaps, []);
		});

		it('forgets the wish to restart after the next step', async () => {
			await start(steps);
			await match.command(alice, 'RESTART');
			await match.command(alice, 'PICK', 'de_nuke');
			await match.command(bob, 'RESTART');
			assert.deepEqual(getMaps(), ['de_nuke: knife']);
		});

		it('changes nothing if the election steps are invalid', async () => {
			await start(steps);
			await match.command(alice, 'PICK', 'de_nuke');
			match.data.mapPool = [];
			await assert.rejects(match.restartElection(), { status: 400 });
			assert.deepEqual(getMaps(), ['de_nuke: knife']);
			assert.equal(match.data.election.currentStep, 1);
		});
	});

	describe('loading a map during the election', () => {
		const steps: TSteps = [
			{ map: { mode: 'PICK', who: 'TEAM_A' }, side: KNIFE },
			{ map: { mode: 'PICK', who: 'TEAM_B' }, side: KNIFE },
			{ map: { mode: 'PICK', who: 'TEAM_A' }, side: KNIFE },
		];

		/** Two maps are elected, the election waits for the third one. */
		const startWithTwoMaps = async () => {
			await start(steps);
			await match.command(alice, 'PICK', 'de_nuke');
			await match.command(bob, 'PICK', 'de_dust2');
		};

		/** The election is not ended and can still be finished. */
		const assertElectionContinues = async () => {
			await match.tick(16_000);
			assert.equal(match.data.state, 'ELECTION');
			assert.equal(match.data.currentMap, 0);
			assert.ok(!match.rconCommands.some((command) => command.startsWith('changelevel')));
			await match.command(alice, 'PICK', 'de_mirage');
			assert.equal(match.data.election.state, 'FINISHED');
		};

		it('rejects a restart of the current map', async () => {
			await startWithTwoMaps();
			await assert.rejects(match.updateMatchMap(0, { _restart: true }), { status: 409 });
			await assertElectionContinues();
		});

		it('rejects a switch to another map, but accepts the current one', async () => {
			await startWithTwoMaps();
			await assert.rejects(match.update({ currentMap: 1 }), { status: 409 });
			await match.update({ currentMap: 0 });
			await assertElectionContinues();
		});

		it('rejects a new name of the current map, but accepts the same name', async () => {
			await startWithTwoMaps();
			await assert.rejects(match.updateMatchMap(0, { name: 'de_train' }), { status: 409 });
			await match.updateMatchMap(0, { name: 'de_nuke' });
			assert.equal(match.data.matchMaps[0]?.name, 'de_nuke');
			await assertElectionContinues();
		});

		it('rejects loading a round backup', async () => {
			await startWithTwoMaps();
			const file = `round_backup_${match.data.id}_20260101_120000_de_dust2_round03_score_02_01.txt`;
			await assert.rejects(match.loadRoundBackupFile(file), { status: 409 });
			assert.ok(!match.rconCommands.includes('mp_warmup_end'));
			assert.equal(match.data.matchMaps[0]?.state, 'PENDING');
			await assertElectionContinues();
		});

		it('allows a new name of another map', async () => {
			await startWithTwoMaps();
			await match.updateMatchMap(1, { name: 'de_train' });
			assert.equal(match.data.matchMaps[1]?.name, 'de_train');
			await assertElectionContinues();
		});
	});

	describe('changing canClinch during the election', () => {
		const steps: TSteps = [
			{ map: { mode: 'PICK', who: 'TEAM_A' }, side: KNIFE },
			{ map: { mode: 'PICK', who: 'TEAM_B' }, side: KNIFE },
			{ map: { mode: 'PICK', who: 'TEAM_A' }, side: KNIFE },
		];

		/** An advantage which would decide the match if it was counted during the election. */
		const startWithAdvantage = async (advantage: number) => {
			match = await TestMatch.create({
				mapPool: MAP_POOL,
				electionSteps: steps,
				teamA: { name: 'Alpha', advantage: advantage },
			});
		};

		const toggleCanClinch = async () => {
			await match.update({ canClinch: false });
			await match.update({ canClinch: true });
		};

		const assertElectionContinues = async () => {
			assert.equal(match.data.state, 'ELECTION');
			assert.ok(!match.events.some((event) => event.type === 'MATCH_END'));
			await match.command(alice, 'PICK', 'de_mirage');
			assert.equal(match.data.election.state, 'FINISHED');
			assert.equal(match.data.state, 'MATCH_MAP');
		};

		it('does not end the match before a map is elected', async () => {
			await startWithAdvantage(1);
			await toggleCanClinch();
			await match.command(alice, 'PICK', 'de_nuke');
			await match.command(bob, 'PICK', 'de_dust2');
			await assertElectionContinues();
		});

		it('does not end the match after some maps are elected', async () => {
			await startWithAdvantage(2);
			await match.command(alice, 'PICK', 'de_nuke');
			await match.command(bob, 'PICK', 'de_dust2');
			await toggleCanClinch();
			await assertElectionContinues();
		});
	});

	describe('invalid election steps', () => {
		const steps: TSteps = [{ map: { mode: 'AGREE' }, side: KNIFE }];
		const invalidSteps: TSteps = [
			{ map: { mode: 'AGREE' }, side: { mode: 'FIXED', fixed: 'TEAM_X_CT' } },
		];

		it('are rejected when the match is updated', async () => {
			await start(steps);
			await assert.rejects(match.update({ electionSteps: invalidSteps }), { status: 400 });
			assert.deepEqual(match.data.electionSteps, steps);
		});

		it('do not prevent old matches from being loaded', async () => {
			await start(steps);
			// the election was not saved in older versions
			db.prepare('UPDATE match SET election = NULL, electionSteps = ? WHERE id = ?').run(
				JSON.stringify(invalidSteps),
				match.data.id
			);
			const oldMatch = MatchService.getMatchFromDatabase(match.data.id);
			assert.deepEqual(oldMatch?.electionSteps, invalidSteps);
			assert.equal(oldMatch.election.state, 'NOT_STARTED');
		});
	});

	describe('elections saved before the history was added', () => {
		const steps: TSteps = [
			{ map: { mode: 'PICK', who: 'TEAM_A' }, side: { mode: 'PICK', who: 'TEAM_B' } },
		];

		it('are loaded with an empty history', async () => {
			await start(steps);
			await match.command(alice, 'PICK', 'de_nuke');
			// JSON.stringify drops undefined
			const oldElection = { ...match.data.election, history: undefined };
			db.prepare('UPDATE match SET election = ? WHERE id = ?').run(
				JSON.stringify(oldElection),
				match.data.id
			);
			const oldMatch = MatchService.getMatchFromDatabase(match.data.id);
			assert.deepEqual(oldMatch?.election.history, []);
			assert.equal(oldMatch.election.currentSubStep, 'SIDE');
		});

		it('can be finished without the entry of the current step', async () => {
			await start(steps);
			await match.command(alice, 'PICK', 'de_nuke');
			match.data.election.history = [];
			await match.command(bob, 'CT');
			assert.deepEqual(getMaps(), ['de_nuke: TEAM_B starts as CT']);
			assert.deepEqual(getHistory(), []);
		});
	});

	it('explains the current step with the help command', async () => {
		await start([
			{ map: { mode: 'BAN', who: 'TEAM_A' } },
			{ map: { mode: 'AGREE' }, side: KNIFE },
		]);
		await match.command(bob, 'HELP');
		assert.deepEqual(match.chat.slice(-3), [
			'COMMANDS: .ban, .restart',
			'TEAM Alpha MUST .ban A MAP',
			'AVAILABLE MAPS: de_ancient, de_dust2, de_mirage, de_nuke',
		]);
	});
});
