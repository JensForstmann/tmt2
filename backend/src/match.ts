import { ValidateError } from '@tsoa/runtime';
import { generate as shortUuid } from 'short-uuid';
import {
	Event,
	IElection,
	IElectionStep,
	IGameServer,
	IMatch,
	IMatchCreateDto,
	IMatchUpdateDto,
	IPlayer,
	ITeam,
	TMatchEndAction,
	TMatchMode,
	TMatchState,
	TTeamAB,
	TTeamString,
	configVarToBoolean,
	configVarToInteger,
	escapeRconSayString,
	escapeRconString,
	getCurrentTeamSideAndRoundSwitch,
	getOtherTeamAB,
	parseConfigVar,
	sleep,
} from '../../common';
import { addChangeListener } from './changeListener';
import * as commands from './commands';
import { COMMIT_SHA, IMAGE_BUILD_TIMESTAMP, TMT_LOG_ADDRESS, VERSION } from './config';
import { db } from './database';
import * as DebugLog from './debugLog';
import * as Election from './election';
import * as Events from './events';
import * as GameServer from './gameServer';
import { getDefined } from './getDefined';
import { HttpError } from './httpError';
import { checkAndNormalizeLogAddress } from './logAddress';
import * as KillFeed from './killFeed';
import * as ManagedGameServers from './managedGameServers';
import * as MatchMap from './matchMap';
import * as MatchService from './matchService';
import * as PhaseTimer from './phaseTimer';
import * as Player from './player';
import * as PlayerEvent from './playerEvent';
import { Rcon } from './rcon-client';
import { Settings } from './settings';
import * as Team from './team';

const SAY_PREFIX = () => GameServer.colors.green + Settings.SAY_PREFIX + GameServer.colors.white;

export interface Match {
	data: IMatch;
	rconConnection?: Rcon;
	periodicJobTimer?: NodeJS.Timeout;
	periodicJobCounter: number;
	logBuffer: {
		line: string;
		/** unix time in milliseconds */
		receivedAt: number;
	}[];
	log: (msg: string) => void;
	/**
	 * Events of a new match, they are saved together with the match after it was created successfully.
	 * If the creation fails they are dropped. Null if the match is already in the database.
	 */
	unsavedEvents: Event[] | null;
	freezePeriodStarted: boolean;
	/** A round backup was loaded, the restored score follows at the start of the freeze time. */
	roundBackupLoaded: boolean;
	/** Team which took a tactical timeout that will start at the next freeze time. */
	pendingTimeout: TTeamAB | null;
	/** Loop mode: the match is about to start again. */
	isRestarting: boolean;
	/**
	 * Increased whenever a map is loaded or the election is restarted.
	 * Steps which were delayed before (see runDelayed) are dropped then.
	 */
	mapRevision: number;
}

export class GameServerInUseError extends HttpError {
	constructor(message: string) {
		super(409, message);
	}
}

/**
 * @throws GameServerInUseError if another live match or match in setup phase uses the game server
 */
const checkGameServerIsNotInUse = (
	gameServer: Pick<IGameServer, 'ip' | 'port'>,
	matchId: string
) => {
	const otherMatchIds = MatchService.getMatchesByGameServer(gameServer, matchId);
	if (otherMatchIds.length > 0) {
		throw new GameServerInUseError('game server already in use by ' + otherMatchIds.join(', '));
	}
};

/**
 * @returns normalized log address of the match or null if TMT_LOG_ADDRESS is used
 * @throws if the address is invalid or if there is no address at all
 */
const getValidTmtLogAddress = (tmtLogAddress: string | null | undefined): string | null => {
	if (tmtLogAddress) {
		const normalized = checkAndNormalizeLogAddress(tmtLogAddress);
		if (!normalized) {
			throw new HttpError(400, 'invalid tmtLogAddress');
		}
		return normalized;
	}
	if (!TMT_LOG_ADDRESS) {
		throw new HttpError(400, 'tmtLogAddress must be set');
	}
	return null;
};

/** Loads a match which is already in the database and connects to its game server. */
export const createFromData = async (data: IMatch, logMessage: string) => {
	const match = prepare(data, logMessage, false);
	await connectToGameServer(match);
	return match;
};

/**
 * Does everything except connecting to the game server.
 * @param isNew The match is not in the database yet. The caller must save it (and its unsaved events).
 */
const prepare = (data: IMatch, logMessage: string, isNew: boolean) => {
	const match: Match = {
		data: data,
		periodicJobCounter: 0,
		logBuffer: [],
		log: () => {
			// replaced below, because the logger needs the match object
		},
		unsavedEvents: isNew ? [] : null,
		freezePeriodStarted: false,
		roundBackupLoaded: false,
		pendingTimeout: null,
		isRestarting: false,
		mapRevision: 0,
	};
	match.data = addChangeListener(data, createOnDataChangeHandler(match));
	// before the first match.log()
	DebugLog.open(data.id, data.logSecret);
	match.log = createLogger(match);
	match.log(logMessage);

	const tmtLogAddress = getValidTmtLogAddress(match.data.tmtLogAddress);
	if (tmtLogAddress) {
		match.data.tmtLogAddress = tmtLogAddress;
	}

	checkGameServerIsNotInUse(data.gameServer, data.id);
	// right after the check (no await in between), so that no other match can pass the check, too
	MatchService.setGameServerOfStartingMatch(data.id, data.gameServer);

	return match;
};

export const createNew = async (dto: IMatchCreateDto, id: string, logSecret: string) => {
	// check first: throws on an invalid configuration before a managed game server is reserved
	const election = Election.create(dto.mapPool, dto.electionSteps);
	getValidTmtLogAddress(dto.tmtLogAddress);

	const gameServer = dto.gameServer
		? {
				...dto.gameServer,
				hideRconPassword: false,
			}
		: ManagedGameServers.getFree(
				id,
				// e.g. its address was used for a match without a managed game server
				(managedGameServer) =>
					MatchService.getMatchesByGameServer(managedGameServer).length === 0
			);
	if (!gameServer) {
		throw new HttpError(409, 'no free game server available');
	}
	const data: IMatch = {
		...dto,
		gameServer: gameServer,
		id: id,
		passthrough: dto.passthrough ?? null,
		teamA: Team.createFromCreateDto(dto.teamA),
		teamB: Team.createFromCreateDto(dto.teamB),
		state: 'ELECTION',
		logSecret: logSecret,
		parseIncomingLogs: false,
		matchMaps: [],
		currentMap: 0,
		players: [],
		rconCommands: {
			init: dto.rconCommands?.init ?? [],
			knife: dto.rconCommands?.knife ?? [],
			match: dto.rconCommands?.match ?? [],
			end: dto.rconCommands?.end ?? [],
		},
		canClinch: dto.canClinch ?? true,
		matchEndAction: dto.matchEndAction ?? 'NONE',
		election: election,
		isStopped: false,
		tmtSecret: shortUuid(),
		serverPassword: '',
		tvPort: null,
		tvPassword: null,
		tvDelay: null,
		tvPort1: null,
		tvPassword1: null,
		tvDelay1: null,
		tmtLogAddress: dto.tmtLogAddress ?? null,
		createdAt: Date.now(),
		lastSavedAt: null,
		webhookUrl: dto.webhookUrl ?? null,
		webhookHeaders: dto.webhookHeaders ?? {},
		mode: dto.mode ?? 'SINGLE',
		needsAttentionSince: null,
		isLive: false,
	};
	let match: Match | undefined;
	try {
		match = prepare(data, 'Create new match', true);
		try {
			await connectToGameServer(match);
		} catch (err) {
			if (!dto.gameServer) {
				// only here: the game server is not to blame for any other error
				const { ip, port } = gameServer;
				ManagedGameServers.update({ ip, port, canBeUsed: false });
			}
			throw err;
		}
		saveNewMatch(match);
		return match;
	} catch (err) {
		// also stops everything which is still running for this match, e.g. delayed steps
		data.isStopped = true;
		if (match) {
			// still connected if the match could not be saved
			clearTimeout(match.periodicJobTimer);
			await GameServer.disconnect(match);
		}
		if (!dto.gameServer) {
			ManagedGameServers.free(gameServer, id);
		}
		throw err;
	}
};

/** Saves the match and the events which happened during its creation. */
const saveNewMatch = (match: Match) => {
	db.transaction(() => {
		MatchService.save(match.data);
		match.unsavedEvents?.forEach(Events.saveEventToDb);
	})();
	match.unsavedEvents = null;
};

const createLogger = (match: Match) => (msg: string) => {
	const ds = new Date().toISOString();
	msg = GameServer.removeColors(msg);
	console.info(`${ds} [${match.data.id}] ${msg}`);
	DebugLog.writeMatchMessage(match.data.id, msg);
	Events.onLog(match, msg);
};

const createOnDataChangeHandler = (match: Match) => (path: (string | number)[], value: unknown) => {
	Events.onMatchUpdate(match, path, value);
};

