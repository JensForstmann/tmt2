import { generate as shortUuid } from 'short-uuid';
import { IGameServer, IMatch, IMatchCreateDto } from '../../common';
import { db, prepareOnce } from './database';
import * as DebugLog from './debugLog';
import * as Events from './events';
import * as ManagedGameServers from './managedGameServers';
import * as Match from './match';
import { saveMatchMapToDb, IDbMatchMap } from './matchMap';
import { savePlayerToDb, IDbMatchPlayer } from './player';
import { saveMatchPlayerStatsToDb, IDbPlayerStats } from './playerEvent';

const matches = new Map<string, Match.Match>();

/**
 * Match ids which are in setup phase right now.
 * We need to accept the log (send 200), but we can just drop it.
 * (Since we do not care about the initial wall of logs after adding a log address.)
 *
 * The value is the game server of the match (null as long as it is not known). It counts as in use
 * (see getMatchesByGameServer). So an entry must only be removed after the match was added to
 * `matches` or its setup failed.
 */
const startingMatches = new Map<string, IGameServer | null>();

/** Unit: ms */
const SAVE_RETRY_DELAY = 2000;

const matchesToSave = new Set<string>();
let isSaveScheduled = false;
let isShuttingDown = false;

/** Not in the database. Or changed by save() itself, which would result in an endless loop. */
const NOT_SAVED: readonly (string | number | undefined)[] = [
	'lastSavedAt',
	'isLive',
	'parseIncomingLogs',
	'serverPassword',
	'tvPort',
	'tvPassword',
	'tvDelay',
	'tvPort1',
	'tvPassword1',
	'tvDelay1',
] satisfies (keyof IMatch)[];

export const setup = async () => {
	const matchesFromStorage = getAllMatchesFromDatabase();

	// must be done before the first await, otherwise there could already be new matches
	ManagedGameServers.freeOrphaned(new Set(matchesFromStorage.map((match) => match.id)));

	// begin with recent matches so when there are multiple matches
	// with the same game server we recreate the correct (most recent) one
	matchesFromStorage.sort((a, b) => (b.lastSavedAt ?? 0) - (a.lastSavedAt ?? 0));

	for (const matchData of matchesFromStorage) {
		if (matchData.state !== 'FINISHED' && !matchData.isStopped) {
			try {
				await loadMatchFromStorage(matchData, '(TMT restarted)');
			} catch (err) {
				console.error(`Error creating match ${matchData.id} from storage: ${String(err)}`);
				if (err instanceof Match.GameServerInUseError) {
					matchData.isStopped = true;
					save(matchData);
				}
			}
		}
	}
};

const loadMatchFromStorage = async (matchData: IMatch, logMessageSuffix?: string) => {
	try {
		console.info(`Load match ${matchData.id} from storage`);
		startingMatches.set(matchData.id, null);
		matchData.parseIncomingLogs = false;
		// not saved before it is loaded: a failed attempt must not change lastSavedAt (see setup)
		const match = await Match.createFromData(
			matchData,
			`Load match from storage ${logMessageSuffix ?? ''}`.trim()
		);
		match.data.isLive = true;
		matches.set(match.data.id, match);
		save(match.data);
	} catch (err) {
		DebugLog.close(matchData.id);
		throw err;
	} finally {
		startingMatches.delete(matchData.id);
	}
};

export const create = async (dto: IMatchCreateDto) => {
	const id = shortUuid();
	try {
		const logSecret = shortUuid();
		startingMatches.set(id, null);
		// the match is only saved if it was created successfully
		const match = await Match.createNew(dto, id, logSecret);
		match.data.isLive = true;
		matches.set(match.data.id, match);
		Events.onMatchCreate(match);
		return match;
	} catch (err) {
		console.error(`Error creating new match: ${String(err)}`);
		DebugLog.close(id);
		throw err;
	} finally {
		startingMatches.delete(id);
	}
};

const saveChangedMatches = () => {
	isSaveScheduled = false;
	if (isShuttingDown) {
		return;
	}
	const ids = Array.from(matchesToSave.values());
	matchesToSave.clear();
	for (const id of ids) {
		const match = get(id);
		if (match) {
			try {
				save(match.data);
			} catch (err) {
				match.log(`Error saving match: ${String(err)}`);
				matchesToSave.add(id);
			}
		}
	}
	if (matchesToSave.size > 0) {
		isSaveScheduled = true;
		setTimeout(saveChangedMatches, SAVE_RETRY_DELAY);
	}
};

/**
 * Called on every change of the data of a match (see changeListener.ts), so nobody has to think of
 * saving it. All changes which are made without an `await` in between are saved together.
 */
export const onDataChange = (matchId: string, path: (string | number)[]) => {
	const isPhaseTimer = path[0] === 'matchMaps' && path[2] === 'phaseTimer';
	if (isShuttingDown || isPhaseTimer || NOT_SAVED.includes(path[0])) {
		return;
	}
	matchesToSave.add(matchId);
	if (!isSaveScheduled) {
		isSaveScheduled = true;
		setImmediate(saveChangedMatches);
	}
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
		save(match.data);
		DebugLog.close(id);
		return true;
	} else {
		return false;
	}
};

export const removeStopped = (id: string) => {
	const matchFromStorage = getMatchFromDatabase(id);
	if (!matchFromStorage) {
		return false;
	}
	matchFromStorage.isStopped = true;
	save(matchFromStorage);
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
	// if it cannot be loaded now, it will be tried again when TMT is restarted
	save(matchFromStorage);
	await loadMatchFromStorage(matchFromStorage, '(revive)');
	return 'REVIVED';
};

