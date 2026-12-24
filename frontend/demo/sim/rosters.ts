/** Invented teams and players. */
import { ITeamCreateDto } from '../../../common';
import { between, pickOrUndefined } from './random';
import { SimPlayer } from './types';

/** Added to an account id to get the SteamID64. */
const STEAM_ID_64_BASE = 76561197960265728n;
/** Far above the ids of real accounts, so no real player is shown. */
const FIRST_ACCOUNT_ID = 4_200_000_000;

const TEAM_PLAYERS: Record<string, string[]> = {
	'Null Pointers': ['segfault', 'NaN', 'offbyone', 'heisenbug', 'mallocolm'],
	'Smoke Criminals': ['Annie', 'popflash', 'lineupLarry', 'mollyrinn', 'wallbang'],
	'Eco Warriors': ['forcebuy', 'savvy', 'P250Pete', 'brokeAgain', 'greenarmor'],
	'Team Lurkers': ['shhh', 'flankenstein', 'backstabber', 'crouchwalk', 'mrQuiet'],
	'Bomb Squad': ['tickTick', 'ninjadef', 'kitless', 'wirecutter', 'bPlant'],
	'Dust Bunnies': ['longdoors', 'catwalker', 'xbox', 'goosey', 'midmid'],
	'Lag Legends': ['ping999', 'packetloss', 'rubberband', 'warpspeed', 'choke'],
	'Clutch Kickers': ['onevfive', 'coldhands', 'lastalive', 'timeisup', 'ez4me'],
};

const NAMES = [
	'BananaKing',
	'sm0kie',
	'KeksDose',
	'vertigo_vic',
	'tinyRick',
	'Brezel',
	'nachoLibre',
	'hopz',
	'Mjolnir',
	'pixelpeek',
	'ravioli',
	'couchpotato',
	'zZz',
	'DonJuanTap',
	'spraytransfer',
	'ottersan',
	'lowkey',
	'Wurstwasser',
	'quietstorm',
	'jiggle',
	'mango',
	'aimlessly',
	'Fjord',
	'toaster',
	'counterfeit',
	'yoyoPeek',
	'waffles',
	'nightowl',
	'BotLarry',
	'gg_no_re',
];

const ALL_NAMES = [...Object.values(TEAM_PLAYERS).flat(), ...NAMES];
const getAccountId = (name: string) => FIRST_ACCOUNT_ID + ALL_NAMES.indexOf(name);
const toSteamId64 = (accountId: number) => (STEAM_ID_64_BASE + BigInt(accountId)).toString();

export const TEAM_NAMES = Object.keys(TEAM_PLAYERS);

/** The players are assigned to the team, so they don't have to type `.team`. */
export const createTeamDto = (name: string): ITeamCreateDto => ({
	name,
	advantage: 0,
	playerSteamIds64: (TEAM_PLAYERS[name] ?? []).map((player) => toSteamId64(getAccountId(player))),
});

const create = (name: string, accountId: number, team: SimPlayer['team']): SimPlayer => ({
	id: 0, // set when joining
	name,
	steamId: `[U:1:${accountId}]`,
	team,
	side: 'CT',
	skill: between(0.25, 1),
	alive: true,
	health: 100,
	armor: 0,
	helmet: false,
	defuser: false,
	money: 0,
	primary: null,
	secondary: null,
	grenades: [],
	damageBy: {},
	kills: 0,
	deaths: 0,
	roundKills: 0,
});

/**
 * @param steamIds64 players which are assigned to the team
 * @param isTaken checks if a player already plays somewhere
 */
export const createPlayers = (
	team: SimPlayer['team'],
	steamIds64: string[],
	count: number,
	isTaken: (steamId: string) => boolean
): SimPlayer[] => {
	const players: SimPlayer[] = [];
	const isFree = (accountId: number) =>
		!isTaken(`[U:1:${accountId}]`) && !players.some((p) => p.steamId === `[U:1:${accountId}]`);
	const freeNames = () => NAMES.filter((name) => isFree(getAccountId(name)));

	for (const steamId64 of steamIds64) {
		if (players.length < count && /^7656\d{13}$/.test(steamId64)) {
			const accountId = Number(BigInt(steamId64) - STEAM_ID_64_BASE);
			if (accountId > 0 && isFree(accountId)) {
				const name =
					ALL_NAMES[accountId - FIRST_ACCOUNT_ID] ?? pickOrUndefined(freeNames());
				players.push(create(name ?? `Player ${accountId % 1000}`, accountId, team));
			}
		}
	}
	while (players.length < count) {
		const name = pickOrUndefined(freeNames());
		const accountId = name
			? getAccountId(name)
			: FIRST_ACCOUNT_ID + 1000 + Math.floor(Math.random() * 1_000_000);
		players.push(create(name ?? `Player ${accountId % 1000}`, accountId, team));
	}
	return players;
};