const connectToGameServer = async (match: Match): Promise<void> => {
	const addr = `${match.data.gameServer.ip}:${match.data.gameServer.port}`;
	match.log(`Connect rcon ${addr}`);
	const gameServer = await GameServer.create(match.data.gameServer, match.log);
	const previous = match.rconConnection;
	match.rconConnection = gameServer;
	previous?.end().catch(() => {
		// ignore error, the old connection might already be closed
	});
	match.log(`Connect rcon successful ${addr}`);
	try {
		await setup(match);
		await init(match);
		await ensureLogAddressIsRegistered(match);
		// after the rcon init commands, because they might change the passwords and the CSTV settings
		await getServerData(match);
		if (!gameServer.authenticated) {
			throw new Error('Rcon connection lost during setup');
		}
	} catch (err) {
		gameServer.end().catch(() => {
			// ignore error, the connection might already be closed
		});
		throw err;
	}
	// Register the handler only after a successful setup. Otherwise closing a failed connection
	// would trigger another reconnect in addition to the error handling of the caller.
	gameServer.on('end', () => {
		void onRconConnectionEnd(match, addr);
	});
	resetPeriodicJobTimer(match);
};

const init = async (match: Match) => {
	const aliasKey = 'TMT_MATCH_ID';
	const aliasResponse = await execRcon(match, 'alias');
	if (aliasResponse === null) {
		// do not assume a server restart, because that would reload the map of a running match
		throw new Error('Cannot read alias to check if the game server was restarted');
	}
	const aliasMatchId = aliasResponse
		.trim()
		.split('\n')
		.map((line) => line.trim())
		.find((line) => line.startsWith(`${aliasKey} : `))
		?.substring(aliasKey.length + 3); // 3 for " : "
	if (aliasMatchId !== match.data.id) {
		// server was restarted or TMT was never connected before
		await execRcon(match, `alias ${aliasKey} ${match.data.id}`);
		await execRconCommands(match, 'init');

		// if match is already in progress (server crashed) -> load match map
		const currentMatchMap = getCurrentMatchMap(match);
		if (currentMatchMap) {
			match.log(
				`Match is already in progress (assume server crash): load match map ${currentMatchMap.name}`
			);
			await MatchMap.loadMap(match, currentMatchMap, true);
		}
	} else {
		// e.g. TMT was restarted: the settings might have been changed in the meantime, refresh them
		// right away (and not only with the next periodic job) before more rounds are played
		const currentMatchMap = getCurrentMatchMap(match);
		if (currentMatchMap?.state === 'IN_PROGRESS' || currentMatchMap?.state === 'PAUSED') {
			await MatchMap.refreshOvertimeAndMaxRoundsSettings(match, currentMatchMap);
		}
	}
};

const onRconConnectionEnd = async (match: Match, addr: string) => {
	match.log(`Rcon connection lost: ${addr}`);

	match.data.players.forEach((player) => (player.online = false)); // assume server restart or server change
	MatchService.scheduleSave(match);

	await sleep(10000);
	while (!match.data.isStopped) {
		try {
			await connectToGameServer(match);
			return;
		} catch (err) {
			match.log(`Reconnect rcon failed ${addr}: ${String(err)}`);
		}
		await sleep(10000);
	}
};

/**
 * Executed every time after the connection to the game server is established.
 */
const setup = async (match: Match) => {
	// TMT does not need any special log settings to work. Only 'log on' must be executed.
	// If more is needed (in the future): mp_logdetail, mp_logdetail_items, mp_logmoney

	match.log('Setup match...');

	await setTeamNames(match);

	await execRcon(match, 'log on');
	await execRcon(match, 'mp_logdetail 3'); // Logs attacks (0=off, 1=enemy, 2=teammate, 3=both).
	await execRcon(match, 'mp_logdetail_items true'); // Logs a line any time a player acquires or loses an item. (Not correct: Losing an item gives no log.)
	await execRcon(match, 'mp_logmoney true'); // Enables money logging.
	await execRcon(match, 'mp_warmuptime 600');
	await execRcon(match, 'mp_warmup_pausetimer 1');
	await execRcon(match, 'mp_autokick 0');
	await execRcon(match, `mp_backup_round_file "round_backup_${match.data.id}"`);
	await execRcon(match, 'mp_backup_restore_load_autopause 1');
	await execRcon(match, 'mp_backup_round_auto 1');
	await execRcon(
		match,
		'mp_backup_round_file_pattern "%prefix%_%date%_%time%_%map%_round%round%_score_%score1%_%score2%.txt"'
	);

	match.log('Setup finished');
};

const getLogBaseUrl = (match: Match): string => {
	if (match.data.tmtLogAddress) {
		return match.data.tmtLogAddress;
	}
	if (TMT_LOG_ADDRESS) {
		return TMT_LOG_ADDRESS;
	}
	throw new Error('tmtLogAddress must be set'); // already checked when the match is created
};

const ensureLogAddressIsRegistered = async (match: Match) => {
	const logAddress = `${getLogBaseUrl(match)}/api/matches/${match.data.id}/server/log/${match.data.logSecret}`;

	const logAddressList = await execRcon(match, 'logaddress_list_http');
	if (logAddressList === null) {
		return;
	}

	const existing = logAddressList
		.trim()
		.split('\n')
		.map((line) => line.trim())
		.find((line) => line.startsWith(logAddress));

	if (!existing) {
		match.data.parseIncomingLogs = false;
		MatchService.scheduleSave(match);
		match.log('Register log address');
		await execRcon(match, 'logaddress_delall_http');
		await execRcon(match, `logaddress_add_http "${escapeRconString(logAddress)}"`);
	}

	// delay parsing of incoming log lines (because we don't care about the initial big batch)
	sleep(2000)
		.then(async () => {
			if (match.data.isStopped) {
				// e.g. the connection was lost in the meantime and the match could not be created
				return;
			}
			if (!match.data.parseIncomingLogs) {
				match.log('Enable parsing of incoming log');
				match.data.parseIncomingLogs = true;
				MatchService.scheduleSave(match);
				await say(match, 'TMT IS ONLINE');
				if (match.data.state === 'ELECTION') {
					await Election.auto(match);
				}
			}
		})
		.catch((err: unknown) => {
			match.log(`Error in delayed registerLogAddress: ${String(err)}`);
		});
};

/**
 * Runs the step after the delay, but does not wait for it: the log of the game server (chat
 * commands, player stats, ...) must still be processed in the meantime. Errors are logged.
 * The step is dropped if the match was stopped, a map was loaded or the election was restarted in
 * the meantime (see `mapRevision`).
 */
export const runDelayed = (
	match: Match,
	delayInMs: number,
	description: string,
	step: () => Promise<void>
) => {
	const mapRevision = match.mapRevision;
	sleep(delayInMs)
		.then(async () => {
			if (match.data.isStopped || match.mapRevision !== mapRevision) {
				match.log(`Drop delayed ${description}: the match was changed in the meantime`);
				return;
			}
			await step();
		})
		.catch((err: unknown) => {
			match.log(`Error in delayed ${description}: ${String(err)}`);
		});
};

export const execRcon = async (match: Match, command: string) => {
	return await GameServer.exec(match, command);
};

export const execManyRcon = async (match: Match, commands: string[]) => {
	const responses = [];
	for (const command of commands) {
		responses.push(await execRcon(match, command));
	}
	return responses;
};

export const execRconCommands = async (match: Match, key: keyof IMatch['rconCommands']) => {
	match.log(`Execute rcon commands (${key})`);
	const currentMatchMap = getCurrentMatchMap(match);
	const mapName = currentMatchMap ? MatchMap.parseMapParts(currentMatchMap.name).external : '';
	const mapNumber = currentMatchMap ? (match.data.currentMap + 1).toString() : '';
	const commands = match.data.rconCommands[key].map((command) =>
		command
			.replaceAll('%TMT_TEAM_A_NAME%', escapeRconString(match.data.teamA.name))
			.replaceAll('%TMT_TEAM_B_NAME%', escapeRconString(match.data.teamB.name))
			.replaceAll('%TMT_MAP_NAME%', escapeRconString(mapName))
			.replaceAll('%TMT_MAP_NUMBER%', mapNumber)
	);
	await execManyRcon(match, commands);
};

export const say = async (match: Match, message: string) => {
	message = escapeRconSayString(SAY_PREFIX() + message);
	await execRcon(match, `say ${message}`);
};

/**
 * Reads a config var from the game server.
 *
 * @returns null if the rcon command failed or the response does not contain the config var, empty string if the config var is empty
 */
export const getConfigVar = async (match: Match, configVar: string): Promise<string | null> => {
	const response = await execRcon(match, configVar);
	return response === null ? null : parseConfigVar(configVar, response);
};

export const resetPeriodicJobTimer = (match: Match) => {
	if (match.periodicJobTimer) {
		clearTimeout(match.periodicJobTimer);
	}

	match.periodicJobTimer = match.data.isStopped
		? undefined
		: setTimeout(() => {
				periodicJob(match).catch((err: unknown) => {
					match.log(`Error in periodicJob: ${String(err)}`);
				});
			}, Settings.PERIODIC_JOB_FREQUENCY);
};

const periodicJob = async (match: Match) => {
	resetPeriodicJobTimer(match);
	match.periodicJobCounter = match.periodicJobCounter + 1;

	await ensureLogAddressIsRegistered(match);

	await getServerData(match);

	switch (match.data.state) {
		case 'ELECTION':
			await Election.periodicJob(match);
			break;
		case 'MATCH_MAP': {
			const matchMap = getCurrentMatchMap(match);
			if (matchMap) {
				await MatchMap.periodicJob(match, matchMap);
			}
			break;
		}
		case 'FINISHED':
			await say(match, 'MATCH IS FINISHED');
			break;
	}
};

