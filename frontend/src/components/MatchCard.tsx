import { useNavigate, useSearchParams } from '@solidjs/router';
import { Component, Show } from 'solid-js';
import {
	IMatch,
	IMatchUpdateDto,
	getMapDraws,
	getMapScore,
	getErrorMessage,
} from '../../../common';
import { SvgCopyAll } from '../assets/Icons';
import { copyToClipboard } from '../utils/copyToClipboard';
import { createFetcher } from '../utils/fetcher';
import { t } from '../utils/locale';
import { mustConfirm } from '../utils/mustConfirm';
import { Card } from './Card';
import { CardMenu } from './CardMenu';
import { TextInput } from './Inputs';
import { Modal } from './Modal';
import { setGlobalErrorMessage } from '../App';

export const MatchCard: Component<{
	match: IMatch;
}> = (props) => {
	const navigate = useNavigate();
	const [searchParams] = useSearchParams();
	const fetcher = createFetcher(() => props.match.tmtSecret);
	const patchMatch = (dto: IMatchUpdateDto) =>
		fetcher('PATCH', `/api/matches/${props.match.id}`, dto);
	const stop = () => {
		fetcher('DELETE', `/api/matches/${props.match.id}`)
			.then(() => location.reload())
			.catch((err: unknown) => setGlobalErrorMessage(getErrorMessage(err)));
	};
	const restartElection = () => {
		patchMatch({ _restartElection: true }).catch((err: unknown) =>
			setGlobalErrorMessage(getErrorMessage(err))
		);
	};
	const l = window.location;
	const shareLink = () =>
		l.protocol + '//' + l.host + l.pathname + '?secret=' + props.match.tmtSecret;
	let modalRef: HTMLDialogElement | undefined;
	let divRef: HTMLDivElement | undefined;

	const goToEditPage = () => {
		navigate(
			`/matches/${props.match.id}/edit` +
				(typeof searchParams.secret === 'string' ? `?secret=${searchParams.secret}` : '')
		);
	};

	return (
		<Card
			title={t('Map Wins')}
			class="text-center"
			menu={
				<CardMenu
					show
					entries={
						props.match.isLive
							? [
									[t('Stop Match'), mustConfirm(stop)],
									[t('Restart Match'), mustConfirm(restartElection)],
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
			}
		>
			<p class="flex basis-1/3 items-center justify-center space-x-5">
				<span class="flex-1 text-right">{props.match.teamA.name}</span>
				<span class="text-5xl font-semibold tabular-nums">
					{getMapScore(props.match, 'TEAM_A')}
					{' : '}
					{getMapScore(props.match, 'TEAM_B')}
				</span>
				<span class="flex-1 text-left">{props.match.teamB.name}</span>
			</p>
			<Show when={getMapDraws(props.match) > 0}>
				<span class="shrink-0 grow">
					<br />
					{` (${getMapDraws(props.match)} ${t('draws')})`}
				</span>
			</Show>
			<p>{t(props.match.state)}</p>
			<Modal ref={modalRef}>
				<div class="space-y-6">
					<p>{t('Copy & share the link below.')}</p>
					<div class="flex" ref={divRef}>
						<TextInput
							value={shareLink()}
							class="bg-base-300 w-full"
							containerClass="w-full"
						/>
						<button
							class="btn ml-4"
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
		</Card>
	);
};
