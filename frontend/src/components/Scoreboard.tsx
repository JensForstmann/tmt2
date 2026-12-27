import {
	Component,
	createEffect,
	createSignal,
	For,
	JSXElement,
	Match,
	on,
	Show,
	Switch,
} from 'solid-js';
import {
	getCurrentTeamSideAndRoundSwitch,
	IMatch,
	IMatchMap,
	PlayerStats,
	TMatchMapSate,
	TTeamSides,
} from '../../../common';
import {
	SvgArmor,
	SvgArmorHelmet,
	SvgBombC4,
	SvgBot,
	SvgCtLogo,
	SvgDefuser,
	SvgDisconnect,
	SvgElimination,
	SvgStats,
	SvgTLogo,
} from '../assets/Cs2Icons';
import { currentLocale, t } from '../utils/locale';
import { Equipment } from './Equipment';
import { getVisiblePhaseTimer, PhaseTimer } from './PhaseTimer';
import { ScrollX } from './ScrollX';

/** Like "Cycle stats" in game: two sets of columns, DMG is in both. */
type TStatsView = 'OVERVIEW' | 'MORE';

/** HP, armor, bomb, defuse kit and who is alive are only up to date while the rounds of the map are played. */
const isRoundRunning = (map: IMatchMap) =>
	(['IN_PROGRESS', 'PAUSED'] as TMatchMapSate[]).includes(map.state);

/**
 * The backend collects player stats only from the start of the map (not in warmup or knife round),
 * so before that the scoreboard would show nothing meaningful.
 */
export const hasScoreboard = (map: IMatchMap) =>
	map.playerStats.length > 0 &&
	(['IN_PROGRESS', 'PAUSED', 'FINISHED'] as TMatchMapSate[]).includes(map.state);

interface IColumn {
	/** English text, translated when shown */
	label: string;
	/** explanation shown on hover (English text), not shown if it is the same as the label */
	title: string;
	value: (ps: PlayerStats) => string | number;
}

const headshotPercentage = (ps: PlayerStats) =>
	ps.kills === 0 ? 0 : Math.round((100 * ps.headshots) / ps.kills);

/** The dollar sign is at the same place as in game. */
const formatMoney = (money: number) => (currentLocale() === 'en' ? `$${money}` : `${money}\u00a0$`);

// same names as in game, in all languages
const COLUMNS: Record<TStatsView, IColumn[]> = {
	OVERVIEW: [
		{ label: 'Money', title: 'Money', value: (ps) => formatMoney(ps.money) },
		// lower case: the short names of the game need an explanation in some languages
		{ label: 'Kills', title: 'kills', value: (ps) => ps.kills },
		{ label: 'Deaths', title: 'deaths', value: (ps) => ps.deaths },
		{ label: 'Assists', title: 'assists', value: (ps) => ps.assists },
		{ label: 'HS%', title: 'Headshot Percentage', value: headshotPercentage },
	],
	MORE: [
		{ label: 'UD', title: 'Utility Damage', value: (ps) => ps.utilityDamage },
		{ label: 'EF', title: 'Enemies Flashed', value: (ps) => ps.enemiesFlashed },
		{
			label: 'KDR',
			title: 'Kill-Death Ratio',
			value: (ps) => (ps.kills / Math.max(1, ps.deaths)).toFixed(2),
		},
		{
			label: 'ADR',
			title: 'Average Damage per Round',
			value: (ps) => ps.averageDamagePerRound.toFixed(0),
		},
	],
};
/** always the last column, as in game */
const DAMAGE_COLUMN: IColumn = { label: 'DMG', title: 'Damage', value: (ps) => ps.damage };

/** Explanation of a column, undefined if it is the same as the name of the column. */
const columnTitle = (column: IColumn) => {
	const title = t(column.title);
	return title.toLowerCase() === t(column.label).toLowerCase() ? undefined : title;
};

/**
 * Scoreboard of a map, laid out like the one in game: the CT team on top, the T team below,
 * spectators at the bottom. Uses the theme colors, CT and T colors only mark the sides.
 */
