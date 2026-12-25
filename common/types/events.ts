import { TMapMode, TSideMode } from './electionStep';
import { IMatch } from './match';
import { IPlayer } from './player';
import { ITeam, TTeamSides, TTeamString } from './team';

/** see `LiveEvent` for events which are only sent live */
export type EventType =
	| 'CHAT'
	| 'ELECTION_MAP_STEP'
	| 'ELECTION_SIDE_STEP'
	| 'MAP_ELECTION_END'
	// KNIFE_START = 'KNIFE_START',
	// KNIFE_RESTART = 'KNIFE_RESTART',
	| 'KNIFE_END'
	| 'KNIFE_SIDE_CHOSEN'
	| 'ROUND_END'
	| 'MAP_START'
	| 'MAP_END'
	| 'MATCH_END'
	| 'LOG'
	| 'MATCH_CREATE'
	| 'MATCH_STOP'
	| 'NEEDS_ATTENTION';

export interface BaseEvent {
	/** ISO */
	timestamp: string;
	matchId: string;
	matchPassthrough: string | null;
	type: EventType;
}

export interface ChatEvent extends BaseEvent {
	type: 'CHAT';
	/** `null` when not a player (e.g. CONSOLE via rcon) */
	player: IPlayer | null;
	/** `null` when not a player (e.g. CONSOLE via rcon) */
	playerTeam: ITeam | null;
	message: string;
	isTeamChat: boolean;
	teamString: TTeamString | null;
}

export interface ElectionEndEvent extends BaseEvent {
	type: 'MAP_ELECTION_END';
	mapNames: string[];
}

export interface RoundEndEvent extends BaseEvent {
	type: 'ROUND_END';
	mapIndex: number;
	mapName: string;
	/** number of maps that could be played */
	matchMapCount: number;
	winnerTeam: ITeam;
	scoreTeamA: number;
	scoreTeamB: number;
}

export interface MapEndEvent extends BaseEvent {
	type: 'MAP_END';
	mapIndex: number;
	mapName: string;
	/** number of maps that could be played */
	matchMapCount: number;
	scoreTeamA: number;
	scoreTeamB: number;
	/** winner of the map or null if it's a draw */
	winnerTeam: ITeam | null;
}

export interface MatchEndEvent extends BaseEvent {
	type: 'MATCH_END';
	/** number of maps team a has won including its advantage (if given) */
	wonMapsTeamA: number;
	/** number of maps team b has won including its advantage (if given) */
	wonMapsTeamB: number;
	/** winner of the match or null if it's a draw */
	winnerTeam: ITeam | null;
	/** all map results (but only for finished maps) */
	mapResults: {
		mapName: string;
		scoreTeamA: number;
		scoreTeamB: number;
		/** winner of the match or null if it's a draw */
		winnerTeam: ITeam | null;
	}[];
	/** number of maps that could have been played */
	matchMapCount: number;
}

export interface KnifeRoundEndEvent extends BaseEvent {
	type: 'KNIFE_END';
	mapIndex: number;
	mapName: string;
	/** number of maps that could be played */
	matchMapCount: number;
	winnerTeam: ITeam;
}

/** The winner of the knife round has chosen a starting side, the map starts right afterwards. */
export interface KnifeSideChosenEvent extends BaseEvent {
	type: 'KNIFE_SIDE_CHOSEN';
	mapIndex: number;
	mapName: string;
	/** number of maps that could be played */
	matchMapCount: number;
	winnerTeam: ITeam;
	/** starting side the winner has chosen */
	winnerSide: TTeamSides;
	/** team which starts as CT */
	ctTeam: ITeam;
	/** team which starts as T */
	tTeam: ITeam;
}

export interface MapStartEvent extends BaseEvent {
	type: 'MAP_START';
	mapIndex: number;
	mapName: string;
	/** number of maps that could be played */
	matchMapCount: number;
}

export interface LogEvent extends BaseEvent {
	type: 'LOG';
	message: string;
}

export interface ElectionMapStep extends BaseEvent {
	type: 'ELECTION_MAP_STEP';
	mode: TMapMode;
	mapName: string;
	/** Team which picked or banned the map. `null` for FIXED, AGREE, RANDOM_PICK and RANDOM_BAN. */
	pickerTeam: ITeam | null;
}

export interface ElectionSideStep extends BaseEvent {
	type: 'ELECTION_SIDE_STEP';
	mode: TSideMode;
	pickerTeam: ITeam | null;
	pickerSide: TTeamSides | null;
	ctTeam: ITeam | null;
	tTeam: ITeam | null;
}

export interface MatchCreateEvent extends BaseEvent {
	type: 'MATCH_CREATE';
	match: IMatch;
}

export interface MatchStopEvent extends BaseEvent {
	type: 'MATCH_STOP';
}

/** `needsAttentionSince` of the match was set. Not sent again until it was reset. */
export interface NeedsAttentionEvent extends BaseEvent {
	type: 'NEEDS_ATTENTION';
	/** player who called an admin, `null` if it was set via the API */
	player: IPlayer | null;
	/** `null` if it was set via the API or if the player is not assigned to a team */
	playerTeam: ITeam | null;
}

/** Saved in the database, available via HTTP and (some of them) sent as webhook. */
export type Event =
	| ChatEvent
	| ElectionEndEvent
	| RoundEndEvent
	| MapEndEvent
	| MatchEndEvent
	| KnifeRoundEndEvent
	| KnifeSideChosenEvent
	| MapStartEvent
	| LogEvent
	| ElectionMapStep
	| ElectionSideStep
	| MatchCreateEvent
	| MatchStopEvent
	| NeedsAttentionEvent;
