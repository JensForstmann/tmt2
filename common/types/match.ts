import { IElection } from './election';
import { IElectionStep, IElectionStepAdd, IElectionStepSkip } from './electionStep';
import { IGameServer } from './gameServer';
import { IMatchMap, TMapName } from './matchMap';
import { IPlayer } from './player';
import { ITeam, ITeamCreateDto } from './team';

export const MatchEndActions = ['KICK_ALL', 'QUIT_SERVER', 'NONE'] as const;
export type TMatchEndAction = (typeof MatchEndActions)[number];

export const MatchStates = ['ELECTION', 'MATCH_MAP', 'FINISHED'] as const;
/**
 * Possible match states.
 */
export type TMatchState = (typeof MatchStates)[number];

/**
 * Possible match modes.
 */
export type TMatchMode = 'SINGLE' | 'LOOP';

export interface IMatch {
	/** tmt2 identifier for this match */
	id: string;
	state: TMatchState;
	/** e.g. remote identifier, will be present in every response/webhook */
	passthrough: string | null;
	/**
	 * The maps the players can pick or ban.
	 * Will also be used if a map is chosen randomly.
	 * If the map is fixed it will not be removed from the map pool.
	 * Workshop maps are possible (contain numbers only).
	 * Friendly names for players when picking/banning maps can be added after a "/" delimiter and is advised for workshop maps.
	 *
	 * Example:
	 * ```
	 * [
	 *    "de_ancient",
	 *    "de_anubis/anubis",
	 *    "de_inferno",
	 *    "de_mirage",
	 *    "de_nuke",
	 *    "de_overpass",
	 *    "de_vertigo",
	 *    "3070923343/fy_pool_day"
	 * ]
	 * ```
	 */
	mapPool: string[];
	/**
	 * Team A for this match.
	 * Team A will always be Team A in responses and webhooks.
	 * No matter on which side (CT/T) it is currently.
	 */
	teamA: ITeam;
	/**
	 * Team B for this match.
	 * Team B will always be Team B in responses and webhooks.
	 * No matter on which side (CT/T) it is currently.
	 */
	teamB: ITeam;
	/**
	 * List of election steps to determine the played map(s).
	 */
	electionSteps: IElectionStep[];
	/** Data for the election process. */
	election: IElection;
	gameServer: IGameServer;
	/** Log secret that is given as part of the url to the CS2 server as a log receiver (logaddress_add_http). */
	logSecret: string;
	/**
	 * Indicates if incoming logs from the CS2 server are parsed (otherwise they will be dropped without any action).
	 * Will be set to true if match is loaded from storage (after a short delay).
	 */
	parseIncomingLogs: boolean;
	/** The maps which will be played. If match state is still ELECTION than this is not final. */
	matchMaps: IMatchMap[];
	/** Index of the matchMaps array indicating the current map. */
	currentMap: number;
	/** Send various events to this url (HTTP POST) */
	webhookUrl: string | null;
	/** Additional headers that will be added to each webhook request */
	webhookHeaders: Record<string, string>;
	rconCommands: {
		/** executed exactly once on match init */
		init: string[];
		/** executed before every knife round */
		knife: string[];
		/** executed before every match map start */
		match: string[];
		/** executed after last match map */
		end: string[];
	};
	/** defaults to true, means that possibly not all maps will be played if the winner is determined before */
	canClinch: boolean;
	/** defaults to NONE */
	matchEndAction: TMatchEndAction;
	players: IPlayer[];
	/** Access token to be used in the API. */
	tmtSecret: string;
	/** If match is finished or if the match was stopped/deleted this is true. */
	isStopped: boolean;
	/** Server password, periodically fetched from game server */
	serverPassword: string;
	/** CSTV port (tv_port), periodically fetched from game server. tvPort, tvPassword and tvDelay are either all set or all null (CSTV disabled). If not all values can be read, the previous values are kept. */
	tvPort: number | null;
	/** CSTV password (tv_password), see tvPort */
	tvPassword: string | null;
	/** CSTV delay in seconds (tv_delay), see tvPort */
	tvDelay: number | null;
	/** Second CSTV port (tv_port1), periodically fetched from game server. tvPort1, tvPassword1 and tvDelay1 are either all set or all null (second CSTV disabled). If not all values can be read, the previous values are kept. */
	tvPort1: number | null;
	/** Second CSTV password (tv_password1), see tvPort1 */
	tvPassword1: string | null;
	/** Second CSTV delay in seconds (tv_delay1), see tvPort1 */
	tvDelay1: number | null;
	/** if set will be used to register the target logaddress for the game server */
	tmtLogAddress: string | null;
	/** Creation date (unix time in milliseconds since midnight, January 1, 1970 UTC) */
	createdAt: number;
	/** Last time the match was saved to the database (unix time in milliseconds since midnight, January 1, 1970 UTC), `null` if it was never saved */
	lastSavedAt: number | null;
	/** Match mode (single: stops when match is finished, loop: starts again after match is finished) */
	mode: TMatchMode;
	/** Since when (unix time in milliseconds) does the match needs attention (set via ingame `.admin` command). */
	needsAttentionSince: number | null;
	/** Match is currently supervised. */
	isLive: boolean;
}

