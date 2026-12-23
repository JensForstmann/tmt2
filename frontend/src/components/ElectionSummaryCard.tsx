import { Component, For, Index, Show } from 'solid-js';
import {
	getKnifeWinnerSide,
	IElectionHistoryEntry,
	IElectionStep,
	IElectionStepAdd,
	IMatch,
	IMatchMap,
	isElectionStepAdd,
	TSideFixed,
	TTeamAB,
	TWho,
} from '../../../common';
import { t } from '../utils/locale';
import { Card } from './Card';

/**
 * Shows who picked or banned which map, who chose which side and the results of the knife rounds.
 * While the election runs, it also shows what the election is waiting for and the upcoming steps.
 */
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

	/** Name of the team, or "one team" / "the other team" while it's open which team is X and Y. */
	const whoName = (who: TWho, atStart: boolean) => {
		const team = getTeamOfWho(props.match, who);
		if (team) {
			return teamName(team);
		}
		if (who === 'TEAM_X') {
			return atStart ? t('One team') : t('one team');
		}
		return atStart ? t('The other team') : t('the other team');
	};

	/** What a step will do, for steps that have not started yet. */
	const plannedStep = (step: IElectionStep) => {
		const map = (() => {
			switch (step.map.mode) {
				case 'BAN':
					return `${whoName(step.map.who, true)} ${t('bans a map')}`;
				case 'PICK':
					return `${whoName(step.map.who, true)} ${t('picks a map')}`;
				case 'AGREE':
					return t('Both teams agree on a map');
				case 'FIXED':
					return `${t('Fixed map')}: ${step.map.fixed}`;
				case 'RANDOM_PICK':
					return t('Random map');
				case 'RANDOM_BAN':
					return t('A map is banned at random');
			}
		})();
		if (!isElectionStepAdd(step)) {
			return map;
		}
		return `${map} – ${plannedSide(step.side)}`;
	};

	const plannedSide = (side: IElectionStepAdd['side']) => {
		switch (side.mode) {
			case 'PICK':
				return `${whoName(side.who, false)} ${t('chooses the side')}`;
			case 'FIXED': {
				const [who, ctOrT] = splitSideFixed(side.fixed);
				return `${t('Fixed side')}: ${whoName(who, false)} ${ctOrT}`;
			}
			case 'RANDOM':
				return t('Random side');
			case 'KNIFE':
				return t('Knife round');
		}
	};

	const isRunning = () => props.match.election.state !== 'FINISHED';

	return (
		<Card title={t('Election')} class="text-center">
			{/* all steps: done ones with their results, the current one highlighted, the upcoming ones greyed out */}
			<ol class="list-inside list-decimal">
				<Index each={props.match.electionSteps}>
					{(step, i) => {
						// the entry is missing for elections saved before the history existed
						const entry = () => props.match.election.history.find((e) => e.step === i);
						const isCurrent = () =>
							isRunning() && i === props.match.election.currentStep;
						const isUpcoming = () =>
							isRunning() && i > props.match.election.currentStep;
						return (
							<Show
								when={isCurrent()}
								fallback={
									<li classList={{ 'text-base-content/50': isUpcoming() }}>
										<Show
											when={!isUpcoming() && entry()}
											fallback={plannedStep(step())}
										>
											{(e) => (
												<>
													{mapStep(e())}
													{/* JSX, not a string: Show calls this function only once, side() must stay reactive */}
													<Show when={sideStep(e())}>
														{(side) => <> – {side()}</>}
													</Show>
												</>
											)}
										</Show>
									</li>
								}
							>
								<li class="bg-base-200 rounded-box my-2 space-y-2 px-4 py-3">
									<CurrentStep
										match={props.match}
										step={step()}
										entry={entry()}
										mapStep={mapStep}
										plannedSide={plannedSide}
										teamName={teamName}
									/>
								</li>
							</Show>
						);
					}}
				</Index>
			</ol>
		</Card>
	);
};