/**
 * Reads the server password and the CSTV connection info from the game server.
 * If a rcon command fails, the previous values are kept.
 */
const getServerData = async (match: Match) => {
	const sv_password = await getConfigVar(match, 'sv_password');
	if (sv_password !== null && sv_password !== match.data.serverPassword) {
		match.log('Server password updated');
		match.data.serverPassword = sv_password;
	}

	await getTvData(match, '', 'tvPort', 'tvPassword', 'tvDelay');
	await getTvData(match, '1', 'tvPort1', 'tvPassword1', 'tvDelay1');
};

const getTvData = async (
	match: Match,
	suffix: '' | '1',
	portKey: 'tvPort' | 'tvPort1',
	passwordKey: 'tvPassword' | 'tvPassword1',
	delayKey: 'tvDelay' | 'tvDelay1'
) => {
	const tv_enable = await getConfigVar(match, `tv_enable${suffix}`);
	const isEnabled = tv_enable === null ? null : configVarToBoolean(tv_enable);
	if (isEnabled === null) {
		// rcon failed or response is not a boolean
		return;
	}

	let port: number | null = null;
	let password: string | null = null;
	let delay: number | null = null;
	if (isEnabled) {
		const tv_port = await getConfigVar(match, `tv_port${suffix}`);
		const tv_password = await getConfigVar(match, `tv_password${suffix}`);
		const tv_delay = await getConfigVar(match, `tv_delay${suffix}`);
		if (tv_port === null || tv_password === null || tv_delay === null) {
			return;
		}
		port = configVarToInteger(tv_port);
		password = tv_password;
		delay = configVarToInteger(tv_delay);
		// skip the update if not all values could be extracted
		if (port === null || delay === null) {
			return;
		}
	}

	// only assign changed values to not emit unnecessary match updates
	if (match.data[portKey] !== port) {
		match.data[portKey] = port;
	}
	if (match.data[passwordKey] !== password) {
		match.data[passwordKey] = password;
	}
	if (match.data[delayKey] !== delay) {
		match.data[delayKey] = delay;
	}
};

export const getCurrentMatchMap = (match: Match) => {
	if (match.data.state === 'MATCH_MAP') {
		return match.data.matchMaps[match.data.currentMap];
	}
	return undefined;
};

export const getTeamByAB = (match: Match, teamAB: TTeamAB): ITeam => {
	switch (teamAB) {
		case 'TEAM_A':
			return match.data.teamA;
		case 'TEAM_B':
			return match.data.teamB;
	}
};

export const setTeamNames = async (match: Match) => {
	const currentMatchMap = getCurrentMatchMap(match);
	if (currentMatchMap) {
		const team1 = getTeamByAB(match, currentMatchMap.startAsCtTeam);
		const team2 = getTeamByAB(match, getOtherTeamAB(currentMatchMap.startAsCtTeam));
		await execRcon(match, `mp_teamname_1 "${escapeRconString(team1.name)}"`);
		await execRcon(match, `mp_teamname_2 "${escapeRconString(team2.name)}"`);
	} else {
		await execRcon(match, `mp_teamname_1 "${escapeRconString(match.data.teamA.name)}"`);
		await execRcon(match, `mp_teamname_2 "${escapeRconString(match.data.teamB.name)}"`);
	}
};

export const getRoundBackups = async (match: Match, count = 5) => {
	const response = await execRcon(match, `mp_backup_restore_list_files ${count}`);
	if (response === null) {
		return { latestFiles: [], total: 0 };
	}
	const lines = response.trim().split('\n');
	const files = lines.filter((line) => line.startsWith(' ')).map((line) => line.trim());
	const summaryPattern = /^(\d+) backup files/;
	const summaryMatch = lines
		.map((line) => summaryPattern.exec(line))
		.find((match) => match !== null);
	const totalFiles = summaryMatch ? parseInt(getDefined(summaryMatch[1])) : 0;
	return {
		latestFiles: files,
		total: isNaN(totalFiles) ? 0 : totalFiles,
	};
};

/**
 * Only round backups of this match can be loaded, see `mp_backup_round_file` in setup().
 * The file name must not contain anything which would end the quoted value or the rcon command,
 * nor a path.
 */