export const Scoreboard: Component<{
	match: IMatch;
	map: IMatchMap;
}> = (props) => {
	const player = (steamId64: string) =>
		props.match.players.find((p) => p.steamId64 === steamId64);

	// bots are added and kicked freely: only the ones on the game server count
	const isShown = (ps: PlayerStats) => {
		const p = player(ps.steamId64);
		return !p?.isBot || p.online === true;
	};
	const shownStats = () => props.map.playerStats.filter(isShown);

	const rowsOf = (side: TTeamSides) =>
		shownStats()
			.filter((ps) => ps.side === side)
			.sort((a, b) => b.damage - a.damage);
	const spectators = () => shownStats().filter((ps) => ps.side === null);

	const teamOf = (side: TTeamSides) => {
		const { currentCtTeamAB } = getCurrentTeamSideAndRoundSwitch(props.map);
		const isTeamA = (currentCtTeamAB === 'TEAM_A') === (side === 'CT');
		return isTeamA
			? { score: props.map.score.teamA, name: props.match.teamA.name }
			: { score: props.map.score.teamB, name: props.match.teamB.name };
	};

	// only the current map has a running timer
	const phaseTimer = () =>
		props.match.matchMaps[props.match.currentMap] === props.map
			? getVisiblePhaseTimer(props.match)
			: null;

	// not saved: the overview is always shown first when a match is opened
	const [statsView, setStatsView] = createSignal<TStatsView>('OVERVIEW');
	const columns = () => [...COLUMNS[statsView()], DAMAGE_COLUMN];
	// status, name, equipment and HP (while played), stats
	const columnCount = () => 2 + (isRoundRunning(props.map) ? 2 : 0) + columns().length;

	return (
		<div class="@container space-y-2">
			{/* timer centered, button for the stats view on the right; on narrow cards the button goes below the timer */}
			<div class="flex flex-col items-end gap-2 @lg:grid @lg:grid-cols-[1fr_auto_1fr] @lg:items-center">
				<Show when={phaseTimer()}>
					{(timer) => (
						<div class="self-center @lg:col-start-2">
							<PhaseTimer match={props.match} map={props.map} timer={timer()} large />
						</div>
					)}
				</Show>
				<button
					class="btn btn-sm btn-square @lg:col-start-3 @lg:justify-self-end"
					classList={{ 'btn-active': statsView() === 'MORE' }}
					title={t('Cycle stats')}
					aria-label={t('Cycle stats')}
					aria-pressed={statsView() === 'MORE'}
					onClick={() => setStatsView(statsView() === 'OVERVIEW' ? 'MORE' : 'OVERVIEW')}
				>
					<SvgStats class="size-4" />
				</button>
			</div>
			{/* on phones the columns scroll sideways, a fade at the edge shows that there is more */}
			<ScrollX>
				{/* less space between the columns than usual, so that all of them are visible on a laptop */}
				<table class="table-sm table tabular-nums [&_td]:px-2 [&_th]:px-2">
					<thead>
						<tr>
							<th class="w-0">{/* team */}</th>
							<th class="w-0">{/* status */}</th>
							<th>{/* name */}</th>
							<Show when={isRoundRunning(props.map)}>
								<th>{/* equipment */}</th>
								<th class="text-right" title={t('Health')}>
									HP
								</th>
							</Show>
							<For each={columns()}>
								{(column) => (
									<th
										class="text-right"
										classList={{ 'bg-base-200': column === DAMAGE_COLUMN }}
										title={columnTitle(column)}
									>
										{t(column.label)}
									</th>
								)}
							</For>
						</tr>
					</thead>
					<For each={['CT', 'T'] as TTeamSides[]}>
						{(side) => (
							<TeamSection
								side={side}
								map={props.map}
								score={teamOf(side).score}
								name={teamOf(side).name}
								rows={rowsOf(side)}
								columnCount={columnCount()}
							>
								{(ps) => (
									<PlayerRow
										map={props.map}
										playerStats={ps}
										name={player(ps.steamId64)?.name ?? ''}
										isBot={player(ps.steamId64)?.isBot ?? false}
										columns={columns()}
									/>
								)}
							</TeamSection>
						)}
					</For>
				</table>
			</ScrollX>
			<Show when={spectators().length > 0}>
				<p class="text-spec-fg text-sm">
					<span class="mr-3 text-xs font-semibold tracking-wide uppercase">
						{t('Spectators')}
					</span>
					{spectators()
						.map((ps) => player(ps.steamId64)?.name ?? '')
						.join(', ')}
				</p>
			</Show>
		</div>
	);
};

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Live highlights of the rows of a team: a flash on the row of a player who lost HP (or died),
 * and the rows slide to their new position if the order (by damage) changes.
 * Rows are found by the steam id: on a recalculation the backend replaces all player stats,
 * so the row elements are not always the same.
 */
