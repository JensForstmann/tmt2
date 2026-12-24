import { KillEvent, KillFeedPlayer, TMatchMapSate, TTeamString } from '../../common';
import * as Events from './events';
import { getDefined } from './getDefined';
import * as Match from './match';
import * as Player from './player';

// The kill feed is only sent to the frontend. It doesn't change anything (e.g. player stats) and
// nothing is saved, that's done by onPlayerLogLine of playerEvent.ts.

const STATES: TMatchMapSate[] = ['KNIFE', 'IN_PROGRESS', 'PAUSED'];

/** Deaths by "world" are held back for this time (ms), see `onRoundBackupLoaded`. */
const WORLD_DEATH_DELAY = 500;

interface IFeedState {
	/** Player who was killed by the bomb with the last log line of any player. */
	bombVictim?: string;
	worldDeaths: Set<NodeJS.Timeout>;
}
const feedStates = new WeakMap<Match.Match, IFeedState>();

const getFeedState = (match: Match.Match): IFeedState => {
	const state = feedStates.get(match) ?? { worldDeaths: new Set() };
	feedStates.set(match, state);
	return state;
};

const position = /\[-?\d+ -?\d+ -?\d+\]/.source;
const playerPattern = /"(.*?)<\d+><(.*?)><(CT|TERRORIST)>"/.source;

const killPattern = new RegExp(
	`^${position} killed ${playerPattern} ${position} with "(.*?)"(?: \\((.*)\\))?`
);
const bombPattern = new RegExp(`^${position} was killed by the bomb`);
const suicidePattern = new RegExp(`^${position} committed suicide with "(.*?)"`);
const assistPattern = new RegExp(`^(flash-)?assisted killing ${playerPattern}`);

const toFeedPlayer = (name: string, steamId: string, teamString: TTeamString): KillFeedPlayer => ({
	steamId64: Player.toSteamId64(name, steamId),
	name,
	side: Player.getSideFromTeamString(teamString),
});

/** @param steamId as in the log line, e.g. "[U:1:12345678]" or "BOT" */
export const onPlayerLogLine = (
	match: Match.Match,
	name: string,
	steamId: string,
	teamString: TTeamString,
	isOnline: boolean,
	remainingLine: string
) => {
	const matchMap = Match.getCurrentMatchMap(match);
	if (!matchMap || !STATES.includes(matchMap.state)) {
		return;
	}
	const state = getFeedState(match);
	const player = toFeedPlayer(name, steamId, teamString);
	const { bombVictim } = state;
	state.bombVictim = undefined;

	const death = (victim: KillFeedPlayer, weapon: string, details: Partial<KillEvent> = {}) => {
		Events.onKill(match, {
			killer: null,
			victim,
			weapon,
			headShot: false,
			noScope: false,
			penetrated: false,
			throughSmoke: false,
			attackerInAir: false,
			attackerBlind: false,
			...details,
		});
	};

	// [2465 -309 -299] killed "Seal<3><BOT><CT>" [2504 -344 -352] with "awp" (headshot noscope attackerinair)
	const kill = killPattern.exec(remainingLine);
	if (kill) {
		const victim = toFeedPlayer(
			getDefined(kill[1]),
			getDefined(kill[2]),
			getDefined(kill[3]) as TTeamString
		);
		const details = kill[5]?.split(' ') ?? [];
		death(victim, getDefined(kill[4]), {
			killer: player,
			headShot: details.includes('headshot'),
			noScope: details.includes('noscope'),
			penetrated: details.includes('penetrated'),
			throughSmoke: details.includes('throughsmoke'),
			attackerInAir: details.includes('attackerinair'),
			attackerBlind: details.includes('attackerblind'),
		});
		return;
	}

	// always directly after the line of the kill:
	// assisted killing "Skullhead<4><BOT><CT>"
	// flash-assisted killing "Trapper<15><BOT><CT>"
	const assist = assistPattern.exec(remainingLine);
	if (assist) {
		Events.onKillAssist(match, {
			assister: player,
			victim: toFeedPlayer(
				getDefined(assist[2]),
				getDefined(assist[3]),
				getDefined(assist[4]) as TTeamString
			),
			isFlashAssist: assist[1] !== undefined,
		});
		return;
	}

	// [287 -1299 -751] was killed by the bomb.
	if (bombPattern.test(remainingLine)) {
		state.bombVictim = player.steamId64;
		death(player, 'planted_c4');
		return;
	}

	// [2877 -482 -352] committed suicide with "inferno"
	const suicide = suicidePattern.exec(remainingLine);
	if (suicide) {
		const weapon = getDefined(suicide[1]);
		if (weapon !== 'world') {
			death(player, weapon);
			return;
		}
		// also logged directly after "was killed by the bomb" and for players who leave the server
		if (bombVictim === player.steamId64 || !isOnline) {
			return;
		}
		const timer = setTimeout(() => {
			state.worldDeaths.delete(timer);
			death(player, weapon);
		}, WORLD_DEATH_DELAY);
		state.worldDeaths.add(timer);
	}
};

/** Right before, the game server logs a suicide for each living player. These are no real deaths. */
export const onRoundBackupLoaded = (match: Match.Match) => {
	const { worldDeaths } = getFeedState(match);
	worldDeaths.forEach((timer) => clearTimeout(timer));
	worldDeaths.clear();
};
