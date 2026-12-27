import { A } from '@solidjs/router';
import { Component, For, Show } from 'solid-js';
import {
	getCurrentTeamSideAndRoundSwitch,
	getTotalNumberOfMaps,
	IMatch,
	IMatchMap,
	TTeamAB,
	TTeamSides,
} from '../../../common';
import {
	SvgDelete,
	SvgKeyboardArrowDown,
	SvgKeyboardArrowUp,
	SvgNavigateNext,
} from '../assets/Icons';
import { needsAttention } from '../utils/attentionAlert';
import { createServerClock, formatDuration } from '../utils/duration';
import { t } from '../utils/locale';
import { hasMapScore } from '../utils/mapScore';
import {
	getCurrentMap,
	getNextSort,
	getOnlinePlayerCount,
	IMatchSort,
	isSortableColumn,
	sortMatches,
	TSortableColumn,
} from '../utils/matchSort';
import { mapStateLabel, matchStateLabel } from '../utils/stateLabels';

export const MatchTableColumns = [
	'TEAM_A',
	'TEAM_B',
	'ONLINE_PLAYER_COUNT',
	'AGE',
	'NEEDS_ATTENTION',
	'BEST_OF',
	'MATCH_STATE',
	'CURRENT_MAP',
	'MAP_STATE',
	'MAP_SCORE',
	'GAME_SERVER',
	'DETAILS',
] as const;

// English texts, translated when shown: a module-level t() would keep the language from startup
const MATCH_TABLE_COLUMN_LABELS: Record<TMatchTableColumns, string> = {
	TEAM_A: 'Team A',
	TEAM_B: 'Team B',
	ONLINE_PLAYER_COUNT: 'Online Players',
	AGE: 'Age',
	NEEDS_ATTENTION: 'Needs Attention',
	BEST_OF: 'Best of',
	MATCH_STATE: 'Match State',
	CURRENT_MAP: 'Current Map',
	MAP_STATE: 'Map State',
	MAP_SCORE: 'Map Score',
	GAME_SERVER: 'Game Server',
	DETAILS: 'Details',
};

export const matchTableColumnLabel = (column: TMatchTableColumns) =>
	t(MATCH_TABLE_COLUMN_LABELS[column]);

export type TMatchTableColumns = (typeof MatchTableColumns)[number];

export type TColumnsToShow = Partial<Record<TMatchTableColumns, boolean>>;

/** Time since the given timestamp of the server, the exact date and time as tooltip. */
const Since: Component<{ timestamp: number | null; now: number }> = (props) => (
	<Show when={props.timestamp}>
		{(timestamp) => (
			<span
				class="whitespace-nowrap tabular-nums"
				title={new Date(timestamp()).toLocaleString()}
			>
				{formatDuration(props.now - timestamp())}
			</span>
		)}
	</Show>
);

/** Live dot, match state and a badge if an admin was called. */
const MatchStatus: Component<{ match: IMatch }> = (props) => (
	<div class="flex flex-wrap items-center gap-1">
		<span
			class="badge badge-ghost gap-1.5 whitespace-nowrap"
			title={props.match.isLive ? t('Live') : t('Not Live')}
		>
			<span class={'status ' + (props.match.isLive ? 'status-success' : '')} />
			{matchStateLabel(props.match.state)}
		</span>
		<Show when={needsAttention(props.match)}>
			<span class="badge badge-error whitespace-nowrap">{t('Needs Attention')}</span>
		</Show>
	</div>
);

/** Color of the dot: green while played, orange while paused, blue while getting ready, otherwise grey. */
const mapStatusClass = (match: IMatch, map: IMatchMap) => {
	if (!match.isLive) {
		// the state is not updated while the match is not supervised
		return '';
	}
	switch (map.state) {
		case 'IN_PROGRESS':
			return 'status-success';
		case 'PAUSED':
			return 'status-warning';
		case 'MAP_CHANGE':
		case 'WARMUP':
		case 'KNIFE':
		case 'AFTER_KNIFE':
			return 'status-info';
		case 'PENDING':
		case 'FINISHED':
			return '';
	}
};

/** State of the current map, in the same style as the match status. */
const MapStatus: Component<{ match: IMatch; map: IMatchMap }> = (props) => (
	<span class="badge badge-ghost gap-1.5 whitespace-nowrap">
		<span class={'status ' + mapStatusClass(props.match, props.map)} />
		{mapStateLabel(props.map.state)}
	</span>
);

/** Score of the current map, while it is played each team's score has the color of its side. */
const MapScore: Component<{ match: IMatch }> = (props) => {
	const side = (team: TTeamAB): TTeamSides | null => {
		const map = getCurrentMap(props.match);
		if (
			!map ||
			props.match.state !== 'MATCH_MAP' ||
			(map.state !== 'IN_PROGRESS' && map.state !== 'PAUSED')
		) {
			return null;
		}
		return getCurrentTeamSideAndRoundSwitch(map).currentCtTeamAB === team ? 'CT' : 'T';
	};
	const Score: Component<{ team: TTeamAB; score: number }> = (p) => (
		<span
			class="rounded-sm px-1.5"
			classList={{
				'bg-ct text-black': side(p.team) === 'CT',
				'bg-t text-black': side(p.team) === 'T',
			}}
		>
			{p.score}
		</span>
	);
	return (
		<span class="inline-flex items-center gap-0.5 font-semibold whitespace-nowrap tabular-nums">
			<Score team="TEAM_A" score={getCurrentMap(props.match)?.score.teamA ?? 0} />:
			<Score team="TEAM_B" score={getCurrentMap(props.match)?.score.teamB ?? 0} />
		</span>
	);
};

