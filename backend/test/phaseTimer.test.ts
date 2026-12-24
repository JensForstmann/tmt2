import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { IMatchCreateDto, IPhaseTimer, IPhaseTimerRoundEnd, TTeamAB } from '../../common';
import { createPlayer, TestMatch } from './testMatch';

const ALICE = createPlayer('Alice', 'TEAM_A');
const BOB = createPlayer('Bob', 'TEAM_B');

const FREEZE_TIME = 15;
const TEAM_INTRO = 6.5;
const TACTICAL_TIMEOUT = 60;

describe('phase timer', () => {
	let match: TestMatch;

	/** The match is in the second round, so there is no team intro. */
	const startLive = async (dto?: Partial<IMatchCreateDto>) => {
		match = await TestMatch.createLive(dto);
		match.matchMap.maxRounds = 24;
		await match.endRound('CT', 1, 0);
		await match.startFreezeTime(1, 0);
	};

	/** @param seconds remaining time from now on, null if unknown */
	const assertTimer = (
		phase: IPhaseTimer['phase'],
		seconds: number | null,
		timeoutTeam: TTeamAB | null = null
	) => {
		assert.deepEqual(match.matchMap.phaseTimer, {
			phase,
			endsAt: seconds === null ? null : Date.now() + seconds * 1000,
			timeoutTeam,
			roundEnd: null,
		});
	};

	/** @param seconds remaining time at the end of the round */
	const assertRoundEnd = (
		phase: IPhaseTimer['phase'],
		winner: IPhaseTimerRoundEnd['winner'],
		reason: IPhaseTimerRoundEnd['reason'],
		seconds: number | null
	) => {
		assert.equal(match.matchMap.phaseTimer?.phase, phase);
		assert.deepEqual(match.matchMap.phaseTimer.roundEnd, {
			winner,
			reason,
			timeLeft: seconds === null ? null : seconds * 1000,
		});
	};

	afterEach(async () => {
		await match.stop();
	});

	describe('freeze time', () => {
		it('starts before every round', async () => {
			await startLive();
			assertTimer('FREEZE_TIME', FREEZE_TIME);
			await match.tick(5000);
			assertTimer('FREEZE_TIME', FREEZE_TIME - 5);
		});

		it('includes the team intro in the first round of every half', async () => {
			await startLive();
			const roundsWithIntro = [];
			for (let roundsPlayed = 0; roundsPlayed <= 33; roundsPlayed++) {
				await match.startFreezeTime(roundsPlayed, 0);
				const endsAt = match.matchMap.phaseTimer?.endsAt ?? 0;
				if (endsAt === Date.now() + (FREEZE_TIME + TEAM_INTRO) * 1000) {
					roundsWithIntro.push(roundsPlayed);
				} else {
					assertTimer('FREEZE_TIME', FREEZE_TIME);
				}
			}
			assert.deepEqual(roundsWithIntro, [0, 12, 24, 27, 30, 33]);
		});

		it('has no team intro in the first round after a knife round', async () => {
			await startLive();
			match.matchMap.knifeWinner = 'TEAM_A';
			await match.startFreezeTime(0, 0);
			assertTimer('FREEZE_TIME', FREEZE_TIME);
			await match.startFreezeTime(6, 6);
			assertTimer('FREEZE_TIME', FREEZE_TIME + TEAM_INTRO);
		});

		it('starts right away, even before the map is announced as live', async () => {
			match = await TestMatch.createWarmup();
			await match.command(ALICE, 'READY');
			await match.log('"Bob<3><[U:1:12346]><TERRORIST>" say ".team b"');
			await match.log('"Bob<3><[U:1:12346]><TERRORIST>" say ".ready"');
			assert.equal(match.matchMap.state, 'IN_PROGRESS');
			// "MAP IS LIVE" comes after 11 seconds, but the log is processed in the meantime
			await match.tick(10_000);
			await match.startFreezeTime(0, 0);
			assertTimer('FREEZE_TIME', FREEZE_TIME + TEAM_INTRO);
			await match.tick(1000);
			assertTimer('FREEZE_TIME', FREEZE_TIME + TEAM_INTRO - 1);
		});
	});

	describe('round', () => {
		it('uses full seconds', async () => {
			await startLive();
			await match.log('World triggered "Round_Start"');
			assertTimer('ROUND', 115); // 1.92 minutes
		});

		it('has another time on hostage maps', async () => {
			await startLive();
			match.matchMap.name = 'cs_office';
			await match.log('World triggered "Round_Start"');
			assertTimer('ROUND', 120);
		});

		it('uses the common setting if there is none for the type of the map', async () => {
			await startLive();
			match.setConfigVar('mp_roundtime_defuse', '0');
			await match.log('World triggered "Round_Start"');
			assertTimer('ROUND', 300);
		});

		it('stops if a team is dead', async () => {
			await startLive();
			await match.log('World triggered "Round_Start"');
			await match.tick(20_000);
			await match.endRound('CT', 2, 0);
			assertRoundEnd('ROUND', 'CT', 'ELIMINATION', 95);
			await match.tick(5000);
			assertRoundEnd('ROUND', 'CT', 'ELIMINATION', 95);
			await match.startFreezeTime(2, 0);
			assertTimer('FREEZE_TIME', FREEZE_TIME);
		});

		it('has no time left if the bomb was not planted in time', async () => {
			await startLive();
			await match.log('World triggered "Round_Start"');
			await match.tick(114_900);
			await match.endRound('CT', 2, 0, 'SFUI_Notice_Target_Saved');
			assertRoundEnd('ROUND', 'CT', 'TIME_RAN_OUT', 0);
		});

		it('has no winner if it is a draw', async () => {
			await startLive();
			await match.log('World triggered "Round_Start"');
			await match.tick(15_000);
			await match.log(
				'World triggered "SFUI_Notice_Round_Draw" (CT "1") (T "0")',
				'World triggered "Round_End"'
			);
			assertRoundEnd('ROUND', null, null, 100);
		});

		it('has an unknown end if the setting cannot be read', async () => {
			await startLive();
			match.setResponse('mp_roundtime_defuse', 'Unknown command');
			await match.log('World triggered "Round_Start"');
			assertTimer('ROUND', null);
			await match.endRound('CT', 2, 0);
			assertRoundEnd('ROUND', 'CT', 'ELIMINATION', null);
		});
	});

	describe('bomb', () => {
		const plantBomb = () =>
			match.log(
				'"Bob<3><[U:1:12346]><TERRORIST>" triggered "Planted_The_Bomb" at bombsite B'
			);

		it('replaces the timer of the round', async () => {
			await startLive();
			await match.log('World triggered "Round_Start"');
			await match.tick(100_000);
			await plantBomb();
			assertTimer('BOMB', 40);
			await match.tick(22_000);
			await match.endRound('CT', 2, 0, 'SFUI_Notice_Bomb_Defused');
			assertRoundEnd('BOMB', 'CT', 'BOMB_DEFUSED', 18);
			await match.tick(3000);
			assertRoundEnd('BOMB', 'CT', 'BOMB_DEFUSED', 18);
			await match.startFreezeTime(2, 0);
			assertTimer('FREEZE_TIME', FREEZE_TIME);
		});

		it('has no time left if it explodes', async () => {
			await startLive();
			await match.log('World triggered "Round_Start"');
			await plantBomb();
			await match.tick(39_900); // CS2 logs it after about 41 seconds
			await match.endRound('TERRORIST', 1, 1, 'SFUI_Notice_Target_Bombed');
			assertRoundEnd('BOMB', 'T', 'BOMB_EXPLODED', 0);
		});

		it('stops if all CTs are dead', async () => {
			await startLive();
			await match.log('World triggered "Round_Start"');
			await plantBomb();
			await match.tick(10_000);
			await match.endRound('TERRORIST', 1, 1);
			assertRoundEnd('BOMB', 'T', 'ELIMINATION', 30);
		});

		it('is ignored if the round is already over', async () => {
			await startLive();
			await match.log('World triggered "Round_Start"');
			await match.endRound('TERRORIST', 1, 1);
			await match.tick(3000);
			await plantBomb();
			assertRoundEnd('ROUND', 'T', 'ELIMINATION', 115);
		});
	});

	describe('tactical timeout', () => {
		it('starts at the next freeze time if it is taken during a round', async () => {
			await startLive();
			await match.log('World triggered "Round_Start"');
			await match.log('Match pause is enabled - TimeOutTs');
			assertTimer('ROUND', 115);
			await match.endRound('CT', 2, 0);
			await match.startFreezeTime(2, 0);
			assertTimer('TACTICAL_TIMEOUT', TACTICAL_TIMEOUT, 'TEAM_B');

			// the complete freeze time follows
			await match.tick(60_000);
			await match.log('Match pause is disabled - TimeOutTs');
			assertTimer('FREEZE_TIME', FREEZE_TIME);

			// only once
			await match.startRound(2, 0);
			await match.endRound('CT', 3, 0);
			await match.startFreezeTime(3, 0);
			assertTimer('FREEZE_TIME', FREEZE_TIME);
		});

		it('is shown only once even if its end was not logged', async () => {
			await startLive();
			await match.log('World triggered "Round_Start"');
			await match.log('Match pause is enabled - TimeOutTs');
			await match.startRound(2, 0);
			await match.startFreezeTime(3, 0);
			assertTimer('FREEZE_TIME', FREEZE_TIME);
		});

		it('starts immediately during the freeze time', async () => {
			await startLive();
			await match.tick(5000);
			await match.log('Match pause is enabled - TimeOutCTs');
			assertTimer('TACTICAL_TIMEOUT', TACTICAL_TIMEOUT, 'TEAM_A');
		});

		it('knows the team after the sides were switched', async () => {
			await startLive();
			match.matchMap.score = { teamA: 7, teamB: 6 };
			await match.log('Match pause is enabled - TimeOutCTs');
			assertTimer('TACTICAL_TIMEOUT', TACTICAL_TIMEOUT, 'TEAM_B');
		});

		it('is dropped if it was cancelled during the round', async () => {
			await startLive();
			await match.log('World triggered "Round_Start"');
			await match.log('Match pause is enabled - TimeOutCTs');
			await match.log('Match pause is disabled - TimeOutCTs');
			assertTimer('ROUND', 115);
			await match.endRound('CT', 2, 0);
			await match.startFreezeTime(2, 0);
			assertTimer('FREEZE_TIME', FREEZE_TIME);
		});
	});

	it('starts the complete freeze time after a pause', async () => {
		await startLive();
		await match.command(ALICE, 'PAUSE');
		await match.tick(120_000);
		await match.command(ALICE, 'READY');
		await match.command(BOB, 'READY');
		await match.log('Match pause is disabled - mp_unpause_match');
		assertTimer('FREEZE_TIME', FREEZE_TIME);
	});

	it('is removed when a map is started or loaded again', async () => {
		match = await TestMatch.createWarmup({
			electionSteps: ['de_dust2', 'de_nuke'].map((map) => ({
				map: { mode: 'FIXED', fixed: map },
				side: { mode: 'FIXED', fixed: 'TEAM_A_CT' },
			})),
		});
		await match.log('World triggered "Round_Start"');
		assertTimer('ROUND', 115);
		await match.command(ALICE, 'READY');
		await match.command(BOB, 'READY');
		assert.equal(match.matchMap.phaseTimer, null);

		await match.tick(11_000);
		await match.startRound(0, 0);
		assertTimer('ROUND', 115);
		// to the next map and back
		for (const currentMap of [1, 0]) {
			void match.update({ currentMap });
			// 15 seconds, but they start after a chat message
			await match.tick(16_000);
		}
		assert.equal(match.matchMap.name, 'de_dust2');
		assert.equal(match.matchMap.state, 'WARMUP');
		assert.equal(match.matchMap.phaseTimer, null);
	});
});