const useRowAnimations = (tbody: () => HTMLTableSectionElement, rows: () => PlayerStats[]) => {
	const rowElements = () => {
		const map = new Map<string, HTMLElement>();
		tbody()
			.querySelectorAll<HTMLElement>('tr[data-steam-id]')
			.forEach((tr) => map.set(tr.dataset.steamId ?? '', tr));
		return map;
	};

	// effects run after the DOM is updated
	let lastHealth = new Map<string, number>();
	createEffect(() => {
		const health = new Map(rows().map((ps) => [ps.steamId64, ps.health]));
		const elements = rowElements();
		// the error color of the theme, a little transparent
		const color = `color-mix(in oklab, ${getComputedStyle(tbody()).getPropertyValue('--color-error')} 30%, transparent)`;
		for (const [steamId64, hp] of health) {
			const before = lastHealth.get(steamId64);
			if (before !== undefined && hp < before) {
				elements
					.get(steamId64)
					?.animate([{ backgroundColor: color }, { backgroundColor: 'transparent' }], {
						duration: 1200,
						easing: 'ease-out',
					});
			}
		}
		lastHealth = health;
	});

	// FLIP: compare the positions before and after the rows were moved, then slide from the old position
	let lastTops = new Map<string, number>();
	createEffect(
		on(
			() =>
				rows()
					.map((ps) => ps.steamId64)
					.join(),
			(order, previousOrder) => {
				const elements = rowElements();
				const tops = new Map([...elements].map(([id, tr]) => [id, tr.offsetTop]));
				if (
					previousOrder !== undefined &&
					order !== previousOrder &&
					!prefersReducedMotion()
				) {
					for (const [steamId64, tr] of elements) {
						const before = lastTops.get(steamId64);
						const now = tops.get(steamId64);
						if (before !== undefined && now !== undefined && before !== now) {
							tr.animate(
								[
									{ transform: `translateY(${before - now}px)` },
									{ transform: 'none' },
								],
								{ duration: 400, easing: 'ease-in-out' }
							);
						}
					}
				}
				lastTops = tops;
			}
		)
	);
};

const TeamSection: Component<{
	side: TTeamSides;
	map: IMatchMap;
	score: number;
	name: string;
	rows: PlayerStats[];
	columnCount: number;
	children: (ps: PlayerStats) => JSXElement;
}> = (props) => {
	const alive = () => props.rows.filter((ps) => ps.state === 'ALIVE').length;
	let tbody!: HTMLTableSectionElement;
	useRowAnimations(
		() => tbody,
		() => props.rows
	);
	return (
		<tbody ref={tbody} class={props.side === 'CT' ? 'text-ct-fg' : 'text-t-fg'}>
			<tr class="border-0">
				{/* +1: the rows of the players follow this one */}
				<td rowspan={Math.max(1, props.rows.length) + 1} class="w-28 align-middle">
					<div class="relative mx-auto grid size-16 place-items-center">
						<Show
							when={props.side === 'CT'}
							fallback={<SvgTLogo class="absolute size-16 opacity-15" />}
						>
							<SvgCtLogo class="absolute size-16 opacity-15" />
						</Show>
						<span class="relative text-5xl font-bold">{props.score}</span>
					</div>
					<div class="mt-1 text-center text-xs font-semibold wrap-break-word">
						{props.name}
					</div>
					<Show when={isRoundRunning(props.map) && props.rows.length > 0}>
						<div class="text-center text-xs opacity-70">
							{t('Alive')}: {alive()}/{props.rows.length}
						</div>
					</Show>
				</td>
			</tr>
			<Show
				when={props.rows.length > 0}
				fallback={
					<tr>
						<td colspan={props.columnCount} class="text-base-content/50 text-center">
							{t('No players')}
						</td>
					</tr>
				}
			>
				<For each={props.rows}>{(ps) => props.children(ps)}</For>
			</Show>
			{/* gap between the teams, as in game */}
			<tr class="border-0">
				<td colspan={props.columnCount + 1} class="h-3 p-0" />
			</tr>
		</tbody>
	);
};