/** Saves the match completely or, if there is an error, not at all. */
export const save = (matchData: IMatch) => {
	const previousLastSavedAt = matchData.lastSavedAt;
	matchData.lastSavedAt = Date.now();
	try {
		db.transaction(() => {
			Match.saveMatchToDb(matchData);
			matchData.players.forEach((player) => savePlayerToDb(matchData.id, player));
			matchData.matchMaps.forEach((matchMap, index) => {
				saveMatchMapToDb(matchData.id, matchMap, index);
				matchMap.playerStats.forEach((playerStats) =>
					saveMatchPlayerStatsToDb(matchData.id, index, playerStats)
				);
			});
		})();
	} catch (err) {
		matchData.lastSavedAt = previousLastSavedAt;
		throw err;
	}
};

export const saveAll = () => {
	const allMatches = Array.from(matches.values());
	for (const match of allMatches) {
		save(match.data);
	}
};

/** Saves every live match, a failed save doesn't prevent the others. */
const saveAllLive = () => {
	matchesToSave.clear();
	matches.forEach((match) => {
		try {
			save(match.data);
		} catch (err) {
			match.log(`Error saving match: ${String(err)}`);
		}
	});
};

/**
 * Prepares TMT to exit: saves all matches and tells the players that TMT restarts.
 * Unlike stopping a match, the matches stay as they are, so they are continued after the restart.
 */
export const shutdown = async () => {
	// from now on only saveAllLive() saves, because the database will be closed
	isShuttingDown = true;
	matches.forEach((match) => {
		if (match.periodicJobTimer) {
			clearTimeout(match.periodicJobTimer);
		}
	});

	// first, because Docker kills TMT if it takes too long (e.g. a game server doesn't answer)
	saveAllLive();

	// at the same time, so that one game server which doesn't answer doesn't delay the others
	await Promise.all(
		Array.from(matches.values())
			.filter((match) => !match.data.isStopped && match.data.state !== 'FINISHED')
			.map((match) => Match.say(match, 'TMT IS RESTARTING, THE MATCH CONTINUES'))
	);

	// changes in the meantime, e.g. from log lines which were still processed
	saveAllLive();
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

/**
 * Marks the game server as in use by a match which is in setup phase right now.
 * Must be called right after the check with getMatchesByGameServer (without an `await` in between),
 * otherwise another match could pass the check, too.
 */
export const setGameServerOfStartingMatch = (id: string, gameServer: IGameServer) => {
	if (startingMatches.has(id)) {
		startingMatches.set(id, gameServer);
	}
};

/**
 * Returns the ids of the live matches and the matches in setup phase which use the game server.
 * @param exceptMatchId this match is left out
 */
export const getMatchesByGameServer = (
	gameServer: Pick<IGameServer, 'ip' | 'port'>,
	exceptMatchId?: string
): string[] => {
	const isSameGameServer = (other: Pick<IGameServer, 'ip' | 'port'>) =>
		other.ip === gameServer.ip && other.port === gameServer.port;
	const live = getAllLive()
		.filter((match) => isSameGameServer(match.gameServer))
		.map((match) => match.id);
	const starting = Array.from(startingMatches)
		.filter(
			([, startingGameServer]) => startingGameServer && isSameGameServer(startingGameServer)
		)
		.map(([id]) => id);
	return Array.from(new Set([...live, ...starting])).filter((id) => id !== exceptMatchId);
};

export const getMatchFromDatabase = (id: string): IMatch | undefined => {
	const matchRow = prepareOnce('SELECT * FROM match WHERE id = :id').get({ id: id }) as
		Match.IDbMatch | undefined;
	if (!matchRow) {
		return undefined;
	}
	const matchMapRows = prepareOnce(
		'SELECT * FROM matchMap WHERE matchId = :matchId ORDER BY "index"'
	).all({ matchId: id }) as IDbMatchMap[];
	// ORDER BY rowid: same order as in getAllMatchesFromDatabase, otherwise it's sorted by steam id
	const matchPlayerRows = prepareOnce(
		'SELECT * FROM matchPlayer WHERE matchId = :matchId ORDER BY rowid'
	).all({ matchId: id }) as IDbMatchPlayer[];
	const matchPlayerStats = prepareOnce(
		'SELECT * FROM matchPlayerStats WHERE matchId = :matchId ORDER BY mapIndex, rowid'
	).all({ matchId: id }) as IDbPlayerStats[];
	return Match.matchFromDb(matchRow, matchMapRows, matchPlayerRows, matchPlayerStats);
};

export const getAllMatchesFromDatabase = () => {
	const matchRows = db.prepare<[], Match.IDbMatch>('SELECT * FROM match').all();
	const matchMapRows = db
		.prepare<[], IDbMatchMap>('SELECT * FROM matchMap ORDER BY "index"')
		.all();
	const matchPlayerRows = db
		.prepare<[], IDbMatchPlayer>('SELECT * FROM matchPlayer ORDER BY rowid')
		.all();
	const matchPlayerStats = db
		.prepare<[], IDbPlayerStats>('SELECT * FROM matchPlayerStats ORDER BY mapIndex, rowid')
		.all();

	// only once for all matches: searching the rows of each match gets very slow with many matches
	const mapsByMatch = Map.groupBy(matchMapRows, (row) => row.matchId);
	const playersByMatch = Map.groupBy(matchPlayerRows, (row) => row.matchId);
	const statsByMatch = Map.groupBy(matchPlayerStats, (row) => row.matchId);

	return matchRows.map((matchRow) =>
		Match.matchFromDb(
			matchRow,
			mapsByMatch.get(matchRow.id) ?? [],
			playersByMatch.get(matchRow.id) ?? [],
			statsByMatch.get(matchRow.id) ?? []
		)
	);
};
