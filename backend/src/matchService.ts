import { generate as shortUuid } from 'short-uuid';
import { IGameServer, IMatch, IMatchCreateDto } from '../../common';
import { db } from './database';
import * as Events from './events';
import * as Match from './match';
import { saveMatchMapToDb, IDbMatchMap } from './matchMap';
import { savePlayerToDb, IDbMatchPlayer } from './player';
import { saveMatchPlayerStatsToDb, IDbPlayerStats } from './playerEvent';

const matches = new Map<string, Match.Match>();

/**
 * Match ids which are in setup phase right now.
 * We need to accept the log (send 200), but we can just drop it.
 * (Since we do not care about the initial wall of logs after adding a log address.)
 */
const startingMatches = new Set<string>();

const matchesToSave = new Set<string>();

let timeout: NodeJS.Timeout;

export const setup = async () => {
	const matchesFromStorage = getAllMatchesFromDatabase();

	// begin with recent matches so when there are multiple matches
	// with the same game server we recreate the correct (most recent) one
	matchesFromStorage.sort((a, b) => (b.lastSavedAt ?? 0) - (a.lastSavedAt ?? 0));

	for (let i = 0; i < matchesFromStorage.length; i++) {
		const matchData = matchesFromStorage[i]!;
		if (matchData.state !== 'FINISHED' && !matchData.isStopped) {
			try {
				await loadMatchFromStorage(matchData, '(TMT restarted)');
			} catch (err) {
				console.error(`Error creating match ${matchData.id} from storage: ${err}`);
				if (err instanceof Match.GameServerInUseError) {
					matchData.isStopped = true;
					await save(matchData);
				}
			}
		}
	}

	void periodicSaver();
};

const loadMatchFromStorage = async (matchData: IMatch, logMessageSuffix?: string) => {
	try {
		console.info(`Load match ${matchData.id} from storage`);
		startingMatches.add(matchData.id);
		matchData.parseIncomingLogs = false;
		const match = await Match.createFromData(
			matchData,
			`Load match from storage ${logMessageSuffix ?? ''}`.trim()
		);
		match.data.isLive = true;
		matches.set(match.data.id, match);
		await save(match.data);
	} finally {
		startingMatches.delete(matchData.id);
	}
};

export const create = async (dto: IMatchCreateDto) => {
	const id = shortUuid();
	try {
		const logSecret = shortUuid();
		startingMatches.add(id);
		const match = await Match.createNew(dto, id, logSecret);
		match.data.isLive = true;
		matches.set(match.data.id, match);
		await save(match.data);
		Events.onMatchCreate(match);
		return match;
	} catch (err) {
		console.error(`Error creating new match: ${err}`);
		throw err;
	} finally {
		startingMatches.delete(id);
	}
};

const periodicSaver = async () => {
	if (timeout) {
		clearTimeout(timeout);
	}
	const ids = Array.from(matchesToSave.values());
	matchesToSave.clear();
	for (let i = 0; i < ids.length; i++) {
		const id = ids[i]!;
		const match = get(id);
		if (match) {
			try {
				await save(match.data);
			} catch (err) {
				match.log(`Error saving match: ${err}`);
				matchesToSave.add(id);
			}
		}
	}
	timeout = setTimeout(() => {
		void periodicSaver();
	}, 2_000);
};

export const scheduleSave = (match: Match.Match) => {
	matchesToSave.add(match.data.id);
};

export const get = (id: string) => {
	return matches.get(id);
};

export const getAllLive = () => {
	return Array.from(matches.values()).map((match) => match.data);
};

export const getAll = (): IMatch[] => {
	const live = getAllLive();
	const storage = getAllMatchesFromDatabase();
	const notLive = storage.filter((match) => !live.find((m) => match.id === m.id));
	return [...live, ...notLive];
};

export const remove = async (id: string) => {
	const match = matches.get(id);
	if (match) {
		await Match.stop(match);
		match.data.isLive = false;
		matches.delete(id);
		await save(match.data);
		return true;
	} else {
		return false;
	}
};

export const removeStopped = async (id: string) => {
	const matchFromStorage = getMatchFromDatabase(id);
	if (!matchFromStorage) {
		return false;
	}
	matchFromStorage.isStopped = true;
	await save(matchFromStorage);
	return true;
};

