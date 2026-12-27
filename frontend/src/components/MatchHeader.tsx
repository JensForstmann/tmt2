import { useNavigate, useSearchParams } from '@solidjs/router';
import { Component, Show } from 'solid-js';
import {
	IMatch,
	IMatchMap,
	IMatchUpdateDto,
	getMapDraws,
	getMapScore,
	getErrorMessage,
} from '../../../common';
import { SvgCopyAll } from '../assets/Icons';
import { BASE_PATH } from '../utils/basePath';
import { copyToClipboard } from '../utils/copyToClipboard';
import { createFetcher } from '../utils/fetcher';
import { t } from '../utils/locale';
import { hasMapScore } from '../utils/mapScore';
import { matchStateLabel } from '../utils/stateLabels';
import { mustConfirm } from '../utils/mustConfirm';
import { CardMenu } from './CardMenu';
import { TextInput } from './Inputs';
import { Modal } from './Modal';
import { PhaseTimer, getVisiblePhaseTimer } from './PhaseTimer';
import { fetchMatch, setGlobalErrorMessage } from '../App';

/** Teams, map wins, state and the current map of a match. */
export const MatchHeader: Component<{
	match: IMatch;
}> = (props) => {
	const navigate = useNavigate();
	const [searchParams] = useSearchParams();
	const fetcher = createFetcher(() => props.match.tmtSecret);
	const patchMatch = (dto: IMatchUpdateDto) => {
		fetcher('PATCH', `/api/matches/${props.match.id}`, dto).catch((err: unknown) =>
			setGlobalErrorMessage(getErrorMessage(err))
		);
	};
	const stop = () => {
		fetcher('DELETE', `/api/matches/${props.match.id}`)
			// stopping a live match changes isStopped and isLive, which arrive as events anyway
			.then(() => fetchMatch(props.match.id, props.match.tmtSecret))
			.catch((err: unknown) => setGlobalErrorMessage(getErrorMessage(err)));
	};
	const restartElection = () => {
		patchMatch({ _restartElection: true });
	};
	// not the address of the browser: it still belongs to the previous page while this one is created
	const shareLink = () =>
		`${window.location.origin}${BASE_PATH}/matches/${props.match.id}?secret=${props.match.tmtSecret}`;
	let modalRef: HTMLDialogElement | undefined;
	let divRef: HTMLDivElement | undefined;

	const goToEditPage = () => {
		navigate(
			`/matches/${props.match.id}/edit` +
				(typeof searchParams.secret === 'string' ? `?secret=${searchParams.secret}` : '')
		);
	};

	const currentMap = () => props.match.matchMaps[props.match.currentMap] as IMatchMap | undefined;

	return (
		<section class="bg-base-100 border-base-content/10 rounded-box relative border px-5 py-4 shadow-sm">
			<div class="absolute top-3 right-3">
				<CardMenu
					show
					entries={
						props.match.isLive
							? [
									[
										t('Stop Match'),
										mustConfirm(stop, {
											title: t('Stop supervising this match?'),
											description: (
												<>
													<p>
														{t(
															'TMT executes the "end" RCON commands, says "TMT IS OFFLINE" on the game server and then no longer reacts to it: no chat commands, no scores, no map changes.'
														)}
													</p>
													<p>
														{t(
															'A managed game server becomes free for other matches.'
														)}
													</p>
													<p>
														{t(
															'The match can be supervised again later with "Start Supervising".'
														)}
													</p>
												</>
											),
											confirmLabel: t('Stop Match'),
										}),
									],
									[
										t('Restart Match'),
										mustConfirm(restartElection, {
											title: t('Restart the whole match?'),
											description: (
												<>
													<p>
														{t(
															'All maps, their scores and player statistics are deleted, and the election (map picks, bans and sides) starts again from the first step.'
														)}
													</p>
													<p>
														{t(
															'This is needed after the election steps were changed. It cannot be undone.'
														)}
													</p>
												</>
											),
											confirmLabel: t('Restart Match'),
										}),
									],
									[
										t('Execute RCON Init Commands'),
										() => patchMatch({ _execRconCommandsInit: true }),
									],
									[
										t('Execute RCON Knife Commands'),
										() => patchMatch({ _execRconCommandsKnife: true }),
									],
									[
										t('Execute RCON Match Commands'),
										() => patchMatch({ _execRconCommandsMatch: true }),
									],
									[
										t('Execute RCON End Commands'),
										() => patchMatch({ _execRconCommandsEnd: true }),
									],
									[t('Share Match With Token'), () => modalRef?.showModal()],
									[t('Edit Match'), goToEditPage],
								]
							: [
									[t('Share Match With Token'), () => modalRef?.showModal()],
									[t('Edit Match'), goToEditPage],
								]
					}
				/>
			</div>
			{/* long team names wrap instead of being cut off (on phones there is little space) */}
			<div class="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 px-6 sm:gap-4 sm:px-10">
				<h1 class="text-right text-lg font-semibold text-balance wrap-break-word lg:text-2xl">
					{props.match.teamA.name}
				</h1>
				<div class="text-center">
					<div class="text-4xl font-bold tabular-nums lg:text-5xl">
						{getMapScore(props.match, 'TEAM_A')}
						{' : '}
						{getMapScore(props.match, 'TEAM_B')}
					</div>
					{/* on phones it wraps below the score instead of taking space from the team names */}
					<div class="text-base-content/60 text-xs max-sm:w-0 max-sm:min-w-full">
						{t('Map Wins')}
						<Show when={getMapDraws(props.match) > 0}>
							{` (${getMapDraws(props.match)} ${t('draws')})`}
						</Show>
					</div>
				</div>
				<h1 class="text-lg font-semibold text-balance wrap-break-word lg:text-2xl">
					{props.match.teamB.name}
				</h1>
			</div>
			<div class="text-base-content/70 mt-2 flex flex-wrap items-center justify-center gap-x-2 text-sm">
				<span>{matchStateLabel(props.match.state)}</span>
				<Show when={props.match.state !== 'ELECTION' && currentMap()}>
					{(map) => (
						<>
							<span>·</span>
							<span>
								{map().name}
								<Show when={hasMapScore(map())}>
									{' '}
									<span class="tabular-nums">
										{map().score.teamA}:{map().score.teamB}
									</span>
								</Show>
							</span>
							<Show when={getVisiblePhaseTimer(props.match)}>
								{(timer) => (
									<>
										<span>·</span>
										<PhaseTimer
											match={props.match}
											map={map()}
											timer={timer()}
										/>
									</>
								)}
							</Show>
						</>
					)}
				</Show>
			</div>
			<Modal ref={modalRef}>
				<div class="space-y-6">
					<p>{t('Copy & share the link below.')}</p>
					<div class="flex" ref={divRef}>
						<TextInput
							value={shareLink()}
							class="bg-base-300 w-full"
							containerClass="w-full"
							aria-label={t('Link')}
						/>
						<button
							class="btn ml-4"
							title={t('Copy link')}
							aria-label={t('Copy link')}
							onClick={() => {
								copyToClipboard(shareLink(), divRef).catch((err: unknown) =>
									setGlobalErrorMessage(getErrorMessage(err))
								);
							}}
						>
							<SvgCopyAll />
						</button>
					</div>
					<p>{t('Warning: The link gives full admin access to (only) this match.')}</p>
				</div>
			</Modal>
		</section>
	);
};
