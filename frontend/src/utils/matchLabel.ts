import { globalStore } from '../App';

/** Team names of a match ("Team A vs Team B"), its id if the match is not loaded. */
export const getMatchLabel = (matchId: string) => {
	const match = globalStore.matches?.find((m) => m.data.id === matchId)?.data;
	return match ? `${match.teamA.name} vs ${match.teamB.name}` : matchId;
};
