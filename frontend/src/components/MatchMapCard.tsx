import { useNavigate, useSearchParams } from '@solidjs/router';
import { Component, createSignal, Show } from 'solid-js';
import {
	IMatch,
	IMatchMap,
	IMatchMapUpdateDto,
	IMatchUpdateDto,
	TTeamAB,
	TTeamSides,
	getCurrentTeamSideAndRoundSwitch,
	getErrorMessage,
} from '../../../common';
import { createFetcher } from '../utils/fetcher';
import { t } from '../utils/locale';
import { mapStateLabel } from '../utils/stateLabels';
import { mustConfirm } from '../utils/mustConfirm';
import { Card } from './Card';
import { CardMenu } from './CardMenu';
import { KillFeed } from './KillFeed';
import { Modal } from './Modal';
import { RoundBackups } from './RoundBackups';
import { hasScoreboard, Scoreboard } from './Scoreboard';
import { SideBadge } from './SideBadge';
import { setGlobalErrorMessage } from '../App';

export const MatchMapCard: Component<{
	match: IMatch;
	map: IMatchMap;
	mapIndex: number;
}> = (props) => {
	const fetcher = createFetcher(() => props.match.tmtSecret);
	const patchMatch = (dto: IMatchUpdateDto) =>
		fetcher('PATCH', `/api/matches/${props.match.id}`, dto);
	const patchMatchMap = (dto: IMatchMapUpdateDto) =>
		fetcher('PATCH', `/api/matches/${props.match.id}/matchMap/${props.mapIndex}`, dto);
	const loadThisMap = () => {
		patchMatch({
			currentMap: props.mapIndex,
		}).catch((err: unknown) => setGlobalErrorMessage(getErrorMessage(err)));
	};
	const restartThisMap = () => {
		patchMatchMap({
			_restart: true,
		}).catch((err: unknown) => setGlobalErrorMessage(getErrorMessage(err)));
	};
	const navigate = useNavigate();
	const [searchParams] = useSearchParams();
	const goToEditPage = () => {
		navigate(
			`/matches/${props.match.id}/maps/${props.mapIndex}/edit` +
				(typeof searchParams.secret === 'string' ? `?secret=${searchParams.secret}` : '')
		);
	};
	const switchTeamInternals = () => {
		patchMatchMap({
			_switchTeamInternals: true,
		}).catch((err: unknown) => setGlobalErrorMessage(getErrorMessage(err)));
	};
	/** the content is only rendered while the dialog is open, so it loads the current list every time */
	const [isRoundBackupOpen, setIsRoundBackupOpen] = createSignal(false);
	const openRoundBackup = () => {
		setIsRoundBackupOpen(true);
		modalRef?.showModal();
	};

	let modalRef: HTMLDialogElement | undefined;

	const teamSide = (team: TTeamAB): false | TTeamSides => {
		if (props.match.currentMap !== props.mapIndex || props.map.state === 'FINISHED') {
			return false;
		}
		return getCurrentTeamSideAndRoundSwitch(props.map).currentCtTeamAB === team ? 'CT' : 'T';
	};
	const isCurrentMap = () => props.match.currentMap === props.mapIndex;
	/** the map which is played right now (not during the election or after the match) */
	const isPlayedNow = () => isCurrentMap() && props.match.state === 'MATCH_MAP';
	// loading a map or a round backup during the election would break the election
	const canLoadMap = () => props.match.state !== 'ELECTION';
	const teamASide = () => teamSide('TEAM_A');
	const teamBSide = () => teamSide('TEAM_B');

	return (
		<Card
			title={
				<span class="flex items-center gap-2">
					{props.map.name}
					<span class="badge badge-sm badge-ghost font-normal">
						{mapStateLabel(props.map.state)}
					</span>
				</span>
			}
			class="text-center"
			highlight={isPlayedNow()}
			menu={
				<>
					<Show when={isPlayedNow()}>
						<KillFeed matchId={props.match.id} />
					</Show>
					<CardMenu
						show={props.match.isLive}
						entries={[
							[t('Edit Map'), goToEditPage],
							isCurrentMap() &&
								canLoadMap() && [t('load round backup'), openRoundBackup],
							isCurrentMap() &&
								canLoadMap() && [
									t('restart this map'),
									mustConfirm(restartThisMap, () => ({
										title: t('Restart this map?'),
										subject: props.map.name,
										description: (
											<>
												<p>
													{t(
														'The map is loaded again on the game server and starts with the warmup. Its score is reset to 0:0.'
													)}
												</p>
												<p>
													{t(
														'Everything played on this map so far is lost. This cannot be undone.'
													)}
												</p>
											</>
										),
										confirmLabel: t('Restart Map'),
									})),
								],
							!isCurrentMap() &&
								canLoadMap() && [
									t('switch to this map'),
									mustConfirm(loadThisMap, () => ({
										title: t('Switch to this map?'),
										subject: props.map.name,
										description: (
											<>
												<p>
													{t(
														'The game server changes to this map right away. The game currently running on the server is interrupted.'
													)}
												</p>
												<p>
													{t(
														'The score of the current map stays as it is.'
													)}
												</p>
											</>
										),
										confirmLabel: t('Switch Map'),
									})),
								],
							[t('switch team internals'), switchTeamInternals],
						]}
					/>
				</>
			}
		>
			{/* narrow card (phones): one row per team, so long names get the full width instead of
			    breaking after every word; wide card: the names left and right of the score */}
			<div class="@container">
				<div class="space-y-1 @md:hidden">
					<TeamScoreRow
						side={teamASide()}
						name={props.match.teamA.name}
						score={props.map.score.teamA}
					/>
					<TeamScoreRow
						side={teamBSide()}
						name={props.match.teamB.name}
						score={props.map.score.teamB}
					/>
				</div>
				<p class="hidden items-center justify-center space-x-5 @md:flex">
					<span class="flex-1 text-right">
						<Show when={teamASide()}>{(side) => <SideBadge side={side()} />}</Show>{' '}
						{props.match.teamA.name}
					</span>
					<span class="text-center text-2xl font-semibold tabular-nums">
						{props.map.score.teamA}
						{' : '}
						{props.map.score.teamB}
					</span>
					<span class="flex-1 text-left">
						{props.match.teamB.name}{' '}
						<Show when={teamBSide()}>{(side) => <SideBadge side={side()} />}</Show>
					</span>
				</p>
			</div>
			<Show when={hasScoreboard(props.map)}>
				<Show
					when={isCurrentMap()}
					fallback={
						<details class="collapse-arrow border-base-content/10 collapse mt-4 border">
							<summary class="collapse-title text-sm">{t('Scoreboard')}</summary>
							<div class="collapse-content">
								<Scoreboard match={props.match} map={props.map} />
							</div>
						</details>
					}
				>
					<div class="mt-4">
						<Scoreboard match={props.match} map={props.map} />
					</div>
				</Show>
			</Show>
			<Modal ref={modalRef} onClose={() => setIsRoundBackupOpen(false)}>
				<div class="space-y-4 text-left">
					<h3 class="pr-8 text-lg font-semibold">{t('Load Round Backup')}</h3>
					<Show when={isRoundBackupOpen()}>
						<RoundBackups match={props.match} onClose={() => modalRef?.close()} />
					</Show>
				</div>
			</Modal>
		</Card>
	);
};

/** One team with its side and score, for narrow cards. */
const TeamScoreRow: Component<{
	side: TTeamSides | false;
	name: string;
	score: number;
}> = (props) => (
	<div class="flex items-center gap-2 text-left">
		{/* fixed width: both rows have a side or neither, the names stay aligned */}
		<Show when={props.side}>
			{(side) => (
				<span class="w-10 shrink-0">
					<SideBadge side={side()} />
				</span>
			)}
		</Show>
		<span class="min-w-0 flex-1 wrap-break-word">{props.name}</span>
		<span class="text-2xl font-semibold tabular-nums">{props.score}</span>
	</div>
);
