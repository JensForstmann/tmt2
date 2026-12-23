import { A, useNavigate, useParams, useSearchParams } from '@solidjs/router';
import { Component, For, Show, createSignal, onMount } from 'solid-js';
import { createStore } from 'solid-js/store';
import {
	IMatch,
	IMatchMap,
	IMatchMapUpdateDto,
	TMatchMapSate,
	TTeamAB,
	getErrorMessage,
} from '../../../common';
import { SvgNavigateBefore } from '../assets/Icons';
import { Card } from '../components/Card';
import { ErrorComponent } from '../components/ErrorComponent';
import { CheckboxInput, SelectInput, TextInput } from '../components/Inputs';
import { Loader } from '../components/Loader';
import { NotLiveCard } from '../components/NotLiveCard';
import { CHANGED_CHECKBOX, CHANGED_INPUT } from '../components/matchForm/utils';
import { createFetcher } from '../utils/fetcher';
import { t } from '../utils/locale';
import { mapStateLabel } from '../utils/stateLabels';
import { setGlobalErrorMessage } from '../App';

const MAP_STATES: TMatchMapSate[] = [
	'PENDING',
	'MAP_CHANGE',
	'WARMUP',
	'KNIFE',
	'AFTER_KNIFE',
	'IN_PROGRESS',
	'PAUSED',
	'FINISHED',
];

/** What can be changed with `IMatchMapUpdateDto` (the actions like restart stay in the map's menu). */
type MapFormDto = Pick<IMatchMap, 'name' | 'state' | 'knifeForSide' | 'startAsCtTeam' | 'score'>;

const toFormDto = (map: IMatchMap): MapFormDto => ({
	name: map.name,
	state: map.state,
	knifeForSide: map.knifeForSide,
	startAsCtTeam: map.startAsCtTeam,
	score: { ...map.score },
});

/** Only the changed attributes: the backend acts on some of them (a new name of the current map loads it). */
const getUpdateDto = (map: IMatchMap, dto: MapFormDto): IMatchMapUpdateDto => {
	const update: IMatchMapUpdateDto = {};
	if (dto.name !== map.name) {
		update.name = dto.name;
	}
	if (dto.state !== map.state) {
		update.state = dto.state;
	}
	if (dto.knifeForSide !== map.knifeForSide) {
		update.knifeForSide = dto.knifeForSide;
	}
	if (dto.startAsCtTeam !== map.startAsCtTeam) {
		update.startAsCtTeam = dto.startAsCtTeam;
	}
	if (dto.score.teamA !== map.score.teamA || dto.score.teamB !== map.score.teamB) {
		update.score = { ...dto.score };
	}
	return update;
};

