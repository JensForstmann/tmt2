import { A, useSearchParams } from '@solidjs/router';
import { Component, createEffect, createSignal, For, Match, Show, Switch } from 'solid-js';
import { areMatchesLoaded, getVisibleMatches } from '../App';
import { SvgAdd, SvgSettings } from '../assets/Icons';
import { Card } from '../components/Card';
import { Loader } from '../components/Loader';
import {
	MatchList,
	MatchTableColumnLabels,
	MatchTableColumns,
	TColumnsToShow,
} from '../components/MatchList';
import { isLoggedIn } from '../utils/auth';
import { t } from '../utils/locale';
import { forgetMatch } from '../utils/myMatches';

const defaultColumns: TColumnsToShow = {
	TEAM_A: true,
	TEAM_B: true,
	ONLINE_PLAYER_COUNT: false,
	AGE: true,
	BEST_OF: true,
	MATCH_STATE: true,
	CURRENT_MAP: true,
	MAP_STATE: true,
	MAP_SCORE: true,
	DETAILS: true,
	GAME_SERVER: true,
};

interface FilterOption {
	title: string;
	filter: string;
	label: string;
}
export const MatchesNeedingAttention: FilterOption = {
	title: t('Matches needing Attention'),
	filter: 'isLive=true&needsAttention=true',
	label: t('Show matches which needs attention'),
};
const filterOptions: FilterOption[] = [
	{
		title: t('Live Matches'),
		filter: 'isLive=true',
		label: t('Only show matches that are currently being supervised'),
	},
	{
		title: t('Not Live'),
		filter: 'isLive=false',
		label: t('Only show offline matches (not supervised)'),
	},
	{
		title: t('Dangling Matches'),
		filter: 'isLive=false&isStopped=false&states=ELECTION,MATCH_MAP',
		label: t('Only show offline matches which have not been properly stopped'),
	},
	MatchesNeedingAttention,
];
const DEFAULT_FILTER = filterOptions[0];

/** Shown instead of the list if there is no match to show, tells why. */
const EmptyList: Component<{ hiddenByFilter: number; isAttentionFilter: boolean }> = (props) => (
	<Switch>
		<Match when={!areMatchesLoaded()}>
			<Loader />
		</Match>
		<Match when={props.hiddenByFilter === 0}>
			<div class="flex flex-col items-center gap-3 px-5 py-12 text-center">
				<p class="font-semibold">
					{isLoggedIn() === true
						? t('No matches yet.')
						: t('No matches were created or opened in this browser yet.')}
				</p>
				<A href="/matches/create" class="btn btn-primary btn-sm">
					<SvgAdd />
					{t('Create new Match')}
				</A>
			</div>
		</Match>
		<Match when={props.isAttentionFilter}>
			<div class="px-5 py-12 text-center">
				<p class="font-semibold">{t('No match needs attention.')}</p>
			</div>
		</Match>
		<Match when={props.hiddenByFilter > 0}>
			<div class="flex flex-col items-center gap-1 px-5 py-12 text-center">
				<p class="font-semibold">{t('No matches for this filter.')}</p>
				<p class="text-base-content/60 text-sm">
					{t('Matches hidden by this filter:')} {props.hiddenByFilter}
				</p>
			</div>
		</Match>
	</Switch>
);

