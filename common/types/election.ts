import { TMapMode, TSideMode } from './electionStep';
import { TTeamAB } from './team';

export type TElectionState = 'NOT_STARTED' | 'IN_PROGRESS' | 'FINISHED';

export type TStep = 'MAP' | 'SIDE';

export interface IElection {
	state: TElectionState;
	teamX: TTeamAB | null;
	teamY: TTeamAB | null;
	/** Will be the same as the mapPool from the match, but will shrink when maps get picked, banned or randomly chosen. */
	remainingMaps: string[];
	/** Index of the current electionSteps of the match. */
	currentStep: number;
	/** Toggles between MAP and SIDE */
	currentSubStep: TStep;
	/** Current set map of the current selection step. */
	currentStepMap: string | null;
	/** Holds the wanted maps of each team. */
	currentAgree: {
		teamA: string | null;
		teamB: string | null;
	};
	/** The election process can be restarted if both teams vote for it.  */
	currentRestart: {
		teamA: boolean;
		teamB: boolean;
	};
	/** What happened in the election so far: one entry per map step, in order. */
	history: IElectionHistoryEntry[];
}

/**
 * One map step of the election and, if the step results in a map, its side step.
 *
 * The result of a knife round is not part of it: see `knifeWinner` and `startAsCtTeam` of the
 * match map (`matchMapIndex`).
 */
export interface IElectionHistoryEntry {
	/** Index into the electionSteps of the match. */
	step: number;
	mapMode: TMapMode;
	/** Map that was picked, banned, agreed on, fixed or chosen at random. */
	map: string;
	/** Team which picked or banned the map. `null` for FIXED, AGREE, RANDOM_PICK and RANDOM_BAN. */
	mapTeam: TTeamAB | null;
	/** `null` for ban steps, and while the side is not decided yet. */
	sideMode: TSideMode | null;
	/** Team which chose the side. Only set if sideMode is PICK. */
	sideTeam: TTeamAB | null;
	/** Starting CT team as decided in the election. `null` for KNIFE, for ban steps and while the side is not decided yet. */
	startAsCtTeam: TTeamAB | null;
	/** Index into the matchMaps of the match. `null` for ban steps and while the side is not decided yet. */
	matchMapIndex: number | null;
}