export const revive = async (id: string): Promise<'REVIVED' | 'NOT_FOUND' | 'ALREADY_LIVE'> => {
	if (matches.has(id) || startingMatches.has(id)) {
		return 'ALREADY_LIVE';
	}
	const matchFromStorage = getMatchFromDatabase(id);
	if (!matchFromStorage) {
		return 'NOT_FOUND';
	}
	matchFromStorage.isStopped = false;
	await loadMatchFromStorage(matchFromStorage, '(revive)');
	return 'REVIVED';
};

export const save = async (matchData: IMatch) => {
	const previousLastSavedAt = matchData.lastSavedAt;
	matchData.lastSavedAt = Date.now();
	try {
		Match.saveMatchToDb(matchData);
		matchData.players.forEach((player) => savePlayerToDb(matchData.id, player));
		matchData.matchMaps.forEach((matchMap, index) => {
			saveMatchMapToDb(matchData.id, matchMap, index);
			matchMap.playerStats.forEach((playerStats) =>
				saveMatchPlayerStatsToDb(matchData.id, index, playerStats)
			);
		});
	} catch (err) {
		matchData.lastSavedAt = previousLastSavedAt;
		throw err;
	}
};

export const saveAll = async () => {
	const allMatches = Array.from(matches.values());
	for (let i = 0; i < allMatches.length; i++) {
		await save(allMatches[i]!.data);
	}
};

export const isStartingMatch = (id: string) => {
	return startingMatches.has(id);
};

export const hideRconPassword = (match: IMatch, isLoggedIn: boolean): IMatch => {
	return {
		...match,
		gameServer: {
			...match.gameServer,
			rconPassword:
				match.gameServer.hideRconPassword && !isLoggedIn
					? ''
					: match.gameServer.rconPassword,
		},
	};
};

export const getLiveMatchesByGameServer = (gameServer: IGameServer) => {
	return getAllLive().filter(
		(match) =>
			match.gameServer.ip === gameServer.ip && match.gameServer.port === gameServer.port
	);
};

export const getMatchFromDatabase = (id: string): IMatch | undefined => {
	const matchRow = db
		.prepare<{ id: string }, Match.IDbMatch>('SELECT * FROM match WHERE id = :id')
		.get({ id: id });
	if (!matchRow) {
		return undefined;
	}
	const matchMapRows = db
		.prepare<{ matchId: string }, IDbMatchMap>(
			'SELECT * FROM matchMap WHERE matchId = :matchId ORDER BY "index"'
		)
		.all({ matchId: id });
	const matchPlayerRows = db
		.prepare<{ matchId: string }, IDbMatchPlayer>(
			'SELECT * FROM matchPlayer WHERE matchId = :matchId'
		)
		.all({ matchId: id });
	const matchPlayerStats = db
		.prepare<{ matchId: string }, IDbPlayerStats>(
			'SELECT * FROM matchPlayerStats WHERE matchId = :matchId ORDER BY mapIndex'
		)
		.all({ matchId: id });
	return Match.matchFromDb(matchRow, matchMapRows, matchPlayerRows, matchPlayerStats);
};

export const getAllMatchesFromDatabase = () => {
	const matchRows = db.prepare<[], Match.IDbMatch>('SELECT * FROM match').all();
	const matchMapRows = db
		.prepare<[], IDbMatchMap>('SELECT * FROM matchMap ORDER BY "index"')
		.all();
	const matchPlayerRows = db.prepare<[], IDbMatchPlayer>('SELECT * FROM matchPlayer').all();
	const matchPlayerStats = db
		.prepare<[], IDbPlayerStats>('SELECT * FROM matchPlayerStats ORDER BY mapIndex')
		.all();

	const matches: IMatch[] = [];

	for (let i = 0; i < matchRows.length; i++) {
		const matchRow = matchRows[i] as any;
		const match = Match.matchFromDb(
			matchRow,
			matchMapRows.filter((row) => row.matchId === matchRow.id),
			matchPlayerRows.filter((row) => row.matchId === matchRow.id),
			matchPlayerStats.filter((row) => row.matchId === matchRow.id)
		);
		matches.push(match);
	}

	return matches;
};