export interface IMatchCreateDto {
	/** e.g. remote identifier, will be present in every response/webhook */
	passthrough?: string | null;
	/**
	 * The maps the players can pick or ban.
	 * Will also be used if a map is chosen randomly.
	 * If the map is fixed it will not be removed from the map pool.
	 * Workshop maps are possible (contain numbers only).
	 * Friendly names for players when picking/banning maps can be added after a "/" delimiter and is advised for workshop maps.
	 *
	 * Example:
	 * ```
	 * [
	 *    "de_ancient",
	 *    "de_anubis/anubis",
	 *    "de_inferno",
	 *    "de_mirage",
	 *    "de_nuke",
	 *    "de_overpass",
	 *    "de_vertigo",
	 *    "3070923343/fy_pool_day"
	 * ]
	 * ```
	 */
	mapPool: TMapName[];
	teamA: ITeamCreateDto;
	teamB: ITeamCreateDto;
	electionSteps: (IElectionStepAdd | IElectionStepSkip)[];
	gameServer: {
		ip: string;
		port: number;
		rconPassword: string;
	} | null;
	/** Send various events to this url (HTTP POST) */
	webhookUrl?: string | null;
	/** Additional headers that will be added to each webhook request */
	webhookHeaders?: Record<string, string> | null;
	rconCommands?: {
		/** executed exactly once on match init */
		init?: string[] | null;
		/** executed before every knife round */
		knife?: string[] | null;
		/** executed before every match map start */
		match?: string[] | null;
		/** executed after last match map */
		end?: string[] | null;
	};
	/** defaults to true, means that possibly not all maps will be played if the winner is determined before */
	canClinch?: boolean | null;
	/** defaults to NONE */
	matchEndAction?: TMatchEndAction | null;
	/** if set will be used to register the target logaddress for the game server */
	tmtLogAddress?: string | null;
	/** Match mode (single: stops when match is finished, loop: starts again after match is finished) */
	mode?: TMatchMode | null;
}

/**
 * Secret in the url the game server sends its log to.
 * May only contain letters, digits, `_` and `-`.
 * @pattern ^[A-Za-z0-9_-]+$
 */
export type TLogSecret = string;

export interface IMatchUpdateDto extends Partial<IMatchCreateDto> {
	// Declared again, otherwise tsoa would not validate the map names: it resolves `Partial` with the
	// type checker, which knows `TMapName` only as `string` (an alias of a primitive type is not kept).
	/**
	 * The maps the players can pick or ban.
	 * Will also be used if a map is chosen randomly.
	 */
	mapPool?: TMapName[];
	/**
	 * Overwrite the match state.
	 * Only sets the state. Does not execute any code/logic.
	 */
	state?: TMatchState | null;
	/** updates the server's log address automatically */
	logSecret?: TLogSecret | null;
	/**
	 * Change to this match map (0-based index).
	 * Not possible during the election.
	 */
	currentMap?: number | null;

	/**
	 * Restart the complete match.
	 * Will restart the election process as well.
	 * Must be executed when the election steps were changed after the match was created.
	 */
	_restartElection?: boolean | null;
	_execRconCommandsInit?: boolean | null;
	_execRconCommandsKnife?: boolean | null;
	_execRconCommandsMatch?: boolean | null;
	_execRconCommandsEnd?: boolean | null;

	/**
	 * Set to `null` to reset attention timestamp.
	 */
	needsAttentionSince?: number | null;
}
