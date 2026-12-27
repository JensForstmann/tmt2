import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { PlayerStats } from '../../common';
import { db } from '../src/database';
import { getDefined } from '../src/getDefined';
import { TestMatch } from './testMatch';

const ALICE = '"Alice<2><[U:1:12345]><CT>"';
const BOB = '"Bob<3><[U:1:12346]><TERRORIST>"';
const CAROL = '"Carol<4><[U:1:12347]><CT>"';
const BOT = '"Rex<5><BOT><TERRORIST>"';

const STEAM_IDS: Record<string, string> = {
	[ALICE]: '76561197960278073',
	[BOB]: '76561197960278074',
	[CAROL]: '76561197960278075',
	[BOT]: 'BOT_Rex',
};

const POSITION = '[1766 -694 -352]';

interface IAttack {
	damage: number;
	/** health of the victim after the attack */
	health: number;
	damageArmor?: number;
	armor?: number;
	weapon?: string;
}

const attack = (
	from: string,
	to: string,
	{ damage, health, damageArmor = 0, armor = 0, weapon = 'ak47' }: IAttack
) =>
	`${from} ${POSITION} attacked ${to} ${POSITION} with "${weapon}" (damage "${damage}") (damage_armor "${damageArmor}") (health "${health}") (armor "${armor}") (hitgroup "left leg")`;

const kill = (from: string, to: string, details = '') =>
	`${from} ${POSITION} killed ${to} ${POSITION} with "awp"${details}`;

/** Returns only the properties which are also in the other object. */
const pick = (object: object, other: object) =>
	Object.fromEntries(Object.entries(object).filter(([key]) => key in other));