export const MatchesPage: Component = () => {
	const [searchParams, setSearchParams] = useSearchParams<{
		filter?: string;
		columns?: string;
	}>();
	const [filterLabel, setFilterLabel] = createSignal('');

	const getCurrentFilterOption = () =>
		!searchParams.filter
			? DEFAULT_FILTER
			: filterOptions.find((fo) => fo.filter === searchParams.filter);

	createEffect(() => {
		const filterOption = getCurrentFilterOption();
		if (filterOption) {
			setFilterLabel(filterOption.label);
		} else {
			setFilterLabel(t('A custom filter from the URL is used'));
		}
	});

	const matchesToShow = () => {
		const filter = new URLSearchParams(searchParams.filter ?? DEFAULT_FILTER.filter);
		const wantedStates = filter.get('states')?.split(',') ?? [];
		const convertToBoolean = (value: string | null) => {
			return value === 'true' ? true : value === 'false' ? false : undefined;
		};
		const isLive = convertToBoolean(filter.get('isLive'));
		const isStopped = convertToBoolean(filter.get('isStopped'));
		const needsAttention = convertToBoolean(filter.get('needsAttention'));
		return getVisibleMatches()?.filter((m) => {
			return (
				(wantedStates.length === 0 || wantedStates.includes(m.data.state)) &&
				(isLive === undefined || m.data.isLive === isLive) &&
				(isStopped === undefined || m.data.isStopped === isStopped) &&
				(needsAttention === undefined ||
					(needsAttention
						? m.data.needsAttentionSince !== null
						: m.data.needsAttentionSince === null))
			);
		});
	};

	const parseColumns = (str: string): TColumnsToShow => {
		const parts = str.toUpperCase().split(',');
		const result: TColumnsToShow = {};
		MatchTableColumns.forEach((mtc) => {
			result[mtc] = parts.includes(mtc);
		});
		return result;
	};

	const columnsToShow = (): TColumnsToShow => {
		if (searchParams.columns) {
			return parseColumns(searchParams.columns);
		}
		const fromStorage = localStorage.getItem('columns');
		return fromStorage ? parseColumns(fromStorage) : { ...defaultColumns };
	};

	const updateColumnsSearchParam = (columnsToShow: TColumnsToShow) => {
		const columns: string[] = [];
		MatchTableColumns.forEach((mtc) => {
			if (columnsToShow[mtc]) {
				columns.push(mtc);
			}
		});
		const str = columns.join(',').toLowerCase();
		localStorage.setItem('columns', str);
		setSearchParams({ columns: str }, { replace: true });
	};

	return (
		<div class="space-y-4">
			<div class="flex flex-wrap items-center gap-3">
				<select
					class="select w-full sm:w-auto"
					aria-label={t('Filter')}
					onInput={(e) =>
						setSearchParams({ filter: e.currentTarget.value }, { replace: true })
					}
				>
					<Show when={getCurrentFilterOption() === undefined}>
						<option selected={getCurrentFilterOption() === undefined}>
							{t('Custom Filter')}
						</option>
					</Show>
					<For each={filterOptions}>
						{(filterOption) => (
							<option
								value={filterOption.filter}
								selected={searchParams.filter === filterOption.filter}
							>
								{filterOption.title}
							</option>
						)}
					</For>
				</select>
				<span class="text-base-content/60 text-sm">{filterLabel()}</span>
				<div class="grow" />
				<div class="dropdown dropdown-end">
					<div tabindex="0" role="button" class="btn">
						<SvgSettings />
						{t('Column Settings')}
					</div>
					<ul
						tabindex="-1"
						class="dropdown-content menu bg-base-100 rounded-box border-base-content/10 z-10 mt-1 w-56 border p-2 shadow-lg"
					>
						<For each={MatchTableColumns}>
							{(column) => (
								<li>
									<label class="flex cursor-pointer items-center gap-2">
										<input
											type="checkbox"
											checked={columnsToShow()[column]}
											onInput={(e) => {
												const cts = columnsToShow();
												cts[column] = e.currentTarget.checked;
												updateColumnsSearchParam(cts);
											}}
											class="checkbox checkbox-sm"
										/>
										{MatchTableColumnLabels[column]}
									</label>
								</li>
							)}
						</For>
					</ul>
				</div>
				<A href="/matches/create" class="btn btn-primary">
					<SvgAdd />
					{t('Create new Match')}
				</A>
			</div>
			<Show when={isLoggedIn() !== true}>
				<p class="text-base-content/60 text-sm">
					{t('Only matches created or opened in this browser are shown.')}
				</p>
			</Show>
			<Card flush>
				<div class="overflow-x-auto">
					<Show
						when={matchesToShow()?.length ? matchesToShow() : undefined}
						fallback={
							<EmptyList
								hiddenByFilter={
									(getVisibleMatches()?.length ?? 0) -
									(matchesToShow()?.length ?? 0)
								}
								isAttentionFilter={
									getCurrentFilterOption() === MatchesNeedingAttention
								}
							/>
						}
					>
						{(matches) => (
							<MatchList
								matches={matches().map((m) => m.data)}
								columnsToShow={columnsToShow()}
								linkWithSecret={isLoggedIn() !== true}
								onRemove={isLoggedIn() !== true ? forgetMatch : undefined}
							/>
						)}
					</Show>
				</div>
			</Card>
		</div>
	);
};
