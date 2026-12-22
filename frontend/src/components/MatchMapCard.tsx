import { Component, createSignal, Show } from 'solid-js';
import {
	IMatch,
	IMatchMap,
	IMatchMapUpdateDto,
	IMatchUpdateDto,
	TMatchMapSate,
	TTeamAB,
	TTeamSides,
	getCurrentTeamSideAndRoundSwitch,
	getErrorMessage,
} from '../../../common';
import { createFetcher } from '../utils/fetcher';
import { t } from '../utils/locale';
import { mustConfirm } from '../utils/mustConfirm';
import { Card } from './Card';
import { CardMenu } from './CardMenu';
import { Modal } from './Modal';
import { RoundBackups } from './RoundBackups';
import { Scoreboard } from './Scoreboard';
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
	const changeMapName = () => {
		const response = prompt(t('enter map name'), 'de_anubis');
		if (response) {
			patchMatchMap({
				name: response,
			}).catch((err: unknown) => setGlobalErrorMessage(getErrorMessage(err)));
		}
	};
	const changeMapState = () => {
		const response = prompt(t('enter map state'), 'PENDING');
		if (response) {
			patchMatchMap({
				state: response as TMatchMapSate,
			}).catch((err: unknown) => setGlobalErrorMessage(getErrorMessage(err)));
		}
	};
	const switchTeamInternals = () => {
		patchMatchMap({
			_switchTeamInternals: true,
		}).catch((err: unknown) => setGlobalErrorMessage(getErrorMessage(err)));
	};
	const [roundBackupFiles, setRoundBackupFiles] = createSignal<string[]>();
	const loadRoundBackupFiles = async () => {
		const resp = await fetcher<{ latestFiles: string[]; total: number }>(
			'GET',
			`/api/matches/${props.match.id}/server/round_backups?count=15`
		);
		if (resp) {
			setRoundBackupFiles(resp.latestFiles);
		}
	};
	const openRoundBackup = () => {
		loadRoundBackupFiles().catch((err: unknown) => setGlobalErrorMessage(getErrorMessage(err)));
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
					<span class="badge badge-sm badge-ghost font-normal">{t(props.map.state)}</span>
				</span>
			}
			class="text-center"
			highlight={isPlayedNow()}
			menu={
				<CardMenu
					show={props.match.isLive}
					entries={[
						[t('change map name'), changeMapName],
						[t('change map state'), changeMapState],
						isCurrentMap() && canLoadMap() && [t('load round backup'), openRoundBackup],
						isCurrentMap() &&
							canLoadMap() && [t('restart this map'), mustConfirm(restartThisMap)],
						!isCurrentMap() &&
							canLoadMap() && [t('switch to this map'), mustConfirm(loadThisMap)],
						[t('switch team internals'), switchTeamInternals],
					]}
				/>
			}
		>
			<p class="flex basis-1/3 items-center justify-center space-x-5">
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
			<Show when={props.map.playerStats.length > 0}>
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
			<Modal ref={modalRef} onClose={() => setRoundBackupFiles(undefined)}>
				<h4>{t('Load Round Backup')}</h4>
				<div class="text-left">
					<RoundBackups
						match={props.match}
						onClose={() => modalRef?.close()}
						roundBackupFiles={roundBackupFiles()}
					/>
				</div>
			</Modal>
		</Card>
	);
};