describe('player stats', () => {
	let match: TestMatch;

	const findStats = (player: string) =>
		match.matchMap.playerStats.find((stats) => stats.steamId64 === STEAM_IDS[player]);

	const assertStats = (player: string, expected: Partial<PlayerStats>) => {
		assert.deepEqual(pick(getDefined(findStats(player)), expected), expected);
	};

	const getRows = (table: 'Attack' | 'Kill' | 'Suicide' | 'Assist' | 'Blind') =>
		db
			.prepare<[string], object>(
				`SELECT * FROM matchPlayerEvent${table} WHERE matchId = ? ORDER BY id`
			)
			.all(match.data.id);

	const getUnrecognizedLines = () =>
		match.events.flatMap((event) =>
			event.type === 'LOG' && event.message.startsWith('Unrecognized') ? event.message : []
		);

	beforeEach(async () => {
		match = await TestMatch.createLive();
	});

	afterEach(async () => {
		await match.stop();
	});

	describe('damage', () => {
		it('counts the damage and updates health and armor of the victim', async () => {
			await match.log(
				`${BOB} left buyzone with [ weapon_ak47 kevlar(100) helmet ]`,
				attack(ALICE, BOB, { damage: 26, health: 74, damageArmor: 3, armor: 97 }),
				attack(ALICE, BOB, { damage: 20, health: 54, damageArmor: 2, armor: 95 })
			);
			assertStats(ALICE, { damage: 46, utilityDamage: 0, health: 100 });
			assertStats(BOB, { damage: 0, health: 54, armor: 95 });
		});

		it('counts not more than the remaining health', async () => {
			await match.log(
				attack(ALICE, BOB, { damage: 26, health: 74 }),
				attack(ALICE, BOB, { damage: 448, health: 0, weapon: 'awp' })
			);
			assertStats(ALICE, { damage: 100 });
		});

		it('corrects rounding errors of the game server', async () => {
			await match.log(
				attack(ALICE, BOB, { damage: 23, health: 77 }),
				attack(ALICE, BOB, { damage: 1, health: 75 })
			);
			assertStats(ALICE, { damage: 25 });
		});

		it('does not count health which was lost for other reasons, e.g. by falling', async () => {
			await match.log(attack(ALICE, BOB, { damage: 10, health: 60 }));
			assertStats(ALICE, { damage: 10 });
			assertStats(BOB, { health: 60 });
		});

		it('counts damage of grenades and fire as utility damage, too', async () => {
			await match.log(
				attack(ALICE, BOB, { damage: 20, health: 80, weapon: 'hegrenade' }),
				attack(ALICE, BOB, { damage: 8, health: 72, weapon: 'inferno' }),
				attack(ALICE, BOB, { damage: 30, health: 42 })
			);
			assertStats(ALICE, { damage: 58, utilityDamage: 28 });
		});

		it('does not count damage to teammates', async () => {
			await match.log(
				attack(ALICE, CAROL, { damage: 20, health: 80, weapon: 'hegrenade' }),
				attack(ALICE, ALICE, { damage: 15, health: 85, weapon: 'inferno' })
			);
			assertStats(ALICE, { damage: 0, utilityDamage: 0, health: 85 });
			assertStats(CAROL, { health: 80 });
		});

		it('calculates the average damage per round', async () => {
			await match.log(attack(ALICE, BOB, { damage: 60, health: 40 }));
			await match.endRound('CT', 1, 0);
			assertStats(ALICE, { averageDamagePerRound: 60 });
			await match.startRound(1, 0);
			await match.log(attack(ALICE, BOB, { damage: 31, health: 69 }));
			await match.endRound('CT', 2, 0);
			assertStats(ALICE, { damage: 91, averageDamagePerRound: 46 });
		});
	});

	describe('kills', () => {
		it('counts kills, headshots and deaths', async () => {
			await match.log(
				`${BOB} left buyzone with [ weapon_ak47 kevlar(100) helmet ]`,
				kill(ALICE, BOB, ' (headshot)'),
				kill(ALICE, BOT)
			);
			assertStats(ALICE, { kills: 2, headshots: 1, deaths: 0, state: 'ALIVE' });
			assertStats(BOB, {
				kills: 0,
				deaths: 1,
				state: 'DEAD',
				health: 0,
				armor: 0,
				items: [],
			});
			assertStats(BOT, { deaths: 1 });
		});

		it('counts only the death if a teammate was killed', async () => {
			await match.log(kill(ALICE, CAROL, ' (headshot)'));
			assertStats(ALICE, { kills: 0, headshots: 0 });
			assertStats(CAROL, { deaths: 1 });
		});

		it('ignores destroyed objects', async () => {
			await match.log(
				`${ALICE} ${POSITION} killed other "prop_dynamic<436>" ${POSITION} with "knife_t"`
			);
			assertStats(ALICE, { kills: 0 });
			assert.deepEqual(getRows('Kill'), []);
		});

		it('counts suicides as death', async () => {
			await match.log(
				`${ALICE} left buyzone with [ weapon_m4a1 weapon_hegrenade kevlar(100) helmet defuser ]`,
				`${ALICE} ${POSITION} committed suicide with "world"`
			);
			assertStats(ALICE, {
				kills: 0,
				deaths: 1,
				state: 'DEAD',
				health: 0,
				armor: 0,
				items: [],
			});
		});

		it('counts assists, but not if a teammate was killed', async () => {
			await match.log(
				`${ALICE} assisted killing ${BOB}`,
				`${ALICE} assisted killing ${CAROL}`
			);
			assertStats(ALICE, { assists: 1, kills: 0 });
		});

		it('counts flash assists like normal assists', async () => {
			await match.log(
				`${ALICE} flash-assisted killing ${BOB}`,
				`${ALICE} flash-assisted killing ${CAROL}`
			);
			assertStats(ALICE, { assists: 1, kills: 0 });
			assert.equal(getRows('Assist').length, 2);
			assert.deepEqual(getUnrecognizedLines(), []);
		});
	});

	it('writes unrecognized log lines into the match log', async () => {
		await match.log(
			`${ALICE} assisted in killing ${BOB}`,
			// these are fine
			`${ALICE} purchased "hegrenade"`,
			`${ALICE} ${POSITION} killed other "prop_dynamic<436>" ${POSITION} with "knife_t"`,
			`${ALICE} left buyzone with [ weapon_knife ]`,
			kill(ALICE, '"attacked<6><BOT><TERRORIST>"')
		);
		assert.deepEqual(getUnrecognizedLines(), [
			`Unrecognized log line of player ${getDefined(STEAM_IDS[ALICE])} (Alice): assisted in killing ${BOB}`,
		]);
		assertStats(ALICE, { assists: 0, kills: 1 });
	});

	it('counts flashed enemies, but not flashed teammates', async () => {
		await match.log(
			`${BOB} blinded for 3.75 by ${ALICE} from flashbang entindex 256`,
			`${CAROL} blinded for 1.20 by ${ALICE} from flashbang entindex 256`,
			`${ALICE} blinded for 2 by ${ALICE} from flashbang entindex 256`
		);
		assertStats(ALICE, { enemiesFlashed: 1 });
		assertStats(BOB, { enemiesFlashed: 0 });
	});

	it('knows the money', async () => {
		await match.log(
			`${ALICE} money change 800+3250 = $4050 (tracked)`,
			`${ALICE} money change 4050-2700 = $1350 (tracked) (purchase: weapon_ak47)`
		);
		assertStats(ALICE, { money: 1350 });
	});

	it('knows the start money of an overtime', async () => {
		await match.log(`${ALICE} money change 14500-4500 = $10000`);
		assertStats(ALICE, { money: 10000 });
	});

	it('knows the equipment', async () => {
		await match.log(
			`${ALICE} left buyzone with [ weapon_knife weapon_m4a1 kevlar(93) helmet defuser ]`
		);
		assertStats(ALICE, {
			armor: 93,
			items: ['WEAPON_KNIFE', 'WEAPON_M4A1', 'HELMET', 'DEFUSER'],
		});

		await match.log(
			`${ALICE} picked up "hegrenade"`,
			`${ALICE} picked up "hegrenade"`,
			`${ALICE} picked up "vesthelm"`
		);
		assertStats(ALICE, {
			armor: 100,
			items: ['WEAPON_KNIFE', 'WEAPON_M4A1', 'HELMET', 'DEFUSER', 'HEGRENADE'],
		});

		await match.log(`${ALICE} left buyzone with [ weapon_knife ]`);
		assertStats(ALICE, { armor: 0, items: ['WEAPON_KNIFE'] });

		await match.log(`${ALICE} left buyzone with [ ]`);
		assertStats(ALICE, { armor: 0, items: [] });
	});

	it('forgets the old equipment when a player spawns without it', async () => {
		await match.log(
			`${BOT} left buyzone with [ weapon_knife_t weapon_ak47 weapon_hegrenade kevlar(100) helmet ]`,
			`${BOT} picked up "knife"`,
			`${BOT} picked up "glock"`
		);
		assertStats(BOT, { armor: 0, items: ['KNIFE', 'GLOCK'] });
	});

	it('knows the money from the round stats', async () => {
		await match.log(
			`${ALICE} money change 1000+15000 = $16000 (tracked)`,
			`${BOT} money change 1000+300 = $1300 (tracked)`,
			'"fields" : "             accountid,   team,  money,  kills, deaths,assists"',
			'"player_0" : "               12345,      3,    800,      0,      0,      0"',
			// a bot and a player who is not known yet
			'"player_1" : "                   0,      2,    800,      0,      0,      0"',
			'"player_2" : "               99999,      2,    800,      0,      0,      0"'
		);
		assertStats(ALICE, { money: 800 });
		assertStats(BOT, { money: 1300 });
		assert.equal(match.matchMap.playerStats.length, 2);
	});

	it('knows money and equipment after a round backup was loaded', async () => {
		await match.log(kill(ALICE, BOB));
		await match.endRound('CT', 1, 0);
		await match.startRound(1, 0);
		await match.log(
			`${ALICE} left buyzone with [ weapon_knife weapon_m4a1 weapon_hegrenade kevlar(100) helmet ]`,
			`${ALICE} money change 1000+300 = $1300 (tracked)`,
			`${BOB} left buyzone with [ weapon_knife_t weapon_ak47 weapon_molotov kevlar(100) ]`,
			`${BOB} money change 1000+300 = $1300 (tracked)`,
			kill(ALICE, BOB)
		);
		assertStats(ALICE, { kills: 2 });

		await match.loadRoundBackup(1, 0, {
			playerLines: [
				`${ALICE} ${POSITION} committed suicide with "world"`,
				`${ALICE} picked up "knife"`,
				`${ALICE} picked up "hkp2000"`,
				`${ALICE} money change 800+6900 = $7700 (tracked)`,
				`${ALICE} picked up "hegrenade"`,
			],
			freezeTimeLines: [
				'"player_0" : "               12345,      3,   7700,      1,      0,      0"',
				// no "money change" is logged for the start money
				'"player_1" : "               12346,      2,    800,      0,      1,      0"',
				`${BOB} picked up "knife"`,
				`${BOB} picked up "glock"`,
			],
		});
		const alice = { money: 7700, armor: 0, items: ['KNIFE', 'HKP2000', 'HEGRENADE'] };
		const bob = { money: 800, armor: 0, items: ['KNIFE', 'GLOCK'] };
		assertStats(ALICE, alice);
		assertStats(BOB, bob);

		// bought while the match is paused
		await match.log(
			`${ALICE} money change 7700-1000 = $6700 (tracked) (purchase: item_assaultsuit)`,
			`${ALICE} picked up "vesthelm"`,
			'World triggered "Round_Start"'
		);
		// the kill of the second round and the suicide don't count anymore
		assertStats(ALICE, {
			kills: 1,
			deaths: 0,
			money: 6700,
			armor: 100,
			items: [...alice.items, 'HELMET'],
		});
		assertStats(BOB, { deaths: 1, ...bob });
	});

	it('removes thrown grenades from the equipment', async () => {
		await match.log(
			`${ALICE} left buyzone with [ weapon_knife weapon_m4a1 weapon_flashbang weapon_incgrenade weapon_hegrenade ]`,
			`${ALICE} picked up "smokegrenade"`,
			`${ALICE} threw hegrenade ${POSITION}`,
			`${ALICE} threw flashbang ${POSITION} flashbang entindex 256)`,
			`${ALICE} threw molotov ${POSITION}`,
			`${ALICE} threw smokegrenade ${POSITION}`,
			// nothing left to remove
			`${ALICE} threw decoy ${POSITION}`
		);
		assertStats(ALICE, { items: ['WEAPON_KNIFE', 'WEAPON_M4A1'] });
	});

	it('knows the helmet as soon as it was bought', async () => {
		await match.log(`${ALICE} picked up "vesthelm"`);
		assertStats(ALICE, { armor: 100, items: ['HELMET'] });
		await match.log(`${ALICE} left buyzone with [ kevlar(100) helmet ]`);
		assertStats(ALICE, { armor: 100, items: ['HELMET'] });

		// without helmet
		await match.log(`${BOB} picked up "vest"`);
		assertStats(BOB, { armor: 100, items: ['VEST'] });
	});

	it('knows who has the bomb', async () => {
		await match.log(`${BOB} triggered "Got_The_Bomb"`);
		assertStats(BOB, { items: ['C4'] });
		await match.log(`${BOB} triggered "Dropped_The_Bomb"`, `${BOT} triggered "Got_The_Bomb"`);
		assertStats(BOB, { items: [] });
		assertStats(BOT, { items: ['C4'] });
		await match.log(`${BOT} triggered "Planted_The_Bomb" at bombsite B`);
		assertStats(BOT, { items: [] });
	});

	it('lists the bomb only once', async () => {
		await match.log(`${BOB} picked up "c4"`, `${BOB} triggered "Got_The_Bomb"`);
		assertStats(BOB, { items: ['C4'] });
		await match.log(`${BOB} left buyzone with [ weapon_c4 weapon_ak47 kevlar(100) C4 ]`);
		assertStats(BOB, { armor: 100, items: ['WEAPON_AK47', 'C4'] });
		await match.log(`${BOB} triggered "Dropped_The_Bomb"`);
		assertStats(BOB, { items: ['WEAPON_AK47'] });
	});

	it('resets health and state in the next round', async () => {
		await match.log(
			attack(ALICE, BOB, { damage: 26, health: 74 }),
			kill(BOB, ALICE),
			`${BOT} disconnected (reason "Kicked")`
		);
		await match.endRound('TERRORIST', 0, 1);
		await match.startRound(0, 1);
		assertStats(ALICE, { state: 'ALIVE', health: 100, deaths: 1 });
		assertStats(BOB, { state: 'ALIVE', health: 100 });
		assertStats(BOT, { state: 'DISCONNECTED' });
	});

	(['WARMUP', 'KNIFE', 'FINISHED'] as const).forEach((state) => {
		it(`counts nothing if the state of the map is ${state}`, async () => {
			match.matchMap.state = state;
			await match.log(attack(ALICE, BOB, { damage: 100, health: 0 }), kill(ALICE, BOB));
			assert.deepEqual(match.matchMap.playerStats, []);
			assert.deepEqual(getRows('Attack'), []);
			assert.deepEqual(getRows('Kill'), []);
		});
	});

	it('saves all events with their details', async () => {
		await match.endRound('CT', 1, 0);
		await match.startRound(1, 0);
		await match.tick(1500);
		await match.log(
			attack(ALICE, BOB, { damage: 26, health: 74, weapon: 'awp' }),
			kill(ALICE, BOB, ' (headshot penetrated attackerblind)'),
			kill(ALICE, BOT, ' (noscope attackerinair)'),
			`${CAROL} assisted killing ${BOB}`,
			`${BOB} blinded for 3.75 by ${ALICE} from flashbang entindex 256`,
			`${CAROL} ${POSITION} committed suicide with "world"`
		);
		const base = {
			matchId: match.data.id,
			mapIndex: 0,
			roundNumber: 1,
			roundTimeMs: 1500,
		};
		const [from, to] = [STEAM_IDS[ALICE], STEAM_IDS[BOB]];
		const assertRows = (table: Parameters<typeof getRows>[0], expected: object[]) => {
			const expectedRows = expected.map((row) => ({ ...base, ...row }));
			assert.deepEqual(
				getRows(table).map((row, index) => pick(row, expectedRows[index] ?? {})),
				expectedRows
			);
		};

		assertRows('Attack', [
			{
				from,
				to,
				weapon: 'awp',
				damage: 26,
				health: 74,
				hitGroup: 'left leg',
				isFriendlyFire: 0,
			},
		]);
		assertRows('Kill', [
			{
				from,
				to,
				weapon: 'awp',
				headShot: 1,
				noScope: 0,
				penetrated: 1,
				attackerInAir: 0,
				attackerBlind: 1,
				isFriendlyFire: 0,
			},
			{
				from,
				to: 'BOT_Rex',
				weapon: 'awp',
				headShot: 0,
				noScope: 1,
				penetrated: 0,
				attackerInAir: 1,
				attackerBlind: 0,
				isFriendlyFire: 0,
			},
		]);
		assertRows('Assist', [{ from: STEAM_IDS[CAROL], to, isFriendlyFire: 0 }]);
		assertRows('Blind', [{ from, to, seconds: 3.75, isFriendlyFire: 0 }]);
		assertRows('Suicide', [{ to: STEAM_IDS[CAROL], weapon: 'world' }]);
	});

	it('counts the rounds before a player joined for the average damage, same as ingame', async () => {
		await match.log(attack(ALICE, BOB, { damage: 60, health: 40 }));
		await match.endRound('CT', 1, 0);
		await match.startRound(1, 0);
		await match.log(attack(CAROL, BOB, { damage: 40, health: 60 }));
		await match.endRound('CT', 2, 0);
		assertStats(ALICE, { damage: 60, averageDamagePerRound: 30 });
		assertStats(CAROL, { damage: 40, averageDamagePerRound: 20 });
	});

	it('calculates the average damage per round again after a loaded round backup', async () => {
		await match.log(attack(ALICE, BOB, { damage: 60, health: 40 }));
		await match.endRound('CT', 1, 0);
		await match.startRound(1, 0);
		await match.log(attack(ALICE, BOB, { damage: 31, health: 69 }));
		await match.endRound('CT', 2, 0);
		await match.startRound(2, 0);
		await match.log(attack(ALICE, BOB, { damage: 80, health: 20 }));
		await match.endRound('CT', 3, 0);
		assertStats(ALICE, { damage: 171, averageDamagePerRound: 57 });

		// load the backup: round 3 starts again
		await match.startRound(2, 0);
		assertStats(ALICE, { damage: 91, averageDamagePerRound: 46 });
		assertStats(BOB, { damage: 0, averageDamagePerRound: 0 });

		// load the backup: round 1 starts again
		await match.startRound(0, 0);
		assertStats(ALICE, { damage: 0, averageDamagePerRound: 0 });
	});

	it('removes everything after a loaded round backup', async () => {
		// round 1: all kinds of events, they must be kept
		await match.log(
			`${BOB} blinded for 3.75 by ${ALICE} from flashbang entindex 256`,
			attack(ALICE, BOB, { damage: 30, health: 70, weapon: 'hegrenade' }),
			attack(ALICE, BOB, { damage: 80, health: 0 }),
			kill(ALICE, BOB, ' (headshot)'),
			`${CAROL} assisted killing ${BOB}`,
			`${BOT} ${POSITION} committed suicide with "world"`
		);
		await match.endRound('CT', 1, 0);

		// round 2: the same for the other team
		await match.startRound(1, 0);
		await match.log(
			`${ALICE} blinded for 3.75 by ${BOB} from flashbang entindex 256`,
			attack(BOB, ALICE, { damage: 100, health: 0 }),
			kill(BOB, ALICE),
			`${BOT} assisted killing ${ALICE}`,
			`${CAROL} ${POSITION} committed suicide with "world"`
		);
		await match.endRound('TERRORIST', 1, 1);
		assertStats(BOB, { kills: 1, damage: 100, enemiesFlashed: 1 });

		// load the backup: round 2 starts again
		await match.startRound(1, 0);
		assertStats(ALICE, {
			kills: 1,
			headshots: 1,
			deaths: 0,
			damage: 100,
			utilityDamage: 30,
			enemiesFlashed: 1,
			state: 'ALIVE',
			health: 100,
		});
		assertStats(BOB, { kills: 0, deaths: 1, damage: 0, enemiesFlashed: 0, state: 'ALIVE' });
		assertStats(CAROL, { assists: 1, deaths: 0 });
		assertStats(BOT, { assists: 0, deaths: 1 });
		assert.equal(getRows('Attack').length, 2);
		(['Kill', 'Suicide', 'Assist', 'Blind'] as const).forEach((table) => {
			assert.equal(getRows(table).length, 1, table);
		});
	});
});
