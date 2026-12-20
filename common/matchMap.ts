import { getOtherTeamAB, IMatchMap, TTeamSides } from '.';

/**
 * Returns the starting side the winner of the knife round chose.
 * `null` if the map has no knife round or the winner has not chosen a side yet.
 */
export const getKnifeWinnerSide = (matchMap: IMatchMap): TTeamSides | null => {
	if (!matchMap.knifeForSide || !matchMap.knifeWinner) {
		return null;
	}
	if (
		matchMap.state !== 'IN_PROGRESS' &&
		matchMap.state !== 'PAUSED' &&
		matchMap.state !== 'FINISHED'
	) {
		return null;
	}
	return matchMap.knifeWinner === matchMap.startAsCtTeam ? 'CT' : 'T';
};

export const getCurrentTeamSideAndRoundSwitch = (matchMap: IMatchMap) => {
	const roundsPlayed = matchMap.score.teamA + matchMap.score.teamB;
	const maxRounds = matchMap.maxRounds;
	const overTimeEnabled = matchMap.overTimeEnabled;
	const overTimeMaxRounds = matchMap.overTimeMaxRounds;

	let currentCtTeamAB = matchMap.startAsCtTeam;

	for (let roundCounter = 1; roundCounter <= roundsPlayed; roundCounter++) {
		const isSideSwitchRound = isSideSwitch(
			roundCounter,
			maxRounds,
			overTimeEnabled,
			overTimeMaxRounds
		);
		if (isSideSwitchRound) {
			currentCtTeamAB = getOtherTeamAB(currentCtTeamAB);
		}
	}

	const isSideSwitchNextRound = isSideSwitch(
		roundsPlayed + 1,
		maxRounds,
		overTimeEnabled,
		overTimeMaxRounds
	);

	return {
		currentCtTeamAB: currentCtTeamAB,
		currentTTeamAB: getOtherTeamAB(currentCtTeamAB),
		isSideSwitchNextRound: isSideSwitchNextRound,
	};
};

const isSideSwitch = (
	roundsPlayed: number,
	maxRounds: number,
	overTimeEnabled: boolean,
	overTimeMaxRounds: number
) => {
	const overtimeNumber = getOvertimeNumber(
		roundsPlayed,
		maxRounds,
		overTimeEnabled,
		overTimeMaxRounds
	);
	const otHalftime = maxRounds + (Math.max(1, overtimeNumber) - 0.5) * overTimeMaxRounds;
	return roundsPlayed === maxRounds / 2 || roundsPlayed === Math.floor(otHalftime);
};

const getOvertimeNumber = (
	roundsPlayed: number,
	maxRounds: number,
	overTimeEnabled: boolean,
	overTimeMaxRounds: number
) => {
	if (overTimeMaxRounds <= 0 || !overTimeEnabled) {
		return 0;
	}
	return Math.max(0, Math.ceil((roundsPlayed - maxRounds) / overTimeMaxRounds));
};