const isValidRoundBackupFile = (match: Match, file: string) => {
	return file.startsWith(`round_backup_${match.data.id}_`) && !/[";\r\n/\\]/.test(file);
};

/**
 * @throws HttpError 400 if the file is not a round backup of this match
 * @throws HttpError 409 during the election
 */
export const loadRoundBackup = async (match: Match, file: string) => {
	if (!isValidRoundBackupFile(match, file)) {
		throw new HttpError(400, 'invalid round backup file');
	}
	if (match.data.state === 'ELECTION') {
		// would end the warmup in which the election takes place and pause a map which is not loaded
		throw new HttpError(409, 'A round backup cannot be loaded during the election.');
	}
	await execRcon(match, 'mp_warmup_end'); // CS2 could be stuck (frozen cam, no timer, no pause indication) if game was currently in warmup
	await execRcon(match, 'mp_backup_restore_load_autopause 1');
	await execRcon(match, 'mp_pause_match'); // mp_backup_restore_load_autopause doesn't work currently in CS2
	await execRconCommands(match, 'match');
	const response = await execRcon(
		match,
		`mp_backup_restore_load_file "${escapeRconString(file)}"`
	);
	if (response === null || response.includes('Failed to load file:')) {
		match.log(`Error loading round backup: ${response ?? 'rcon command failed'}`);
		return false;
	} else {
		match.log(`Load round backup ${file}`);
		const currentMatchMap = getCurrentMatchMap(match);
		if (currentMatchMap) {
			currentMatchMap.state = 'PAUSED';
			currentMatchMap.readyTeams.teamA = false;
			currentMatchMap.readyTeams.teamB = false;
			MatchService.scheduleSave(match);
			// the match rcon commands above might have changed them, e.g. after a restart of the
			// game server (the map is not live, so the settings were not read since then)
			await MatchMap.refreshOvertimeAndMaxRoundsSettings(match, currentMatchMap);
		}
		return true;
	}
};

export const onLog = async (match: Match, body: string) => {
	if (!match.data.parseIncomingLogs) {
		return;
	}

	const lines = body.split('\n');
	const receivedAt = Date.now();
	match.logBuffer.push(...lines.map((line) => ({ line, receivedAt })));

	if (match.logBuffer.length === lines.length) {
		// logBuffer was empty before -> no other onLogLine is in progress right now
		let oldestLine = match.logBuffer[0];
		while (oldestLine) {
			try {
				await onLogLine(match, oldestLine.line, oldestLine.receivedAt);
			} catch (err) {
				match.log(
					`Error processing incoming log line from game server: ${oldestLine.line}`
				);
				match.log(`Failed line: ${oldestLine.line}`);
				match.log(`Message: ${String(err)}`);
			}
			match.logBuffer.splice(0, 1);
			oldestLine = match.logBuffer[0];
		}
	}
};

const onLogLine = async (match: Match, line: string, receivedAt: number) => {
	if (!line) {
		return;
	}

	try {
		//09/14/2020 - 15:11:58.307 - "PlayerName<2><[U:1:12345678]><TERRORIST>" say "Hello World"
		// console.debug('line:', line);
		const dateTimePattern = /^\d\d\/\d\d\/\d\d\d\d - \d\d:\d\d:\d\d\.\d\d\d - /;

		const consolePattern = /"Console<0>" (.*)$/;
		const consoleMatch = new RegExp(dateTimePattern.source + consolePattern.source).exec(line);
		if (consoleMatch) {
			const remainingLine = getDefined(consoleMatch[1]);
			onConsoleLogLine(match, remainingLine);
			return;
		}

		const rconPattern = /rcon from "(.*?)": (.*)$/;
		const rconMatch = new RegExp(dateTimePattern.source + rconPattern.source).exec(line);
		if (rconMatch) {
			return;
		}

		// "Mae<9><BOT><CT>" [622 2164 -97] killed "Nickname<0><[U:1:12345678]><TERRORIST>" [1287 2165 1] with "hkp2000"
		// "Nickname<0><[U:1:12345678]><TERRORIST>" say "Hello there"
		// "Nickname<0><[U:1:12345678]>" switched from team <CT> to <TERRORIST>
		const playerPattern =
			/"(.*?)<(\d+)><(.*?)>(?:<(|Unassigned|CT|TERRORIST|Spectator)>)?" (.*)$/;
		const playerMatch = new RegExp(dateTimePattern.source + playerPattern.source).exec(line);
		if (playerMatch) {
			const name = getDefined(playerMatch[1]);
			const ingamePlayerId = getDefined(playerMatch[2]);
			const steamId = getDefined(playerMatch[3]);
			const teamString = (playerMatch[4] ?? '') as TTeamString; // playerMatch[4] may be undefined
			const remainingLine = getDefined(playerMatch[5]);
			await onPlayerLogLine(
				match,
				name,
				ingamePlayerId,
				steamId,
				teamString,
				remainingLine,
				receivedAt
			);
			return;
		}

		// "fields" : "             accountid,   team,  money,  kills, deaths,assists,    dmg, ...
		// "player_0" : "            17041626,      3,   7700,      9,      2,      0, 990.00, ...
		// part of the round stats (JSON) at every start of the freeze time
		// (There is no "money change" if a player gets the start money, e.g. after a restart.)
		const roundStatsPlayerPattern = /"player_\d+" : " *(\d+), *\d+, *(\d+),/;
		const roundStatsPlayerMatch = new RegExp(
			dateTimePattern.source + roundStatsPlayerPattern.source
		).exec(line);
		if (roundStatsPlayerMatch) {
			const accountId = getDefined(roundStatsPlayerMatch[1]);
			if (accountId !== '0') {
				// 0: bot
				const steamId64 = Player.getSteamID64(`[U:1:${accountId}]`);
				const playerStats = getCurrentMatchMap(match)?.playerStats.find(
					(ps) => ps.steamId64 === steamId64
				);
				if (playerStats) {
					playerStats.money = parseInt(getDefined(roundStatsPlayerMatch[2]));
					MatchService.scheduleSave(match);
				}
			}
			return;
		}

		// Game Over: competitive  de_overpass score 13:0 after 3 min
		// Game Over: scrimcomp2v2  de_overpass score 9:0 after 3 min
		// Game Over: competitive mg_active fy_pool_day score 0:13 after 4 min
		const mapEndPattern = /Game Over: .*? score (\d+):(\d+)/;
		const mapEndMatch = new RegExp(dateTimePattern.source + mapEndPattern.source).exec(line);
		if (mapEndMatch) {
			await onMapEnd(match);
			return;
		}

		// comes even if mp_freezetime = 0
		// comes when match is paused or round backup is loaded
		// Starting Freeze period
		const startingFreezeTimePattern = /Starting Freeze period/;
		const startingFreezeTimeMatch = new RegExp(
			dateTimePattern.source + startingFreezeTimePattern.source
		).exec(line);
		if (startingFreezeTimeMatch) {
			match.freezePeriodStarted = true;
			const currentMatchMap = getCurrentMatchMap(match);
			if (currentMatchMap) {
				currentMatchMap.playerStats.forEach((ps) => {
					const player = match.data.players.find((p) => p.steamId64 === ps.steamId64);
					ps.state = !player ? null : player.online ? 'ALIVE' : 'DISCONNECTED';
					ps.health = 100;
				});
			}
			return;
		}

		// MatchStatus: Score: 0:0 on map "de_nuke" RoundsPlayed: -1
		// MatchStatus: Score: 0:0 on map "de_nuke" RoundsPlayed: 0
		// MatchStatus: Score: 3:2 on map "de_nuke" RoundsPlayed: 5
		// comes twice:
		// 1. at round end (time is up, bomb exploded, bomb defused, team dead) (after 'World triggered "Round_End"')
		// 2. at freeze time start (but after 'Starting Freeze period')
		const matchStatusPattern =
			/MatchStatus: Score: (\d+):(\d+) on map "(.*)" RoundsPlayed: (-?\d+)/;
		const matchStatusMatch = new RegExp(
			dateTimePattern.source + matchStatusPattern.source
		).exec(line);
		if (matchStatusMatch) {
			const score1 = Number.parseInt(getDefined(matchStatusMatch[1]));
			const score2 = Number.parseInt(getDefined(matchStatusMatch[2]));
			const roundsPlayed = Number.parseInt(getDefined(matchStatusMatch[4]));
			if (score1 + score2 === roundsPlayed) {
				// ignore "RoundsPlayed: -1" matches
				const currentMatchMap = getCurrentMatchMap(match);
				if (currentMatchMap) {
					if (match.freezePeriodStarted) {
						currentMatchMap.currentRoundNumber = roundsPlayed;
						if (match.roundBackupLoaded) {
							match.roundBackupLoaded = false;
							MatchMap.restoreScore(currentMatchMap, score1, score2);
						}
					}
					// Update player stats at end of round AND at freeze time start.
					// So the end-of-map player stats are correct (there is no freeze time atfer the last round).
					currentMatchMap.playerStats.forEach((ps) => {
						const player = match.data.players.find((p) => p.steamId64 === ps.steamId64);
						ps.side = player?.side ?? null;
						ps.averageDamagePerRound = PlayerEvent.getAverageDamagePerRound(
							ps.damage,
							roundsPlayed
						);
					});
					MatchService.scheduleSave(match);
					if (match.freezePeriodStarted) {
						await PhaseTimer.onFreezeTimeStart(
							match,
							currentMatchMap,
							roundsPlayed,
							receivedAt
						);
					}
				}
			}
			if (match.freezePeriodStarted) {
				match.freezePeriodStarted = false;
			}
		}

		// World triggered "Round_Start"
		// end of freezetime, players can move
		const roundStartPattern = /World triggered "Round_Start"/;
		const roundStartMatch = new RegExp(dateTimePattern.source + roundStartPattern.source).exec(
			line
		);
		if (roundStartMatch) {
			const currentMatchMap = getCurrentMatchMap(match);
			if (currentMatchMap && currentMatchMap.currentRoundNumber !== null) {
				currentMatchMap.lastRoundStart = Date.now();
				const tables = [
					'matchPlayerEventAttack',
					'matchPlayerEventKill',
					'matchPlayerEventSuicide',
					'matchPlayerEventAssist',
					'matchPlayerEventBlind',
				];
				let deletedRows = 0;
				const params = {
					matchId: match.data.id,
					mapIndex: match.data.currentMap,
					roundNumber: currentMatchMap.currentRoundNumber,
				};
				tables.forEach((table) => {
					const result = db
						.prepare(
							`DELETE FROM ${table} WHERE matchId = :matchId AND mapIndex = :mapIndex AND roundNumber >= :roundNumber`
						)
						.run(params);
					deletedRows += result.changes;
				});
				if (deletedRows > 0) {
					const result = db
						.prepare(
							'DELETE FROM matchPlayerEventRound WHERE matchId = :matchId AND mapIndex = :mapIndex AND roundNumber >= :roundNumber'
						)
						.run(params);
					deletedRows += result.changes;
					match.log(
						`Deleted ${deletedRows} old player events from database. Assuming round backup was loaded. Recalculate player stats.`
					);
					PlayerEvent.recalculatePlayerStats(match, currentMatchMap);
				}
			}
			if (currentMatchMap) {
				await PhaseTimer.onRoundStart(match, currentMatchMap, receivedAt);
			}
		}

		// World triggered "Round_End"
		// comes after the line with the winning team (see below), which is missing if it's a draw
		const worldRoundEndPattern = /World triggered "Round_End"/;
		const worldRoundEndMatch = new RegExp(
			dateTimePattern.source + worldRoundEndPattern.source
		).exec(line);
		if (worldRoundEndMatch) {
			const currentMatchMap = getCurrentMatchMap(match);
			if (currentMatchMap) {
				PhaseTimer.onRoundEnd(currentMatchMap, receivedAt);
			}
			return;
		}

		// comes directly after mp_backup_restore_load_file
		// World triggered "Match_Reloaded" on "de_dust2"
		const matchReloadedPattern = /World triggered "Match_Reloaded"/;
		const matchReloadedMatch = new RegExp(
			dateTimePattern.source + matchReloadedPattern.source
		).exec(line);
		if (matchReloadedMatch) {
			match.roundBackupLoaded = true;
			KillFeed.onRoundBackupLoaded(match);
			return;
		}

		// Team "CT" triggered "SFUI_Notice_Target_Saved" (CT "1") (T "1")
		// Team "CT" triggered "SFUI_Notice_Bomb_Defused" (CT "2") (T "8")
		// Team "TERRORIST" triggered "SFUI_Notice_Target_Bombed" (CT "8") (T "11")
		// Team "TERRORIST" triggered "SFUI_Notice_Terrorists_Win" (CT "8") (T "12")
		// Team "CT" triggered "SFUI_Notice_CTs_Win" (CT "3") (T "8")
		const roundEndPattern =
			/Team "(CT|TERRORIST)" triggered "([a-zA-Z_]+)" \(CT "(\d+)"\) \(T "(\d+)"\)/;
		const roundEndMatch = new RegExp(dateTimePattern.source + roundEndPattern.source).exec(
			line
		);
		if (roundEndMatch) {
			const winningTeam = getDefined(roundEndMatch[1]);
			const ctScore = parseInt(getDefined(roundEndMatch[3]));
			const tScore = parseInt(getDefined(roundEndMatch[4]));
			const currentMatchMap = getCurrentMatchMap(match);
			if (currentMatchMap) {
				PhaseTimer.onRoundEnd(
					currentMatchMap,
					receivedAt,
					winningTeam === 'CT' ? 'CT' : 'T',
					roundEndMatch[2]
				);
				await MatchMap.onRoundEnd(
					match,
					currentMatchMap,
					ctScore,
					tScore,
					winningTeam === 'CT' ? 'CT' : 'T'
				);
			}
			return;
		}

		// World triggered "Match_Start" on "de_dust2"
		const matchStartPattern = /World triggered "Match_Start" on .*/;
		const matchStartMatch = new RegExp(dateTimePattern.source + matchStartPattern.source).exec(
			line
		);
		if (matchStartMatch) {
			return;
		}

		// Match pause is enabled - TimeOutCTs
		// Match pause is enabled - TimeOutTs
		const tacticalTimeoutPattern = /Match pause is enabled - TimeOut(CT|T)s/;
		const tacticalTimeoutMatch = new RegExp(
			dateTimePattern.source + tacticalTimeoutPattern.source
		).exec(line);
		if (tacticalTimeoutMatch) {
			const side = tacticalTimeoutMatch[1] === 'CT' ? 'CT' : 'T';
			const currentMatchMap = getCurrentMatchMap(match);
			if (currentMatchMap) {
				await PhaseTimer.onTacticalTimeout(match, currentMatchMap, side, receivedAt);
			}
			return;
		}

		// Match pause is disabled - mp_unpause_match
		// Match pause is disabled - TimeOutCTs
		// Match pause is disabled - TimeOutTs
		const matchPauseDisabledPattern = /Match pause is disabled.*/;
		const matchPauseDisabledMatch = new RegExp(
			dateTimePattern.source + matchPauseDisabledPattern.source
		).exec(line);
		if (matchPauseDisabledMatch) {
			// Workaround: Match map being in wrong (paused) state when ingame vote for tactical timeout is used together with TMT's `.pause` command.
			const currentMatchMap = getCurrentMatchMap(match);
			if (currentMatchMap?.state === 'PAUSED') {
				currentMatchMap.readyTeams.teamA = false;
				currentMatchMap.readyTeams.teamB = false;
				currentMatchMap.state = 'IN_PROGRESS';
				MatchService.scheduleSave(match);
			}
			if (currentMatchMap) {
				await PhaseTimer.onPauseEnd(match, currentMatchMap, receivedAt);
			}
			return;
		}

		// Molotov projectile spawned at -1280.607178 -1253.184326 -298.145630, velocity -621.257690 263.833771 -7.461185
	} catch (err) {
		match.log(`Error in onLogLine: ${String(err)}`);
	}
};

const onConsoleLogLine = (match: Match, remainingLine: string) => {
	const sayMatch = /^say(_team)? "(.*)"$/.exec(remainingLine);
	if (sayMatch) {
		const message = getDefined(sayMatch[2]);
		onConsoleSay(match, message);
	}
};

const updatePlayerSide = (
	match: Match,
	player: IPlayer,
	toTeam: TTeamString,
	log = false,
	force = false
) => {
	if (toTeam === '' && !force) {
		// some log lines does not contain the correct team string although player is assigned
		return;
	}
	const side = Player.getSideFromTeamString(toTeam);
	if (player.side !== side) {
		if (log) {
			match.log(
				`Player ${player.steamId64} (${player.name}) changed side from '${
					player.side ?? ''
				}' to '${side ?? ''}' (based on event other than "switch team")`
			);
		}
		player.side = side;
		MatchService.scheduleSave(match);
	}
};

export const getOrCreatePlayer = (
	match: Match,
	name: string,
	steamId: string,
	teamString: TTeamString
): IPlayer => {
	const isBot = steamId === 'BOT';
	const steamId64 = Player.toSteamId64(name, steamId);
	let player = match.data.players.find((p) => p.steamId64 === steamId64);
	if (player) {
		if (player.name !== name) {
			match.log(`Player ${player.steamId64} (${player.name}) renamed to: ${name}`);
			player.name = name;
			MatchService.scheduleSave(match);
		}
		return player;
	}

	match.data.players.push({
		name: name,
		steamId64: steamId64,
		team: Player.getForcedTeam(match, steamId64),
		side: Player.getSideFromTeamString(teamString),
		online: true,
		isBot: isBot,
	});

	// return object from match.data to access it via ProxyHandler (changeListener)
	player = getDefined(match.data.players[match.data.players.length - 1]);

	// not only scheduled: events of the player (e.g. kills) are saved immediately, too
	Player.savePlayerToDb(match.data.id, player);

	match.log(`Player ${player.steamId64} (${name}) created`);
	MatchService.scheduleSave(match);
	return player;
};

const onPlayerLogLine = async (
	match: Match,
	name: string,
	ingamePlayerId: string,
	steamId: string,
	teamString: TTeamString,
	remainingLine: string,
	receivedAt: number
) => {
	const player = getOrCreatePlayer(match, name, steamId, teamString);

	if (player.online !== true && !remainingLine.includes('committed suicide with "world"')) {
		// "committed suicide" log line comes after "disconnected" log line
		player.online = true;
		MatchService.scheduleSave(match);
	}

	//switched from team <CT> to <TERRORIST>
	const switchTeamMatch =
		/^switched from team <(|Unassigned|CT|TERRORIST|Spectator)> to <(|Unassigned|CT|TERRORIST|Spectator)>/.exec(
			remainingLine
		);
	if (switchTeamMatch) {
		const fromTeam = switchTeamMatch[1] as TTeamString;
		const toTeam = switchTeamMatch[2] as TTeamString;
		match.log(
			`Player ${player.steamId64} (${player.name}) changed side from '${fromTeam}' to '${toTeam}'`
		);
		updatePlayerSide(match, player, toTeam, false, true);
		const currentMatchMap = getCurrentMatchMap(match);
		if (currentMatchMap) {
			MatchMap.getOrCreatePlayerStats(match, currentMatchMap, player).side = player.side;
		}
		teamString = toTeam;
		await checkPlayerTeamAssignment(match, player, teamString);
		return;
	}

	updatePlayerSide(match, player, teamString, true); // update player side in case no "switched from team" log line was received

	//connected, address "127.0.0.1:56202"
	const connectMatch = /^connected/.exec(remainingLine);
	if (connectMatch) {
		match.log(`Player ${player.steamId64} (${player.name}) connected`);
		player.online = true;
		MatchService.scheduleSave(match);
		return;
	}

	//disconnected (reason "Disconnect")
	const disconnectMatch = /^disconnected/.exec(remainingLine);
	if (disconnectMatch) {
		match.log(`Player ${player.steamId64} (${player.name}) disconnected`);
		player.online = false;
		MatchService.scheduleSave(match);

		const currentMatchMap = getCurrentMatchMap(match);
		if (currentMatchMap) {
			MatchMap.getOrCreatePlayerStats(match, currentMatchMap, player).state = 'DISCONNECTED';
		}

		// a finished match starts again after the match end delay anyway (see onMatchEnd)
		if (match.data.mode === 'LOOP' && match.data.state !== 'FINISHED') {
			const players = await GameServer.getPlayers(match);
			// null = rcon failed, it is unknown if the server is empty
			if (players?.length === 0) {
				loopMatch(match);
			}
		}
		return;
	}

	//say "Hello World"
	const sayMatch = /^say(_team)? "(.*)"$/.exec(remainingLine);
	if (sayMatch) {
		const isTeamChat = sayMatch[1] === '_team';
		const message = getDefined(sayMatch[2]);
		await onPlayerSay(match, player, message, isTeamChat, teamString);
		return;
	}

	KillFeed.onPlayerLogLine(
		match,
		name,
		steamId,
		teamString,
		player.online === true,
		remainingLine
	);
	await PlayerEvent.onPlayerLogLine(match, player, remainingLine, receivedAt);
};

const onPlayerSay = async (
	match: Match,
	player: IPlayer,
	message: string,
	isTeamChat: boolean,
	teamString: TTeamString
) => {
	message = message.trim();

	Events.onPlayerSay(match, player, message, isTeamChat, teamString);

	if (Settings.COMMAND_PREFIXES.includes(message.charAt(0))) {
		message = message.substring(1);
		const parts = message.split(' ').filter((str) => str.length > 0);
		const commandString = parts.shift()?.toLowerCase();
		if (commandString) {
			const command = commands.getInternalCommandByUserCommand(commandString);
			if (command) {
				await commands.onCommand({
					command: command,
					match: match,
					parameters: parts,
					player: player,
					teamString: teamString,
				});
				await commands.onCommand({
					command: '*',
					match: match,
					parameters: parts,
					player: player,
					teamString: teamString,
				});
			} else {
				await say(match, `COMMAND UNKNOWN`);
			}
		}
	}
};

const onConsoleSay = (match: Match, message: string) => {
	message = message.trim();
	if (!message.startsWith(SAY_PREFIX())) {
		message = GameServer.removeColors(message);
		Events.onConsoleSay(match, message);
	}
};

export const registerCommandHandlers = () => {
	commands.registerHandler('ADMIN', onAdminCommand);
	commands.registerHandler('TEAM', onTeamCommand);
	commands.registerHandler('VERSION', onVersionCommand);
	commands.registerHandler('*', onEveryCommand);
};

const onAdminCommand: commands.CommandHandler = async (e) => {
	if (e.match.data.needsAttentionSince !== null) {
		await say(e.match, 'ADMIN WAS ALREADY NOTIFIED');
	} else {
		e.match.data.needsAttentionSince = Date.now();
		Events.onNeedsAttention(e.match, e.player);
		MatchService.scheduleSave(e.match);
		await say(e.match, `${GameServer.colors.red}ADMIN NOTIFIED`);
	}

	const currentMatchMap = getCurrentMatchMap(e.match);
	if (currentMatchMap && currentMatchMap.state !== 'PAUSED') {
		await say(e.match, `YOU CAN ${commands.formatFirstIngameCommand('PAUSE')} IF NEEDED	`);
	}
};

const onVersionCommand: commands.CommandHandler = async (e) => {
	await say(
		e.match,
		`TMT: version ${VERSION ?? 'unknown'}, commit ${COMMIT_SHA ?? 'unknown'}, build timestamp ${IMAGE_BUILD_TIMESTAMP ?? 'unknown'}`
	);
};

const onEveryCommand: commands.CommandHandler = async (e) => {
	await checkPlayerTeamAssignment(e.match, e.player, e.teamString);
};

const checkPlayerTeamAssignment = async (
	match: Match,
	player: IPlayer,
	teamString: TTeamString
) => {
	if (!player.team) {
		return;
	}
	const currentMatchMap = getCurrentMatchMap(match);
	const currentCtTeamAB = currentMatchMap
		? getCurrentTeamSideAndRoundSwitch(currentMatchMap).currentCtTeamAB
		: 'TEAM_A';
	const currentTTeamAB = getOtherTeamAB(currentCtTeamAB);
	if (
		(teamString === 'TERRORIST' && player.team !== currentTTeamAB) ||
		(teamString === 'CT' && player.team !== currentCtTeamAB)
	) {
		await sayWrongTeamOrSide(match, player, teamString, player.team);
	}
};

export const sayNotAssigned = async (match: Match, player: IPlayer) => {
	await say(match, `PLAYER ${escapeRconString(player.name)} NOT ASSIGNED!`);
	await say(
		match,
		`TYPE ${commands.formatFirstIngameCommand('TEAM', 'a')} TO JOIN ${escapeRconString(
			match.data.teamA.name
		)}`
	);
	await say(
		match,
		`TYPE ${commands.formatFirstIngameCommand('TEAM', 'b')} TO JOIN ${escapeRconString(
			match.data.teamB.name
		)}`
	);
};

const sayWrongTeamOrSide = async (
	match: Match,
	player: IPlayer,
	currentSite: 'CT' | 'TERRORIST',
	currentTeamAB: TTeamAB
) => {
	const currentMatchMap = getCurrentMatchMap(match);
	const mms = currentMatchMap?.state;
	if (
		match.data.state !== 'ELECTION' &&
		mms !== 'WARMUP' &&
		mms !== 'KNIFE' &&
		mms !== 'AFTER_KNIFE'
	) {
		return;
	}

	const currentTeam = getTeamByAB(match, currentTeamAB);
	const otherTeam = getTeamByAB(match, getOtherTeamAB(currentTeamAB));
	await say(
		match,
		`PLAYER ${GameServer.colors.lightRed}${escapeRconString(player.name)}${
			GameServer.colors.white
		} IS REGISTERED FOR ${escapeRconString(
			currentTeam.name
		)} BUT CURRENTLY IN ${currentSite} (${escapeRconString(otherTeam.name)})`
	);
	await say(
		match,
		`CHECK SCOREBOARD AND CHANGE TEAM OR TYPE ${commands.formatFirstIngameCommand(
			'TEAM',
			currentTeamAB === 'TEAM_A' ? 'b' : 'a'
		)} TO CHANGE REGISTRATION`
	);
};

export const sayWhatTeamToJoin = async (match: Match) => {
	const currentMatchMap = getCurrentMatchMap(match);
	const currentCtTeamAB = currentMatchMap
		? getCurrentTeamSideAndRoundSwitch(currentMatchMap).currentCtTeamAB
		: 'TEAM_A';
	if (currentCtTeamAB === 'TEAM_A') {
		await say(
			match,
			`${escapeRconString(
				match.data.teamA.name
			)} MUST JOIN CT AND TYPE ${commands.formatFirstIngameCommand('TEAM', 'a')}`
		);
		await say(
			match,
			`${escapeRconString(
				match.data.teamB.name
			)} MUST JOIN T AND TYPE ${commands.formatFirstIngameCommand('TEAM', 'b')}`
		);
	} else {
		await say(
			match,
			`${escapeRconString(
				match.data.teamB.name
			)} MUST JOIN CT AND TYPE ${commands.formatFirstIngameCommand('TEAM', 'b')}`
		);
		await say(
			match,
			`${escapeRconString(
				match.data.teamA.name
			)} MUST JOIN T AND TYPE ${commands.formatFirstIngameCommand('TEAM', 'a')}`
		);
	}
};

const onTeamCommand: commands.CommandHandler = async ({ match, player, parameters }) => {
	const firstParameter = parameters[0]?.toUpperCase();
	if (firstParameter === 'A' || firstParameter === 'B') {
		const forcedTeam = Player.getForcedTeam(match, player.steamId64);
		const wantedTeam: TTeamAB = firstParameter === 'A' ? 'TEAM_A' : 'TEAM_B';
		if (forcedTeam && forcedTeam !== wantedTeam) {
			await say(match, `PLAYER ${escapeRconString(player.name)} CANNOT CHANGE THEIR TEAM`);
			return;
		}
		player.team = wantedTeam;
		MatchService.scheduleSave(match);
		const team = getTeamByAB(match, player.team);
		await say(
			match,
			`PLAYER ${escapeRconString(player.name)} JOINED TEAM ${escapeRconString(team.name)}`
		);
		match.log(`Player ${player.name} joined team ${player.team} (${team.name})`);
	} else {
		const playerTeam = player.team;
		if (playerTeam) {
			await say(
				match,
				`PLAYER ${escapeRconString(player.name)} IS IN TEAM ${playerTeam === 'TEAM_A' ? 'A' : 'B'}: ${escapeRconString(
					playerTeam === 'TEAM_A' ? match.data.teamA.name : match.data.teamB.name
				)}`
			);
		} else {
			await say(match, `PLAYER ${escapeRconString(player.name)} HAS NO TEAM`);
		}
	}
};

const onMapEnd = async (match: Match) => {
	if (match.data.state !== 'MATCH_MAP') {
		return;
	}

	const currentMatchMap = getCurrentMatchMap(match);
	if (!currentMatchMap) {
		return;
	}
	if (currentMatchMap.state !== 'IN_PROGRESS' && currentMatchMap.state !== 'PAUSED') {
		return;
	}
	await MatchMap.onMapEnd(match, currentMatchMap);
	if (isMatchEnd(match)) {
		match.log('Match finished');
		await onMatchEnd(match);
	} else {
		match.data.currentMap++;
		MatchService.scheduleSave(match);
		const nextMap = getCurrentMatchMap(match);
		if (nextMap) {
			await MatchMap.loadMap(match, nextMap);
		} else {
			match.log('No more maps to play, finish match');
			await onMatchEnd(match);
		}
	}
};

const isMatchEnd = (match: Match) => {
	if (match.data.matchMaps.length === 0) {
		// no map is elected yet
		return false;
	}

	if (match.data.canClinch) {
		const wonMapsTeamA = getTeamWins(match, 'TEAM_A');
		const wonMapsTeamB = getTeamWins(match, 'TEAM_B');
		if (match.data.matchMaps.length / 2 < Math.max(wonMapsTeamA, wonMapsTeamB)) {
			return true;
		}
	}

	return match.data.matchMaps.every((matchMap) => matchMap.state === 'FINISHED');
};

const getTeamWins = (match: Match, teamAB: TTeamAB) => {
	if (teamAB === 'TEAM_A') {
		return (
			match.data.teamA.advantage +
			match.data.matchMaps.reduce(
				(pv: number, cv) =>
					pv + (cv.state === 'FINISHED' && MatchMap.getWinner(cv) === 'TEAM_A' ? 1 : 0),
				0
			)
		);
	} else {
		return (
			match.data.teamB.advantage +
			match.data.matchMaps.reduce(
				(pv: number, cv) =>
					pv + (cv.state === 'FINISHED' && MatchMap.getWinner(cv) === 'TEAM_B' ? 1 : 0),
				0
			)
		);
	}
};

const onMatchEnd = async (match: Match) => {
	if (match.data.state !== 'FINISHED') {
		match.data.state = 'FINISHED';
		MatchService.scheduleSave(match);
		const wonMapsTeamA = getTeamWins(match, 'TEAM_A');
		const wonMapsTeamB = getTeamWins(match, 'TEAM_B');
		Events.onMatchEnd(match, wonMapsTeamA, wonMapsTeamB);

		await say(match, 'MATCH IS FINISHED');

		const seconds = Math.round(Settings.MATCH_END_ACTION_DELAY / 1000);
		const delayInSeconds = Math.max(seconds, await getMapEndDelayInSeconds(match, seconds));

		// tell players what will happen next
		switch (match.data.matchEndAction) {
			case 'KICK_ALL':
				await say(match, `IN ${delayInSeconds} SECONDS ALL PLAYERS GET KICKED`);
				break;
			case 'QUIT_SERVER':
				await say(match, `IN ${delayInSeconds} SECONDS THE SERVER SHUTS DOWN`);
				break;
		}

		runDelayed(match, delayInSeconds * 1000, 'match end', async () => {
			if (match.data.state !== 'FINISHED') {
				// e.g. its state was changed via the HTTP API in the meantime
				match.log('Match is no longer finished, skip the match end actions');
				return;
			}

			switch (match.data.matchEndAction) {
				case 'KICK_ALL':
					await GameServer.kickAll(match);
					break;
				case 'QUIT_SERVER':
					await execRcon(match, 'quit');
					break;
			}

			if (match.data.mode === 'LOOP') {
				loopMatch(match);
			} else {
				await MatchService.remove(match.data.id); // this will call Match.stop()
			}
		});
	}
};

export const stop = async (match: Match) => {
	match.log(`Stop match`);
	match.data.isStopped = true;
	MatchService.scheduleSave(match);
	if (match.periodicJobTimer) {
		clearTimeout(match.periodicJobTimer);
	}
	await execRconCommands(match, 'end').catch((err: unknown) => {
		match.log(`Error executing match end rcon commands: ${String(err)}`);
	});
	await say(match, `TMT IS OFFLINE`).catch(() => {
		// ignore error, the match is stopped anyway
	});
	await GameServer.disconnect(match);
	ManagedGameServers.free(match.data.gameServer, match.data.id);
	Events.onMatchStop(match);
};

export const onElectionFinished = async (match: Match) => {
	const result = match.data.matchMaps
		.map((matchMap) => {
			const side = matchMap.knifeForSide
				? '(Knife)'
				: `(CT: ${getTeamByAB(match, matchMap.startAsCtTeam).name}, T: ${
						getTeamByAB(match, getOtherTeamAB(matchMap.startAsCtTeam)).name
					})`;
			return `${matchMap.name} ${side}`;
		})
		.join(', ');
	match.log(`Election finished, result: ${result}`);
	Events.onElectionEnd(match);
	match.data.state = 'MATCH_MAP';
	// save right away: player events can only be saved if their map is in the database
	MatchService.save(match.data);
	const currentMatchMap = getCurrentMatchMap(match);
	if (currentMatchMap) {
		await MatchMap.loadMap(match, currentMatchMap);
	}
};

const loopMatch = (match: Match) => {
	if (match.isRestarting) {
		// e.g. if multiple players leave at the same time
		return;
	}
	match.isRestarting = true;
	match.log('Loop mode is set, restart match');
	// delay, because there might still be events left which would add players again
	sleep(1000)
		.then(async () => {
			if (match.data.isStopped) {
				return;
			}
			if (match.data.mode !== 'LOOP') {
				// changed in the meantime: a finished match is stopped like in the SINGLE mode
				match.log('Loop mode is no longer set, do not restart match');
				if (match.data.state === 'FINISHED') {
					await MatchService.remove(match.data.id); // this will call Match.stop()
				}
				return;
			}
			match.log('Clear player list & player stats');
			match.data.players = [];
			Player.deletePlayersFromDb(match.data.id);
			// also removes the maps including their player stats
			await Election.restart(match);
		})
		.catch((err: unknown) => {
			match.log(`Error restarting match: ${String(err)}`);
		})
		.finally(() => {
			match.isRestarting = false;
		});
};

/**
 * Returns the number of seconds it should delay actions after a map ends (before changelevel or match end actions)
 * @param match Match
 * @param fallback
 */
export const getMapEndDelayInSeconds = async (match: Match, fallback: number): Promise<number> => {
	const value = await getConfigVar(match, 'mp_match_restart_delay');
	if (value === null) {
		return fallback;
	}
	const delayInSeconds = configVarToInteger(value);
	if (delayInSeconds === null) {
		match.log(`Config var mp_match_restart_delay cannot be parsed to number: ${value}`);
		return fallback;
	}
	return delayInSeconds === 0 ? fallback : delayInSeconds;
};

export const update = async (match: Match, dto: IMatchUpdateDto) => {
	// checked before anything is changed, so a rejected request changes nothing
	/** null if the map is not switched */
	const nextMapIndex =
		typeof dto.currentMap === 'number' && dto.currentMap !== match.data.currentMap
			? dto.currentMap
			: null;
	if (nextMapIndex !== null && !match.data.matchMaps[nextMapIndex]) {
		throw new ValidateError(
			{
				currentMap: {
					message: 'invalid number',
				},
			},
			'invalid currentMap'
		);
	}
	if (nextMapIndex !== null && match.data.state === 'ELECTION') {
		// loading a map would end the election
		throw new HttpError(409, 'The map cannot be switched during the election.');
	}
	if (dto.gameServer) {
		// checked again right before the switch, the game server could be taken in the meantime
		checkGameServerIsNotInUse(dto.gameServer, match.data.id);
	}

	if (dto.state) {
		match.data.state = dto.state;
	}

	if (dto.mapPool) {
		match.data.mapPool = dto.mapPool;
	}

	if (dto.teamA) {
		match.data.teamA = Team.createFromCreateDto(dto.teamA);
	}

	if (dto.teamB) {
		match.data.teamB = Team.createFromCreateDto(dto.teamB);
	}

	if (dto.teamA || dto.teamB) {
		Player.forcePlayerIntoTeams(match);
		await setTeamNames(match);
	}

	if (dto.electionSteps) {
		Election.checkValidConfiguration(match.data.mapPool, dto.electionSteps);
		match.data.electionSteps = dto.electionSteps;
	}

	if (dto.gameServer) {
		// no await between this check and the switch, so that no other match can take it
		checkGameServerIsNotInUse(dto.gameServer, match.data.id);
		ManagedGameServers.free(match.data.gameServer, match.data.id);
		const gameServer: IGameServer = {
			...dto.gameServer,
			hideRconPassword: match.data.gameServer.hideRconPassword,
		};
		match.data.gameServer = gameServer;
		match.rconConnection?.end().catch((err: unknown) => {
			match.log(`Error end rcon connection ${String(err)}`);
		});
		// onRconConnectionEnd will handle automatic reconnect to the (new) game server
	}

	if (dto.passthrough !== undefined) {
		match.data.passthrough = dto.passthrough;
	}

	if (dto.webhookUrl !== undefined) {
		match.data.webhookUrl = dto.webhookUrl;
	}

	if (dto.webhookHeaders) {
		match.data.webhookHeaders = dto.webhookHeaders;
	}

	if (dto.logSecret) {
		const previous = match.data.logSecret;
		match.data.logSecret = dto.logSecret;
		try {
			await ensureLogAddressIsRegistered(match);
		} catch (err) {
			match.data.logSecret = previous;
			throw err;
		}
	}

	if (dto.tmtLogAddress) {
		const addr = checkAndNormalizeLogAddress(dto.tmtLogAddress);
		if (!addr) {
			throw new ValidateError(
				{
					tmtLogAddress: {
						message: 'invalid url',
					},
				},
				'invalid tmtLogAddress'
			);
		}
		match.data.tmtLogAddress = addr;
		await ensureLogAddressIsRegistered(match);
	}

	if (nextMapIndex !== null) {
		// the index was checked at the start
		const nextMap = getDefined(match.data.matchMaps[nextMapIndex]);
		match.data.currentMap = nextMapIndex;
		await MatchMap.loadMap(match, nextMap, true);
	}

	if (dto.rconCommands?.init) {
		match.data.rconCommands.init = dto.rconCommands.init;
	}

	if (dto.rconCommands?.knife) {
		match.data.rconCommands.knife = dto.rconCommands.knife;
	}

	if (dto.rconCommands?.match) {
		match.data.rconCommands.match = dto.rconCommands.match;
	}

	if (dto.rconCommands?.end) {
		match.data.rconCommands.end = dto.rconCommands.end;
	}

	if (dto.matchEndAction) {
		match.data.matchEndAction = dto.matchEndAction;
	}

	if (dto.mode) {
		match.data.mode = dto.mode;
	}

	if (dto.needsAttentionSince !== undefined) {
		const isNew = match.data.needsAttentionSince === null && dto.needsAttentionSince !== null;
		match.data.needsAttentionSince = dto.needsAttentionSince;
		if (isNew) {
			Events.onNeedsAttention(match, null);
		}
	}

	if (dto._restartElection) {
		await Election.restart(match);
	}

	if (dto._execRconCommandsInit) {
		await execRconCommands(match, 'init');
	}

	if (dto._execRconCommandsKnife) {
		await execRconCommands(match, 'knife');
	}

	if (dto._execRconCommandsMatch) {
		await execRconCommands(match, 'match');
	}

	if (dto._execRconCommandsEnd) {
		await execRconCommands(match, 'end');
	}

	if (typeof dto.canClinch === 'boolean') {
		match.data.canClinch = dto.canClinch;
		// only while maps are played: during the election not all maps are known yet
		if (match.data.state === 'MATCH_MAP' && isMatchEnd(match)) {
			onMatchEnd(match).catch((err: unknown) => {
				match.log(`Error in onMatchEnd: ${String(err)}`);
			});
		}
	}
};

export interface IDbMatch {
	id: string;
	state: string;
	passthrough: string | null;
	mapPool: string;
	teamAPassthrough: string | null;
	teamAName: string;
	teamAAdvantage: number;
	teamAPlayerSteamIds64: string;
	teamBPassthrough: string | null;
	teamBName: string;
	teamBAdvantage: number;
	teamBPlayerSteamIds64: string;
	electionSteps: string;
	/** JSON of IElection, null for matches saved before migration 002 */
	election: string | null;
	gameServerIp: string;
	gameServerPort: number;
	gameServerRconPassword: string;
	gameServerHideRconPassword: number;
	logSecret: string;
	currentMap: number;
	webhookUrl: string | null;
	webhookHeaders: string;
	rconCommandsInit: string;
	rconCommandsKnife: string;
	rconCommandsMatch: string;
	rconCommandsEnd: string;
	canClinch: number;
	matchEndAction: string;
	tmtSecret: string;
	isStopped: number;
	tmtLogAddress: string | null;
	createdAt: number;
	lastSavedAt: number;
	mode: string;
	needsAttentionSince: number | null;
}

const matchToDb = (match: IMatch): IDbMatch => {
	return {
		id: match.id,
		state: match.state,
		passthrough: match.passthrough,
		mapPool: JSON.stringify(match.mapPool),
		teamAPassthrough: match.teamA.passthrough,
		teamAName: match.teamA.name,
		teamAAdvantage: match.teamA.advantage,
		teamAPlayerSteamIds64: JSON.stringify(match.teamA.playerSteamIds64),
		teamBPassthrough: match.teamB.passthrough,
		teamBName: match.teamB.name,
		teamBAdvantage: match.teamB.advantage,
		teamBPlayerSteamIds64: JSON.stringify(match.teamB.playerSteamIds64),
		electionSteps: JSON.stringify(match.electionSteps),
		election: JSON.stringify(match.election),
		gameServerIp: match.gameServer.ip,
		gameServerPort: match.gameServer.port,
		gameServerRconPassword: match.gameServer.rconPassword,
		gameServerHideRconPassword: match.gameServer.hideRconPassword ? 1 : 0,
		logSecret: match.logSecret,
		currentMap: match.currentMap,
		webhookUrl: match.webhookUrl,
		webhookHeaders: JSON.stringify(match.webhookHeaders),
		rconCommandsInit: JSON.stringify(match.rconCommands.init),
		rconCommandsKnife: JSON.stringify(match.rconCommands.knife),
		rconCommandsMatch: JSON.stringify(match.rconCommands.match),
		rconCommandsEnd: JSON.stringify(match.rconCommands.end),
		canClinch: match.canClinch ? 1 : 0,
		matchEndAction: match.matchEndAction,
		tmtSecret: match.tmtSecret,
		isStopped: match.isStopped ? 1 : 0,
		tmtLogAddress: match.tmtLogAddress,
		createdAt: match.createdAt,
		lastSavedAt: match.lastSavedAt ?? Date.now(),
		mode: match.mode,
		needsAttentionSince: match.needsAttentionSince,
	};
};

export const matchFromDb = (
	dbMatch: IDbMatch,
	dbMatchMaps: MatchMap.IDbMatchMap[],
	dbMatchPlayers: Player.IDbMatchPlayer[],
	dbMatchPlayerStats: PlayerEvent.IDbPlayerStats[]
): IMatch => {
	const mapPool = JSON.parse(dbMatch.mapPool) as string[];
	const electionSteps = JSON.parse(dbMatch.electionSteps) as IElectionStep[];
	const state = dbMatch.state as TMatchState;
	let matchMaps = dbMatchMaps.map((dbMatchMap) =>
		MatchMap.matchMapFromDb(
			dbMatchMap,
			dbMatchPlayerStats.filter((x) => x.mapIndex === dbMatchMap.index)
		)
	);
	let election: IElection;
	if (dbMatch.election !== null) {
		const dbElection = JSON.parse(dbMatch.election) as Omit<IElection, 'history'> &
			Partial<Pick<IElection, 'history'>>;
		// saved before the history was added
		election = { ...dbElection, history: dbElection.history ?? [] };
	} else {
		// saved before the election state was persisted (migration 002)
		election = Election.createWithoutCheck(mapPool);
		if (state === 'ELECTION') {
			// progress is unknown: restart the election cleanly instead of
			// keeping already elected maps next to a fresh election
			matchMaps = [];
		} else {
			election.state = 'FINISHED';
		}
	}
	return {
		id: dbMatch.id,
		state: state,
		passthrough: dbMatch.passthrough,
		mapPool: mapPool,
		teamA: {
			passthrough: dbMatch.teamAPassthrough,
			name: dbMatch.teamAName,
			advantage: dbMatch.teamAAdvantage,
			playerSteamIds64: JSON.parse(dbMatch.teamAPlayerSteamIds64) as string[],
		},
		teamB: {
			passthrough: dbMatch.teamBPassthrough,
			name: dbMatch.teamBName,
			advantage: dbMatch.teamBAdvantage,
			playerSteamIds64: JSON.parse(dbMatch.teamBPlayerSteamIds64) as string[],
		},
		parseIncomingLogs: false,
		matchMaps: matchMaps,
		players: dbMatchPlayers.map(Player.matchPlayerFromDb),
		electionSteps: electionSteps,
		election: election,
		gameServer: {
			ip: dbMatch.gameServerIp,
			port: dbMatch.gameServerPort,
			rconPassword: dbMatch.gameServerRconPassword,
			hideRconPassword: !!dbMatch.gameServerHideRconPassword,
		},
		logSecret: dbMatch.logSecret,
		currentMap: dbMatch.currentMap,
		webhookUrl: dbMatch.webhookUrl,
		webhookHeaders: JSON.parse(dbMatch.webhookHeaders) as Record<string, string>,
		rconCommands: {
			init: JSON.parse(dbMatch.rconCommandsInit) as string[],
			knife: JSON.parse(dbMatch.rconCommandsKnife) as string[],
			match: JSON.parse(dbMatch.rconCommandsMatch) as string[],
			end: JSON.parse(dbMatch.rconCommandsEnd) as string[],
		},
		canClinch: !!dbMatch.canClinch,
		matchEndAction: dbMatch.matchEndAction as TMatchEndAction,
		tmtSecret: dbMatch.tmtSecret,
		isStopped: !!dbMatch.isStopped,
		tmtLogAddress: dbMatch.tmtLogAddress,
		createdAt: dbMatch.createdAt,
		mode: dbMatch.mode as TMatchMode,
		serverPassword: '',
		tvPort: null,
		tvPassword: null,
		tvDelay: null,
		tvPort1: null,
		tvPassword1: null,
		tvDelay1: null,
		lastSavedAt: dbMatch.lastSavedAt,
		needsAttentionSince: dbMatch.needsAttentionSince,
		isLive: false,
	};
};

export const saveMatchToDb = (match: IMatch) => {
	db.prepare<IDbMatch>(
		`INSERT INTO match (
				id,
				state,
				passthrough,
				mapPool,
				teamAPassthrough,
				teamAName,
				teamAAdvantage,
				teamAPlayerSteamIds64,
				teamBPassthrough,
				teamBName,
				teamBAdvantage,
				teamBPlayerSteamIds64,
				electionSteps,
				election,
				gameServerIp,
				gameServerPort,
				gameServerRconPassword,
				gameServerHideRconPassword,
				logSecret,
				currentMap,
				webhookUrl,
				webhookHeaders,
				rconCommandsInit,
				rconCommandsKnife,
				rconCommandsMatch,
				rconCommandsEnd,
				canClinch,
				matchEndAction,
				tmtSecret,
				isStopped,
				tmtLogAddress,
				createdAt,
				lastSavedAt,
				mode,
				needsAttentionSince
			) VALUES (
				:id,
				:state,
				:passthrough,
				:mapPool,
				:teamAPassthrough,
				:teamAName,
				:teamAAdvantage,
				:teamAPlayerSteamIds64,
				:teamBPassthrough,
				:teamBName,
				:teamBAdvantage,
				:teamBPlayerSteamIds64,
				:electionSteps,
				:election,
				:gameServerIp,
				:gameServerPort,
				:gameServerRconPassword,
				:gameServerHideRconPassword,
				:logSecret,
				:currentMap,
				:webhookUrl,
				:webhookHeaders,
				:rconCommandsInit,
				:rconCommandsKnife,
				:rconCommandsMatch,
				:rconCommandsEnd,
				:canClinch,
				:matchEndAction,
				:tmtSecret,
				:isStopped,
				:tmtLogAddress,
				:createdAt,
				:lastSavedAt,
				:mode,
				:needsAttentionSince
			) ON CONFLICT (id) DO UPDATE SET
				state = :state,
				passthrough = :passthrough,
				mapPool = :mapPool,
				teamAPassthrough = :teamAPassthrough,
				teamAName = :teamAName,
				teamAAdvantage = :teamAAdvantage,
				teamAPlayerSteamIds64 = :teamAPlayerSteamIds64,
				teamBPassthrough = :teamBPassthrough,
				teamBName = :teamBName,
				teamBAdvantage = :teamBAdvantage,
				teamBPlayerSteamIds64 = :teamBPlayerSteamIds64,
				electionSteps = :electionSteps,
				election = :election,
				gameServerIp = :gameServerIp,
				gameServerPort = :gameServerPort,
				gameServerRconPassword = :gameServerRconPassword,
				gameServerHideRconPassword = :gameServerHideRconPassword,
				logSecret = :logSecret,
				currentMap = :currentMap,
				webhookUrl = :webhookUrl,
				webhookHeaders = :webhookHeaders,
				rconCommandsInit = :rconCommandsInit,
				rconCommandsKnife = :rconCommandsKnife,
				rconCommandsMatch = :rconCommandsMatch,
				rconCommandsEnd = :rconCommandsEnd,
				canClinch = :canClinch,
				matchEndAction = :matchEndAction,
				tmtSecret = :tmtSecret,
				isStopped = :isStopped,
				tmtLogAddress = :tmtLogAddress,
				createdAt = :createdAt,
				lastSavedAt = :lastSavedAt,
				mode = :mode,
				needsAttentionSince = :needsAttentionSince
			WHERE id = :id
			`
	).run(matchToDb(match));
};
