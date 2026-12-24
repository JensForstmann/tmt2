import { PlayerStats } from './playerStats';
import { TTeamAB, TTeamSides } from './team';

/**
 * Map name, e.g. `de_anubis`, a workshop id, e.g. `3070923343`,
 * optionally followed by a friendly name for the players after a "/", e.g. `3070923343/fy_pool_day`.
 * The map name may only contain letters, digits, `_`, `.` and `-`. The friendly name must not contain `/`, `"`, `;` or whitespace
 * (ingame commands like `.ban` only use the first word).
 * @pattern ^[A-Za-z0-9_.-]+(/[^/";\s]+)?$ invalid map name (allowed: letters, digits, "_", "." and "-", optionally followed by "/" and a friendly name without spaces, "/", ";" and quotes)
 */
export type TMapName = string;

/**
 * Possible match map states.
 */
export type TMatchMapSate =
	/** map will be played in the future, server has not changed to this map, yet */
	| 'PENDING'
	/** server will change to this map, soon */
	| 'MAP_CHANGE'
	| 'WARMUP'
	| 'KNIFE'
	/** knife round is over, waiting for winner to select side (or to restart the knife round) */
	| 'AFTER_KNIFE'
	| 'IN_PROGRESS'
	| 'PAUSED'
	| 'FINISHED';

/**
 * Possible phases of a round.
 */
export type TPhase =
	/** players can buy, but not move (also if the match is paused) */
	| 'FREEZE_TIME'
	/** a team took a tactical timeout, freeze time will start afterwards */
	| 'TACTICAL_TIMEOUT'
	| 'ROUND'
	/** bomb is planted */
	| 'BOMB';

export type TRoundEndReason =
	/** all players of a team are dead */
	| 'ELIMINATION'
	/** the bomb was not planted in time */
	| 'TIME_RAN_OUT'
	| 'BOMB_DEFUSED'
	| 'BOMB_EXPLODED';

export interface IPhaseTimerRoundEnd {
	/** Side which won the round. `null` if no team scored (draw). */
	winner: TTeamSides | null;
	/** `null` if it is unknown or a draw. */
	reason: TRoundEndReason | null;
	/** Time (in milliseconds) which was left when the round ended. `null` if it is unknown. */
	timeLeft: number | null;
}

export interface IPhaseTimer {
	phase: TPhase;
	/**
	 * Timestamp when the phase will end. `null` if it is unknown.
	 *
	 * (unix time in milliseconds)
	 */
	endsAt: number | null;
	/** Team which took the tactical timeout. Only set if the phase is `TACTICAL_TIMEOUT`. */
	timeoutTeam: TTeamAB | null;
	/** Only set after the end of a round, until the next freeze time starts. The phase stays the same. */
	roundEnd: IPhaseTimerRoundEnd | null;
}

export interface IMatchMap {
	/** Map name, e.g. de_anubis. */
	name: string;
	knifeForSide: boolean;
	/** may change after knife round */
	startAsCtTeam: TTeamAB;
	state: TMatchMapSate;
	/** Winner of the knife round which is able to or already has picked a starting side. */
	knifeWinner: TTeamAB | null;
	readyTeams: {
		teamA: boolean;
		teamB: boolean;
	};
	knifeRestart: {
		teamA: boolean;
		teamB: boolean;
	};
	/** Current score of both teams. */
	score: {
		teamA: number;
		teamB: number;
	};
	/** If overtime is enabled (mp_overtime_enable). */
	overTimeEnabled: boolean;
	/** Max rounds in overtime (mp_overtime_maxrounds). */
	overTimeMaxRounds: number;
	/** Max rounds (mp_maxrounds). */
	maxRounds: number;
	/** Current player stats. */
	playerStats: PlayerStats[];
	/**
	 * Current round number. Will update on start of the freeze time.
	 *
	 * 0-based (first round = 0)
	 */
	currentRoundNumber: number | null;
	/**
	 * Timestamp when the current round was started (end of freeze time when players can move).
	 *
	 * (unix time in milliseconds)
	 */
	lastRoundStart: number | null;
	/**
	 * Current phase of the round. `null` if it is unknown, e.g. after a restart of TMT.
	 *
	 * The match is paused if the phase is `FREEZE_TIME` and the state of the match map is `PAUSED`.
	 * `endsAt` has no meaning in this case.
	 */
	phaseTimer: IPhaseTimer | null;
}

/**
 * Structure to update a match map.
 */
export interface IMatchMapUpdateDto extends Partial<IMatchMap> {
	/** A new name of the current map loads it. */
	name?: TMapName;
	/** reads and refreshes mp_overtime_enable, mp_overtime_maxrounds and mp_maxrounds from rcon */
	_refreshOvertimeAndMaxRoundsSettings?: boolean | null;
	/** switch team internals, i.e. swap team names (and internal score and knife winner) */
	_switchTeamInternals?: boolean | null;
	/**
	 * Restart this map: load it again from the warmup on and reset its score. Only possible for the
	 * current map and not during the election. The player stats of the map are kept until the first
	 * round starts.
	 */
	_restart?: boolean | null;
}