export const MatchMapEditPage: Component = () => {
	const navigate = useNavigate();
	const params = useParams<{ id: string; mapNumber: string }>();
	const [searchParams] = useSearchParams();
	const secret = () =>
		typeof searchParams.secret === 'string' ? searchParams.secret : undefined;
	const fetcher = createFetcher(secret);
	const mapNumber = () => Number(params.mapNumber);

	const [data, setData] = createStore<{ match?: IMatch; notFound?: boolean }>({});
	/** the form works on a copy, later changes of the match are ignored on purpose */
	const [dto, setDto] = createStore<MapFormDto>({
		name: '',
		state: 'PENDING',
		knifeForSide: false,
		startAsCtTeam: 'TEAM_A',
		score: { teamA: 0, teamB: 0 },
	});
	const [errorMessage, setErrorMessage] = createSignal('');
	const [isSaving, setIsSaving] = createSignal(false);

	const loadMatch = () =>
		fetcher<IMatch>('GET', `/api/matches/${params.id}`).then((match) => {
			setData('match', match);
			const map = match?.matchMaps[mapNumber()];
			if (map) {
				setDto(toFormDto(map));
			} else {
				setData('notFound', true);
			}
		});

	onMount(() => {
		loadMatch().catch((err: unknown) => setGlobalErrorMessage(getErrorMessage(err)));
	});

	const matchLink = () => {
		const s = secret();
		return `/matches/${params.id}` + (s ? `?secret=${s}` : '');
	};

	const map = () => data.match?.matchMaps[mapNumber()];
	const teamName = (team: TTeamAB) =>
		team === 'TEAM_A' ? (data.match?.teamA.name ?? '') : (data.match?.teamB.name ?? '');
	const isCurrentMap = () => data.match?.currentMap === mapNumber();
	const changed = <T,>(pre: T | undefined, post: T, className = CHANGED_INPUT) =>
		pre !== post ? className : '';

	const isValidScore = (score: number) => Number.isInteger(score) && score >= 0;

	const submit = (map: IMatchMap) => {
		if (!isValidScore(dto.score.teamA) || !isValidScore(dto.score.teamB)) {
			setErrorMessage(t('The score must be a whole number of 0 or more.'));
			return;
		}
		const update = getUpdateDto(map, dto);
		if (Object.keys(update).length === 0) {
			navigate(matchLink());
			return;
		}
		setIsSaving(true);
		setErrorMessage('');
		fetcher('PATCH', `/api/matches/${params.id}/matchMap/${mapNumber()}`, update)
			.then(() => navigate(matchLink()))
			.catch((err: unknown) => setErrorMessage(getErrorMessage(err)))
			.finally(() => setIsSaving(false));
	};

	// the back button shares the narrow centred column with the form, so it sits above the form's left edge
	return (
		<div class="mx-auto max-w-3xl">
			<A href={matchLink()} class="btn">
				<SvgNavigateBefore class="inline-block" />
				{t('Back to the Match')}
			</A>
			<div class="h-4" />
			<Show
				when={data.match}
				fallback={
					<Show when={data.notFound} fallback={<Loader />}>
						<ErrorComponent errorMessage={t('The map was not found.')} />
					</Show>
				}
			>
				{(match) => (
					<Show
						when={map()}
						fallback={<ErrorComponent errorMessage={t('The map was not found.')} />}
					>
						{(map) => (
							<div class="space-y-5">
								<Show when={!match().isLive}>
									<NotLiveCard match={match()} refetch={loadMatch} />
								</Show>
								<Card
									title={`${t('Map')} ${mapNumber() + 1} · ${map().name}`}
									class="space-y-4"
								>
									<TextInput
										label={t('Map Name')}
										labelTopRight={
											isCurrentMap()
												? t('A new name loads the map on the game server')
												: undefined
										}
										value={dto.name}
										class={changed(map().name, dto.name)}
										onInput={(e) => setDto('name', e.currentTarget.value)}
									/>
									<SelectInput
										label={t('Map State')}
										labelTopRight={t(
											'Overrides the map state (only "paused" pauses the game)'
										)}
										class={changed(map().state, dto.state)}
										onInput={(e) =>
											setDto('state', e.currentTarget.value as TMatchMapSate)
										}
									>
										<For each={MAP_STATES}>
											{(state) => (
												<option
													value={state}
													selected={dto.state === state}
												>
													{mapStateLabel(state)}
												</option>
											)}
										</For>
									</SelectInput>
									<SelectInput
										label={t('Starts as CT')}
										class={changed(map().startAsCtTeam, dto.startAsCtTeam)}
										onInput={(e) =>
											setDto(
												'startAsCtTeam',
												e.currentTarget.value as TTeamAB
											)
										}
									>
										<For each={['TEAM_A', 'TEAM_B'] as TTeamAB[]}>
											{(team) => (
												<option
													value={team}
													selected={dto.startAsCtTeam === team}
												>
													{teamName(team)}
												</option>
											)}
										</For>
									</SelectInput>
									<CheckboxInput
										label={t('Knife for side')}
										labelTopRight={t(
											'The winner of the knife round chooses the starting side'
										)}
										checked={dto.knifeForSide}
										class={changed(
											map().knifeForSide,
											dto.knifeForSide,
											CHANGED_CHECKBOX
										)}
										onInput={(e) =>
											setDto('knifeForSide', e.currentTarget.checked)
										}
									/>
									<div class="grid gap-4 sm:grid-cols-2">
										<TextInput
											label={`${t('Score')} ${teamName('TEAM_A')}`}
											type="number"
											min="0"
											value={dto.score.teamA}
											class={changed(map().score.teamA, dto.score.teamA)}
											onInput={(e) =>
												setDto(
													'score',
													'teamA',
													e.currentTarget.valueAsNumber
												)
											}
										/>
										<TextInput
											label={`${t('Score')} ${teamName('TEAM_B')}`}
											type="number"
											min="0"
											value={dto.score.teamB}
											class={changed(map().score.teamB, dto.score.teamB)}
											onInput={(e) =>
												setDto(
													'score',
													'teamB',
													e.currentTarget.valueAsNumber
												)
											}
										/>
									</div>
								</Card>
								<ErrorComponent errorMessage={errorMessage()} />
								<div class="flex items-center justify-end gap-3">
									<Show when={!match().isLive}>
										<span class="text-base-content/60 text-sm">
											{t('Only maps of a live match can be changed.')}
										</span>
									</Show>
									<button
										class="btn btn-primary"
										disabled={!match().isLive || isSaving()}
										onClick={() => submit(map())}
									>
										{t('Update Map')}
									</button>
								</div>
							</div>
						)}
					</Show>
				)}
			</Show>
		</div>
	);
};