/** Title of a column, a click changes the order of the matches. */
const SortableHeader: Component<{
	column: TSortableColumn;
	sort: IMatchSort | undefined;
	onSort: (sort: IMatchSort | undefined) => void;
}> = (props) => {
	const direction = () =>
		props.sort?.column !== props.column
			? undefined
			: props.sort.descending
				? 'descending'
				: 'ascending';
	return (
		<th aria-sort={direction()}>
			<button
				class="hover:text-base-content relative cursor-pointer"
				classList={{ 'text-base-content': direction() !== undefined }}
				onClick={() => props.onSort(getNextSort(props.sort, props.column))}
			>
				{matchTableColumnLabel(props.column)}
				{/* between the columns, so that they keep their width */}
				<span class="absolute top-1/2 left-full -translate-y-1/2">
					<Show when={direction() === 'ascending'}>
						<SvgKeyboardArrowUp class="h-5 w-5" />
					</Show>
					<Show when={direction() === 'descending'}>
						<SvgKeyboardArrowDown class="h-5 w-5" />
					</Show>
				</span>
			</button>
		</th>
	);
};

export const MatchList: Component<{
	matches: IMatch[];
	columnsToShow: TColumnsToShow;
	/** undefined: newest first */
	sort: IMatchSort | undefined;
	onSort: (sort: IMatchSort | undefined) => void;
	/** Adds the secret to the links, needed for users who are not logged in. */
	linkWithSecret?: boolean;
	/** Adds a button to remove a match from the list. */
	onRemove?: (id: string) => void;
}> = (props) => {
	const cts = () => props.columnsToShow;
	// the durations (age, needs attention) stay up to date
	const now = createServerClock(10_000);
	return (
		<table class="table table-sm">
			<thead>
				<tr>
					<th>{t('#')}</th>
					<For each={MatchTableColumns}>
						{(column) => (
							<Show when={cts()[column]}>
								{isSortableColumn(column) ? (
									<SortableHeader
										column={column}
										sort={props.sort}
										onSort={props.onSort}
									/>
								) : (
									<th>{matchTableColumnLabel(column)}</th>
								)}
							</Show>
						)}
					</For>
					{props.onRemove && <th />}
				</tr>
			</thead>
			<tbody>
				<For each={sortMatches(props.matches, props.sort)}>
					{(match, i) => (
						<tr
							class="hover:bg-base-200"
							classList={{ 'bg-error/10': needsAttention(match) }}
						>
							<td class="text-base-content/60 tabular-nums">{i() + 1}</td>
							{cts().TEAM_A && <td class="font-medium">{match.teamA.name}</td>}
							{cts().TEAM_B && <td class="font-medium">{match.teamB.name}</td>}
							{cts().ONLINE_PLAYER_COUNT && <td>{getOnlinePlayerCount(match)}</td>}
							{cts().AGE && (
								<td>
									<Since timestamp={match.createdAt} now={now()} />
								</td>
							)}
							{cts().NEEDS_ATTENTION && (
								<td>
									<Since timestamp={match.needsAttentionSince} now={now()} />
								</td>
							)}
							{cts().BEST_OF && <td>{getTotalNumberOfMaps(match.electionSteps)}</td>}
							{cts().MATCH_STATE && (
								<td>
									<MatchStatus match={match} />
								</td>
							)}
							{cts().CURRENT_MAP && (
								<td>
									<Show when={match.state === 'MATCH_MAP'}>
										{match.matchMaps[match.currentMap]?.name ?? ''}
										<Show when={getTotalNumberOfMaps(match.electionSteps) > 1}>
											{` (${match.currentMap + 1}/${getTotalNumberOfMaps(
												match.electionSteps
											)})`}
										</Show>
									</Show>
								</td>
							)}
							{cts().MAP_STATE && (
								<td>
									<Show when={match.state !== 'ELECTION' && getCurrentMap(match)}>
										{(map) => <MapStatus match={match} map={map()} />}
									</Show>
								</td>
							)}
							{cts().MAP_SCORE && (
								<td>
									<Show when={hasMapScore(getCurrentMap(match))}>
										<MapScore match={match} />
									</Show>
								</td>
							)}
							{cts().GAME_SERVER && (
								<td class="whitespace-nowrap">
									{match.gameServer.ip}:{match.gameServer.port}
								</td>
							)}
							{cts().DETAILS && (
								<td>
									<A
										href={
											`/matches/${match.id}` +
											(props.linkWithSecret
												? `?secret=${match.tmtSecret}`
												: '')
										}
										class="btn btn-ghost btn-sm btn-square"
										title={matchTableColumnLabel('DETAILS')}
									>
										<SvgNavigateNext class="inline-block" />
									</A>
								</td>
							)}
							{props.onRemove && (
								<td>
									<button
										class="btn btn-ghost btn-sm btn-square"
										title={t('Remove from this list')}
										onClick={() => props.onRemove?.(match.id)}
									>
										<SvgDelete class="inline-block" />
									</button>
								</td>
							)}
						</tr>
					)}
				</For>
			</tbody>
		</table>
	);
};
