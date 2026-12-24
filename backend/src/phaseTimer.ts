import {
	configVarToFloat,
	getCurrentTeamSideAndRoundSwitch,
	IMatchMap,
	IPhaseTimer,
	TRoundEndReason,
	TTeamAB,
	TTeamSides,
} from '../../common';
import * as Match from './match';
import { parseMapParts } from './matchMap';

/**
 * Reads a numeric config var from the game server.
 *
 * @returns null if it cannot be read or parsed
 */
const getNumberConfigVar = async (
	match: Match.Match,
	configVar: string
): Promise<number | null> => {
	const value = await Match.getConfigVar(match, configVar);
	return value === null ? null : configVarToFloat(value);
};

const getRoundTimeInSeconds = async (
	match: Match.Match,
	matchMap: IMatchMap
): Promise<number | null> => {
	const isHostageMap = parseMapParts(matchMap.name).external.startsWith('cs_');
	let minutes = await getNumberConfigVar(
		match,
		isHostageMap ? 'mp_roundtime_hostage' : 'mp_roundtime_defuse'
	);
	if (minutes === 0) {
		// 0 = not set, game server uses mp_roundtime instead
		minutes = await getNumberConfigVar(match, 'mp_roundtime');
	}
	if (minutes === null) {
		return null;
	}
	// The game uses full seconds (1.92 minutes are 115 seconds).
	return Math.floor(minutes * 60);
};

/**
 * The team intro is shown before the freeze time in the first round of every half (including
 * overtime). There is no team intro at the start of the match if a knife round was played before.
 */
const hasTeamIntro = (matchMap: IMatchMap, roundsPlayed: number): boolean => {
	const { maxRounds, overTimeEnabled, overTimeMaxRounds } = matchMap;
	if (roundsPlayed === 0) {
		return matchMap.knifeWinner === null;
	}
	if (roundsPlayed < maxRounds) {
		return roundsPlayed === maxRounds / 2;
	}
	return (
		overTimeEnabled &&
		overTimeMaxRounds > 0 &&
		(roundsPlayed - maxRounds) % (overTimeMaxRounds / 2) === 0
	);
};

const isFreezeTime = (matchMap: IMatchMap): boolean => {
	return (
		matchMap.phaseTimer?.phase === 'FREEZE_TIME' ||
		matchMap.phaseTimer?.phase === 'TACTICAL_TIMEOUT'
	);
};

const setPhase = (
	matchMap: IMatchMap,
	phase: IPhaseTimer['phase'],
	startedAt: number,
	durationInSeconds: number | null,
	timeoutTeam: TTeamAB | null = null
) => {
	matchMap.phaseTimer = {
		phase: phase,
		endsAt: durationInSeconds === null ? null : startedAt + durationInSeconds * 1000,
		timeoutTeam: timeoutTeam,
		roundEnd: null,
	};
};

const startTacticalTimeout = async (
	match: Match.Match,
	matchMap: IMatchMap,
	team: TTeamAB,
	receivedAt: number
) => {
	const duration = await getNumberConfigVar(match, 'mp_team_timeout_time');
	setPhase(matchMap, 'TACTICAL_TIMEOUT', receivedAt, duration, team);
};

/**
 * @param receivedAt point of time when the corresponding log line was received (unix time in ms)
 */
export const onFreezeTimeStart = async (
	match: Match.Match,
	matchMap: IMatchMap,
	roundsPlayed: number,
	receivedAt: number
) => {
	const timeoutTeam = match.pendingTimeout;
	if (timeoutTeam) {
		match.pendingTimeout = null;
		await startTacticalTimeout(match, matchMap, timeoutTeam, receivedAt);
		return;
	}

	const freezeTime = await getNumberConfigVar(match, 'mp_freezetime');
	const introTime = hasTeamIntro(matchMap, roundsPlayed)
		? await getNumberConfigVar(match, 'mp_team_intro_time')
		: 0;
	const duration = freezeTime === null || introTime === null ? null : freezeTime + introTime;
	setPhase(matchMap, 'FREEZE_TIME', receivedAt, duration);
};

/**
 * A timeout starts immediately if it's currently freeze time, otherwise at the next freeze time.
 * The game server only logs granted timeouts, e.g. none while another timeout is in progress.
 */
export const onTacticalTimeout = async (
	match: Match.Match,
	matchMap: IMatchMap,
	side: TTeamSides,
	receivedAt: number
) => {
	const { currentCtTeamAB, currentTTeamAB } = getCurrentTeamSideAndRoundSwitch(matchMap);
	const team = side === 'CT' ? currentCtTeamAB : currentTTeamAB;
	if (isFreezeTime(matchMap)) {
		await startTacticalTimeout(match, matchMap, team, receivedAt);
	} else {
		match.pendingTimeout = team;
	}
};

/**
 * End of a pause or a tactical timeout. The complete freeze time runs afterwards.
 */
export const onPauseEnd = async (match: Match.Match, matchMap: IMatchMap, receivedAt: number) => {
	match.pendingTimeout = null;
	if (isFreezeTime(matchMap)) {
		const duration = await getNumberConfigVar(match, 'mp_freezetime');
		setPhase(matchMap, 'FREEZE_TIME', receivedAt, duration);
	}
};

export const onRoundStart = async (match: Match.Match, matchMap: IMatchMap, receivedAt: number) => {
	setPhase(matchMap, 'ROUND', receivedAt, await getRoundTimeInSeconds(match, matchMap));
};

export const onBombPlanted = async (
	match: Match.Match,
	matchMap: IMatchMap,
	receivedAt: number
) => {
	if (matchMap.phaseTimer?.roundEnd) {
		// The bomb can still be planted after the round is over.
		return;
	}
	setPhase(matchMap, 'BOMB', receivedAt, await getNumberConfigVar(match, 'mp_c4timer'));
};

const ROUND_END_REASONS: Partial<Record<string, TRoundEndReason>> = {
	SFUI_Notice_CTs_Win: 'ELIMINATION',
	SFUI_Notice_Terrorists_Win: 'ELIMINATION',
	SFUI_Notice_Target_Saved: 'TIME_RAN_OUT',
	SFUI_Notice_Bomb_Defused: 'BOMB_DEFUSED',
	SFUI_Notice_Target_Bombed: 'BOMB_EXPLODED',
};

/**
 * Keep the current phase until the next freeze time, but stop the timer.
 *
 * It's called twice if a team scored: at first with the winner, then at the general end of the round.
 *
 * @param notice what the game server logs as the reason, e.g. SFUI_Notice_CTs_Win
 */
export const onRoundEnd = (
	matchMap: IMatchMap,
	receivedAt: number,
	winner: TTeamSides | null = null,
	notice = ''
) => {
	const timer = matchMap.phaseTimer;
	if (!timer || timer.roundEnd) {
		return;
	}
	const reason = ROUND_END_REASONS[notice] ?? null;
	let timeLeft = timer.endsAt === null ? null : Math.max(0, timer.endsAt - receivedAt);
	if (reason === 'TIME_RAN_OUT' || reason === 'BOMB_EXPLODED') {
		timeLeft = 0; // the log lines may arrive with a small delay
	}
	matchMap.phaseTimer = { ...timer, endsAt: receivedAt, roundEnd: { winner, reason, timeLeft } };
};