const PlayerRow: Component<{
	map: IMatchMap;
	playerStats: PlayerStats;
	name: string;
	isBot: boolean;
	columns: IColumn[];
}> = (props) => {
	const ps = () => props.playerStats;
	// after the map, everybody counts as alive again
	const isDimmed = () => props.map.state !== 'FINISHED' && ps().state !== 'ALIVE';
	return (
		<tr data-steam-id={ps().steamId64} classList={{ 'opacity-50': isDimmed() }}>
			<td class="w-0">
				<StatusIcon map={props.map} playerStats={ps()} isBot={props.isBot} />
			</td>
			<td class="max-w-48 truncate" title={props.name}>
				<Show when={props.isBot}>
					<SvgBot class="mr-1 inline size-4 align-text-bottom opacity-70">
						<title>{t('Bot')}</title>
					</SvgBot>
				</Show>
				{props.name}
			</td>
			<Show when={isRoundRunning(props.map)}>
				<td>
					<Show when={ps().state === 'ALIVE'}>
						<Equipment items={ps().items} />
					</Show>
				</td>
				<td class="text-right whitespace-nowrap">
					<Show when={ps().state === 'ALIVE' && ps().health > 0}>
						{ps().health}
						<Switch fallback={<SvgArmor class="invisible ml-0.5 inline size-4" />}>
							<Match when={ps().items.includes('HELMET')}>
								<SvgArmorHelmet class="ml-0.5 inline size-4 align-text-bottom">
									<title>{t('Armor and helmet')}</title>
								</SvgArmorHelmet>
							</Match>
							<Match when={ps().armor > 0}>
								<SvgArmor class="ml-0.5 inline size-4 align-text-bottom">
									<title>{t('Armor')}</title>
								</SvgArmor>
							</Match>
						</Switch>
					</Show>
				</td>
			</Show>
			<For each={props.columns}>
				{(column) => (
					<td class="text-right" classList={{ 'bg-base-200': column === DAMAGE_COLUMN }}>
						{column.value(ps())}
					</td>
				)}
			</For>
		</tr>
	);
};

/** Eliminated or disconnected, otherwise bomb or defuse kit (only while the map is played). */
const StatusIcon: Component<{ map: IMatchMap; playerStats: PlayerStats; isBot: boolean }> = (
	props
) => (
	<Show when={props.map.state !== 'FINISHED'}>
		<Switch>
			{/* a bot that joins during a round keeps "disconnected" until the next round, but it is just out of this round */}
			<Match
				when={
					props.playerStats.state === 'DEAD' ||
					(props.isBot && props.playerStats.state === 'DISCONNECTED')
				}
			>
				<SvgElimination class="size-4">
					<title>{t('Dead')}</title>
				</SvgElimination>
			</Match>
			<Match when={props.playerStats.state === 'DISCONNECTED'}>
				<SvgDisconnect class="size-4">
					<title>{t('Disconnected')}</title>
				</SvgDisconnect>
			</Match>
			<Match when={isRoundRunning(props.map) && props.playerStats.items.includes('C4')}>
				<SvgBombC4 class="size-4">
					<title>{t('Bomb')}</title>
				</SvgBombC4>
			</Match>
			<Match when={isRoundRunning(props.map) && props.playerStats.items.includes('DEFUSER')}>
				<SvgDefuser class="size-4">
					<title>{t('Defuse kit')}</title>
				</SvgDefuser>
			</Match>
		</Switch>
	</Show>
);
