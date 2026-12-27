import {
	getTotalNumberOfMaps,
	IMatch,
	IMatchMap,
	MatchStates,
	TMatchMapSate,
} from '../../../common';
import type { TMatchTableColumns } from '../components/MatchList';

/** Columns with an order that makes sense. */
export type TSortableColumn = Exclude<TMatchTableColumns, 'MAP_SCORE' | 'DETAILS'>;

export interface IMatchSort {
	column: TSortableColumn;
	descending: boolean;
}

export const getCurrentMap = (match: IMatch) =>
	match.matchMaps[match.currentMap] as IMatchMap | undefined;

/** null: the match is over, so nothing is shown */
export const getOnlinePlayerCount = (match: IMatch) =>
	match.isStopped || match.state === 'FINISHED'
		? null
		: match.players.filter((player) => player.online && !player.isBot).length;

const MAP_STATE_ORDER: Record<TMatchMapSate, number> = {
	PENDING: 0,
	MAP_CHANGE: 1,
	WARMUP: 2,
	KNIFE: 3,
	AFTER_KNIFE: 4,
	IN_PROGRESS: 5,
	PAUSED: 6,
	FINISHED: 7,
};

/** What to compare for each column, null if the cell is empty. */
const SORT_VALUES: Record<TSortableColumn, (match: IMatch) => string | number | null> = {
	TEAM_A: (match) => match.teamA.name,
	TEAM_B: (match) => match.teamB.name,
	ONLINE_PLAYER_COUNT: getOnlinePlayerCount,
	// durations are shown: the later it started, the shorter it is
	AGE: (match) => -match.createdAt,
	NEEDS_ATTENTION: (match) =>
		match.needsAttentionSince === null ? null : -match.needsAttentionSince,
	BEST_OF: (match) => getTotalNumberOfMaps(match.electionSteps),
	MATCH_STATE: (match) => MatchStates.indexOf(match.state),
	CURRENT_MAP: (match) =>
		match.state === 'MATCH_MAP' ? (getCurrentMap(match)?.name ?? null) : null,
	MAP_STATE: (match) => {
		const map = match.state === 'ELECTION' ? undefined : getCurrentMap(match);
		return map ? MAP_STATE_ORDER[map.state] : null;
	},
	GAME_SERVER: (match) => `${match.gameServer.ip}:${match.gameServer.port}`,
};

export const isSortableColumn = (column: string): column is TSortableColumn =>
	Object.hasOwn(SORT_VALUES, column);

/** @param str e.g. `team_a` or `-team_a` (descending) */
export const parseSort = (str: string | undefined): IMatchSort | undefined => {
	const descending = str?.startsWith('-') ?? false;
	const column = (descending ? str?.slice(1) : str)?.toUpperCase() ?? '';
	return isSortableColumn(column) ? { column, descending } : undefined;
};

export const formatSort = (sort: IMatchSort | undefined) =>
	sort ? (sort.descending ? '-' : '') + sort.column.toLowerCase() : '';

/** After a click on the title of a column: ascending, descending, default order. */
export const getNextSort = (
	sort: IMatchSort | undefined,
	column: TSortableColumn
): IMatchSort | undefined => {
	if (sort?.column !== column) {
		return { column, descending: false };
	}
	return sort.descending ? undefined : { column, descending: true };
};

// "Team 2" comes before "Team 10"
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Newest first by default and if the values are equal. Empty cells are always last. */
export const sortMatches = (matches: IMatch[], sort: IMatchSort | undefined) => {
	const getValue = sort ? SORT_VALUES[sort.column] : () => null;
	return matches
		.map((match) => ({ match, value: getValue(match) }))
		.sort((a, b) => {
			const newestFirst = b.match.createdAt - a.match.createdAt;
			if (a.value === null || b.value === null) {
				return Number(a.value === null) - Number(b.value === null) || newestFirst;
			}
			const order =
				typeof a.value === 'number' && typeof b.value === 'number'
					? a.value - b.value
					: collator.compare(String(a.value), String(b.value));
			return (sort?.descending ? -order : order) || newestFirst;
		})
		.map(({ match }) => match);
};
