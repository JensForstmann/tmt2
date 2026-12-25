import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { db } from '../src/database';
import { getDefined } from '../src/getDefined';
import * as MatchService from '../src/matchService';
import { createPlayer, TestMatch } from './testMatch';

const ALICE = '"Alice<2><[U:1:12345]><CT>"';

describe('saving', () => {
	let match: TestMatch;

	const getSaved = () => getDefined(MatchService.getMatchFromDatabase(match.data.id));

	/** Counts how often the match is saved while the function is executed. */
	const countSaves = async (fn: () => void | Promise<void>) => {
		db.exec(`
			CREATE TEMP TABLE saves (id INTEGER);
			CREATE TEMP TRIGGER onSave AFTER UPDATE ON match BEGIN INSERT INTO saves VALUES (1); END;
		`);
		try {
			await fn();
			for (let i = 0; i < 5; i++) {
				await setImmediate();
			}
			return db.prepare<[], { count: number }>('SELECT COUNT(*) AS count FROM saves').get()
				?.count;
		} finally {
			db.exec('DROP TRIGGER onSave; DROP TABLE saves;');
		}
	};

	/** Lets saving the maps fail, i.e. after the match itself was already saved. */
	const breakDatabase = () => {
		db.exec(`
			CREATE TEMP TRIGGER broken BEFORE UPDATE ON matchMap
			BEGIN SELECT RAISE(ABORT, 'broken'); END;
		`);
	};
	const repairDatabase = () => {
		db.exec('DROP TRIGGER IF EXISTS broken');
	};

	beforeEach(async () => {
		match = await TestMatch.createLive();
	});

	afterEach(async () => {
		repairDatabase();
		await match.stop();
	});

	it('saves a change without any time passing', async () => {
		match.matchMap.score.teamA = 7;
		await setImmediate();
		assert.equal(getSaved().matchMaps[0]?.score.teamA, 7);
	});

	it('saves the equipment when a player leaves the buyzone', async () => {
		await match.log(`${ALICE} left buyzone with [ weapon_knife weapon_awp kevlar(100) ]`);
		await setImmediate();
		const saved = getSaved().matchMaps[0]?.playerStats[0];
		assert.deepEqual(saved?.items, ['WEAPON_KNIFE', 'WEAPON_AWP']);
		assert.equal(saved.armor, 100);
	});

	it('saves several changes together and only once', async () => {
		const saves = await countSaves(() => {
			match.matchMap.score.teamA = 1;
			match.matchMap.score.teamB = 2;
			match.data.teamA.name = 'Gamma';
		});
		assert.equal(saves, 1);
		assert.equal(getSaved().teamA.name, 'Gamma');
	});

	it('does not save if only values changed which are not in the database', async () => {
		const saves = await countSaves(() => {
			match.matchMap.phaseTimer = null;
			match.data.tvPort = 27020;
			match.data.lastSavedAt = 1;
		});
		assert.equal(saves, 0);
	});

	it('saves nothing of a match if a part of it fails, and tries it again', async () => {
		breakDatabase();
		match.data.teamA.name = 'Gamma';
		match.matchMap.score.teamA = 7;
		await setImmediate();
		assert.equal(getSaved().teamA.name, 'Alpha');
		assert.ok(match.logErrors.some((error) => error.includes('broken')));

		repairDatabase();
		await match.tick(2000);
		assert.equal(getSaved().teamA.name, 'Gamma');
		assert.equal(getSaved().matchMaps[0]?.score.teamA, 7);
	});
});

describe('saving during the election', () => {
	it('never saves a step which is only half done', async () => {
		const match = await TestMatch.create({
			mapPool: ['de_ancient', 'de_dust2', 'de_mirage', 'de_nuke'],
			electionSteps: [
				{ map: { mode: 'BAN', who: 'TEAM_A' } },
				{ map: { mode: 'RANDOM_BAN' } },
				{ map: { mode: 'PICK', who: 'TEAM_B' }, side: { mode: 'PICK', who: 'TEAM_A' } },
				{ map: { mode: 'RANDOM_PICK' }, side: { mode: 'KNIFE' } },
			],
		});
		// checks every saved state
		const states = new Set<string>();
		db.exec(`
			CREATE TEMP TABLE elections (election TEXT, maps INTEGER);
			CREATE TEMP TRIGGER onSave AFTER UPDATE ON match
			BEGIN INSERT INTO elections VALUES (NEW.election, 0); END;
		`);
		try {
			await match.command(createPlayer('Alice', 'TEAM_A'), 'BAN', 'de_nuke');
			const pick = getDefined(match.data.election.remainingMaps[0]);
			await match.command(createPlayer('Bob', 'TEAM_B'), 'PICK', pick);
			await match.command(createPlayer('Alice', 'TEAM_A'), 'CT');
			assert.equal(match.data.state, 'MATCH_MAP');
			await setImmediate();

			const rows = db
				.prepare<[], { election: string }>('SELECT election FROM elections')
				.all();
			for (const row of rows) {
				const election = JSON.parse(row.election) as typeof match.data.election;
				const { currentStep, currentSubStep, history, remainingMaps } = election;
				states.add(`${currentStep} ${currentSubStep}`);
				// all steps before the current one are recorded, and nothing of the current one
				const recorded = currentSubStep === 'MAP' ? currentStep : currentStep + 1;
				assert.equal(history.length, recorded);
				assert.equal(remainingMaps.length, 4 - recorded);
				assert.equal(
					history.filter((entry) => entry.sideMode).length,
					Math.max(0, currentStep - 2)
				);
			}
			// also the automatic steps in between are saved
			assert.deepEqual([...states], ['1 MAP', '2 MAP', '2 SIDE', '3 MAP', '3 SIDE', '4 MAP']);
		} finally {
			db.exec('DROP TRIGGER onSave; DROP TABLE elections;');
			await match.stop();
		}
	});
});
