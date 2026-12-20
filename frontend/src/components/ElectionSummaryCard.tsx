import { Component, For, Show } from 'solid-js';
import {
	getKnifeWinnerSide,
	IElectionHistoryEntry,
	IMatch,
	IMatchMap,
	TTeamAB,
} from '../../../common';
import { t } from '../utils/locale';
import { Card } from './Card';

/** Shows who picked or banned which map, who chose which side and the results of the knife rounds. */
export const ElectionSummaryCard: Component<{
	match: IMatch;
}> = (props) => {
	const teamName = (team: TTeamAB | null) => {
		switch (team) {
			case 'TEAM_A':
				return props.match.teamA.name;
			case 'TEAM_B':
				return props.match.teamB.name;
			case null:
				return '?';
		}
	};

	const mapStep = (entry: IElectionHistoryEntry) => {
		switch (entry.mapMode) {
			case 'BAN':
				return `${teamName(entry.mapTeam)} ${t('banned')} ${entry.map}`;
			case 'RANDOM_BAN':
				return `${entry.map} ${t('banned at random')}`;
			case 'PICK':
				return `${teamName(entry.mapTeam)} ${t('picked')} ${entry.map}`;
			case 'AGREE':
				return `${t('Both teams agreed on')} ${entry.map}`;
			case 'FIXED':
				return `${t('Fixed map')}: ${entry.map}`;
			case 'RANDOM_PICK':
				return `${t('Random map')}: ${entry.map}`;
		}
	};

	const knifeRound = (matchMap: IMatchMap | undefined) => {
		const winner = matchMap?.knifeWinner ?? null;
		const side = matchMap ? getKnifeWinnerSide(matchMap) : null;
		if (winner && side) {
			return `${teamName(winner)} ${t('won the knife round and chose')} ${side}`;
		}
		if (winner && matchMap?.state === 'AFTER_KNIFE') {
			return `${teamName(winner)} ${t('won the knife round and is choosing a side')}`;
		}
		if (matchMap?.state === 'KNIFE') {
			return t('Knife round in progress');
		}
		return t('Knife round');
	};

	const sideStep = (entry: IElectionHistoryEntry) => {
		switch (entry.sideMode) {
			case 'PICK':
				return `${teamName(entry.sideTeam)} ${t('chose')} ${
					entry.sideTeam === entry.startAsCtTeam ? 'CT' : 'T'
				}`;
			case 'FIXED':
				return `${t('Fixed side')}: ${teamName(entry.startAsCtTeam)} CT`;
			case 'RANDOM':
				return `${t('Random side')}: ${teamName(entry.startAsCtTeam)} CT`;
			case 'KNIFE':
				return knifeRound(
					entry.matchMapIndex === null
						? undefined
						: props.match.matchMaps[entry.matchMapIndex]
				);
			case null:
				return null;
		}
	};

	return (
		<Card class="text-center">
			<h2 class="text-lg font-bold">{t('Election')}</h2>
			<ol class="list-inside list-decimal">
				<For each={props.match.election.history}>
					{(entry) => (
						<li>
							{mapStep(entry)}
							{/* JSX, not a string: Show calls this function only once, side() must stay reactive */}
							<Show when={sideStep(entry)}>{(side) => <> – {side()}</>}</Show>
						</li>
					)}
				</For>
			</ol>
			<Show when={props.match.election.state !== 'FINISHED'}>
				<p>…</p>
			</Show>
		</Card>
	);
};