/** Team A or B for a `who` of an election step, null while it's open which team is X and Y. */
const getTeamOfWho = (match: IMatch, who: TWho): TTeamAB | null => {
	switch (who) {
		case 'TEAM_A':
			return 'TEAM_A';
		case 'TEAM_B':
			return 'TEAM_B';
		case 'TEAM_X':
			return match.election.teamX;
		case 'TEAM_Y':
			return match.election.teamY;
	}
};

/** e.g. TEAM_X_CT → TEAM_X and CT */
const splitSideFixed = (fixed: TSideFixed): [TWho, 'CT' | 'T'] => {
	const ctOrT = fixed.endsWith('_CT') ? 'CT' : 'T';
	return [fixed.slice(0, fixed.length - ctOrT.length - 1) as TWho, ctOrT];
};

/**
 * What the election waits for: which team has to do what, the votes so far and the remaining
 * maps. The first team to act decides which team is X and which is Y.
 */
const CurrentStep: Component<{
	match: IMatch;
	step: IElectionStep;
	/** set while the side of the step is chosen (the map is already known) */
	entry: IElectionHistoryEntry | undefined;
	mapStep: (entry: IElectionHistoryEntry) => string;
	plannedSide: (side: IElectionStepAdd['side']) => string;
	teamName: (team: TTeamAB | null) => string;
}> = (props) => {
	const election = () => props.match.election;
	const isMapStep = () => election().currentSubStep === 'MAP';
	const team = (who: TWho) => getTeamOfWho(props.match, who);

	const waitingForMap = () => {
		const s = props.step;
		switch (s.map.mode) {
			case 'AGREE':
				return t('Both teams must agree on a map');
			case 'BAN': {
				const who = team(s.map.who);
				return who
					? `${props.teamName(who)} ${t('must ban a map')}`
					: t('Either team can start by banning a map');
			}
			case 'PICK': {
				const who = team(s.map.who);
				return who
					? `${props.teamName(who)} ${t('must pick a map')}`
					: t('Either team can start by picking a map');
			}
			case 'FIXED':
			case 'RANDOM_BAN':
			case 'RANDOM_PICK':
				return t('This step runs automatically');
		}
	};

	const waitingForSide = () => {
		const s = props.step;
		if (!isElectionStepAdd(s) || s.side.mode !== 'PICK') {
			return t('This step runs automatically');
		}
		const who = team(s.side.who);
		return who
			? `${props.teamName(who)} ${t('must choose a side')}`
			: t('Either team can choose a side');
	};

	/** while the map is chosen: how the side will be decided afterwards */
	const sideLater = () =>
		isMapStep() && isElectionStepAdd(props.step) ? props.plannedSide(props.step.side) : null;

	const text = () => {
		if (isMapStep()) {
			return waitingForMap();
		}
		return props.entry
			? `${props.mapStep(props.entry)} – ${waitingForSide()}`
			: waitingForSide();
	};

	const agreeVotes = () =>
		(['TEAM_A', 'TEAM_B'] as const).flatMap((ab) => {
			const map =
				ab === 'TEAM_A' ? election().currentAgree.teamA : election().currentAgree.teamB;
			return map ? [`${props.teamName(ab)} ${t('wants to play')} ${map}`] : [];
		});

	const restartVotes = () =>
		(['TEAM_A', 'TEAM_B'] as const).flatMap((ab) =>
			(ab === 'TEAM_A' ? election().currentRestart.teamA : election().currentRestart.teamB)
				? [`${props.teamName(ab)} ${t('wants to restart the election')}`]
				: []
		);

	return (
		<>
			<span class="font-semibold">{text()}</span>
			<Show when={sideLater()}>{(side) => <> – {side()}</>}</Show>
			<For each={[...agreeVotes(), ...restartVotes()]}>
				{(vote) => <p class="text-base-content/70 text-sm">{vote}</p>}
			</For>
			<Show when={isMapStep() && election().remainingMaps.length > 0}>
				<div class="flex flex-wrap justify-center gap-1 pt-1">
					<For each={election().remainingMaps}>
						{(map) => <span class="badge badge-outline">{map}</span>}
					</For>
				</div>
			</Show>
		</>
	);
};
