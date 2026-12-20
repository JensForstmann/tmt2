import { SqliteError } from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { db } from '../database';
import { getEnv } from '../env';
import { isMigrationDone, setMigrationDone } from './migrations';

const STORAGE_FOLDER = getEnv('TMT_STORAGE_FOLDER') ?? 'storage';

/** Match map as it was stored in the JSON files. */
interface IJsonMatchMap {
	name: string;
	knifeForSide: boolean;
	startAsCtTeam: string;
	state: string;
	knifeWinner?: string | null;
	readyTeams: { teamA: boolean; teamB: boolean };
	knifeRestart: { teamA: boolean; teamB: boolean };
	score: { teamA: number; teamB: number };
}

/** Player as it was stored in the JSON files. */
interface IJsonPlayer {
	steamId64: string;
	name: string;
	team?: string | null;
	side?: string | null;
	online?: boolean | null;
}

/** Team as it was stored in the JSON files. */
interface IJsonTeam {
	passthrough?: string | null;
	name: string;
	advantage: number;
	playerSteamIds64?: string[] | null;
}

/** Match as it was stored in the JSON files. */
interface IJsonMatch {
	id: string;
	state: string;
	passthrough?: string | null;
	mapPool: string[];
	teamA: IJsonTeam;
	teamB: IJsonTeam;
	electionSteps: unknown[];
	gameServer: {
		ip: string;
		port: number;
		rconPassword: string;
		hideRconPassword?: boolean;
	};
	logSecret: string;
	currentMap: number;
	webhookUrl: string | null;
	webhookHeaders?: Record<string, string> | null;
	rconCommands: { init: string[]; knife: string[]; match: string[]; end: string[] };
	canClinch: boolean;
	matchEndAction: string;
	tmtSecret: string;
	isStopped: boolean;
	tmtLogAddress?: string | null;
	createdAt: number;
	lastSavedAt: number;
	mode: string;
	matchMaps: IJsonMatchMap[];
	players: IJsonPlayer[];
}

/** Event as it was stored in the JSONL files. All other properties depend on the event type. */
interface IJsonEvent {
	timestamp: string;
	matchId: string;
	matchPassthrough: string | null;
	type: string;
}

/** Managed game server as it was stored in the JSON file. */
interface IJsonManagedGameServer {
	ip: string;
	port: number;
	rconPassword: string;
	canBeUsed: boolean;
	usedBy: string | null;
}

export const migration001 = () => {
	if (isMigrationDone(__filename)) {
		return;
	}
	console.info('run migration001');

	fs.mkdirSync(path.join(STORAGE_FOLDER, 'migrated'), { recursive: true });
	migrateMatches();
	migrateManagedGameServer();
	migrateEvents();
	migrateLogs();
	createMatchPlayerEventTables();

	setMigrationDone(__filename);
};

const migrateMatches = () => {
	db.prepare(
		`CREATE TABLE IF NOT EXISTS match (
            id TEXT PRIMARY KEY,
            state TEXT NOT NULL,
            passthrough TEXT,
            mapPool TEXT NOT NULL,
            teamAPassthrough TEXT,
            teamAName TEXT NOT NULL,
            teamAAdvantage INTEGER NOT NULL,
            teamAPlayerSteamIds64 TEXT NOT NULL,
            teamBPassthrough TEXT,
            teamBName TEXT NOT NULL,
            teamBAdvantage INTEGER NOT NULL,
            teamBPlayerSteamIds64 TEXT NOT NULL,
            electionSteps TEXT NOT NULL,
            gameServerIp TEXT NOT NULL,
            gameServerPort INTEGER NOT NULL,
            gameServerRconPassword TEXT NOT NULL,
            gameServerHideRconPassword INTEGER NOT NULL,
            logSecret TEXT NOT NULL,
            currentMap INTEGER NOT NULL,
            webhookUrl TEXT,
            webhookHeaders TEXT NOT NULL,
            rconCommandsInit TEXT NOT NULL,
            rconCommandsKnife TEXT NOT NULL,
            rconCommandsMatch TEXT NOT NULL,
            rconCommandsEnd TEXT NOT NULL,
            canClinch INTEGER NOT NULL,
            matchEndAction TEXT NOT NULL,
            tmtSecret TEXT NOT NULL,
            isStopped INTEGER NOT NULL,
            tmtLogAddress TEXT,
            createdAt INTEGER NOT NULL,
            lastSavedAt INTEGER NOT NULL,
            mode TEXT NOT NULL,
            needsAttentionSince INTEGER
        ) STRICT`
	).run();
	const insertMatchStatement = db.prepare(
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
        )`
	);

	db.prepare(
		`CREATE TABLE IF NOT EXISTS matchMap (
            matchId TEXT NOT NULL,
            "index" INTEGER NOT NULL,
            name TEXT NOT NULL,
            knifeForSide INTEGER NOT NULL,
            startAsCtTeam TEXT NOT NULL,
            state TEXT NOT NULL,
            knifeWinner TEXT,
            readyTeamA INTEGER NOT NULL,
            readyTeamB INTEGER NOT NULL,
            knifeRestartTeamA INTEGER NOT NULL,
            knifeRestartTeamB INTEGER NOT NULL,
            scoreTeamA INTEGER NOT NULL,
            scoreTeamB INTEGER NOT NULL,
            currentRoundNumber INTEGER,
            lastRoundStart INTEGER,
            PRIMARY KEY (matchId, "index")
            FOREIGN KEY (matchId) REFERENCES match (id) ON UPDATE CASCADE ON DELETE CASCADE
        ) STRICT`
	).run();
	const insertMatchMapStatement = db.prepare(
		`INSERT INTO matchMap (
            matchId,
            "index",
            name,
            knifeForSide,
            startAsCtTeam,
            state,
            knifeWinner,
            readyTeamA,
            readyTeamB,
            knifeRestartTeamA,
            knifeRestartTeamB,
            scoreTeamA,
            scoreTeamB,
            currentRoundNumber,
            lastRoundStart
        ) VALUES (
            :matchId,
            :index,
            :name,
            :knifeForSide,
            :startAsCtTeam,
            :state,
            :knifeWinner,
            :readyTeamA,
            :readyTeamB,
            :knifeRestartTeamA,
            :knifeRestartTeamB,
            :scoreTeamA,
            :scoreTeamB,
            :currentRoundNumber,
            :lastRoundStart
        )`
	);

	db.prepare(
		`CREATE TABLE IF NOT EXISTS matchPlayer (
            matchId TEXT NOT NULL,
            steamId64 TEXT NOT NULL,
            name TEXT NOT NULL,
            team TEXT,
            side TEXT,
            online INTEGER,
            isBot INTEGER NOT NULL,
            PRIMARY KEY (matchId, steamId64)
            FOREIGN KEY (matchId) REFERENCES match (id) ON UPDATE CASCADE ON DELETE CASCADE
        ) STRICT`
	).run();
	const insertMatchPlayerStatement = db.prepare(
		`INSERT INTO matchPlayer (
            matchId,
            steamId64,
            name,
            team,
            side,
            online,
            isBot
        ) VALUES (
            :matchId,
            :steamId64,
            :name,
            :team,
            :side,
            :online,
            :isBot
        )`
	);

	const matchFiles = fs
		.readdirSync(path.join(STORAGE_FOLDER))
		.filter((fileName) => fileName.startsWith('match_') && fileName.endsWith('.json'));
	matchFiles.forEach((matchFile) => {
		try {
			const match = JSON.parse(
				fs.readFileSync(path.join(STORAGE_FOLDER, matchFile), { encoding: 'utf-8' })
			) as IJsonMatch;
			const params = {
				id: match.id,
				state: match.state,
				passthrough: match.passthrough ?? null,
				mapPool: JSON.stringify(match.mapPool),
				teamAPassthrough: match.teamA.passthrough ?? null,
				teamAName: match.teamA.name,
				teamAAdvantage: match.teamA.advantage,
				teamAPlayerSteamIds64: JSON.stringify(match.teamA.playerSteamIds64 ?? []),
				teamBPassthrough: match.teamB.passthrough ?? null,
				teamBName: match.teamB.name,
				teamBAdvantage: match.teamB.advantage,
				teamBPlayerSteamIds64: JSON.stringify(match.teamB.playerSteamIds64 ?? []),
				electionSteps: JSON.stringify(match.electionSteps),
				gameServerIp: match.gameServer.ip,
				gameServerPort: match.gameServer.port,
				gameServerRconPassword: match.gameServer.rconPassword,
				gameServerHideRconPassword: match.gameServer.hideRconPassword === true ? 1 : 0,
				logSecret: match.logSecret,
				currentMap: match.currentMap,
				webhookUrl: match.webhookUrl,
				webhookHeaders: JSON.stringify(match.webhookHeaders ?? {}),
				rconCommandsInit: JSON.stringify(match.rconCommands.init),
				rconCommandsKnife: JSON.stringify(match.rconCommands.knife),
				rconCommandsMatch: JSON.stringify(match.rconCommands.match),
				rconCommandsEnd: JSON.stringify(match.rconCommands.end),
				canClinch: match.canClinch ? 1 : 0,
				matchEndAction: match.matchEndAction,
				tmtSecret: match.tmtSecret,
				isStopped: match.isStopped ? 1 : 0,
				tmtLogAddress: match.tmtLogAddress ?? null,
				createdAt: match.createdAt,
				lastSavedAt: match.lastSavedAt,
				mode: match.mode,
				needsAttentionSince: null,
			};
			insertMatchStatement.run(params);

			match.matchMaps.forEach((matchMap, index) => {
				const params = {
					matchId: match.id,
					index: index,
					name: matchMap.name,
					knifeForSide: matchMap.knifeForSide ? 1 : 0,
					startAsCtTeam: matchMap.startAsCtTeam,
					state: matchMap.state,
					knifeWinner: matchMap.knifeWinner ?? null,
					readyTeamA: matchMap.readyTeams.teamA ? 1 : 0,
					readyTeamB: matchMap.readyTeams.teamB ? 1 : 0,
					knifeRestartTeamA: matchMap.knifeRestart.teamA ? 1 : 0,
					knifeRestartTeamB: matchMap.knifeRestart.teamB ? 1 : 0,
					scoreTeamA: matchMap.score.teamA,
					scoreTeamB: matchMap.score.teamB,
					currentRoundNumber: null,
					lastRoundStart: null,
				};
				insertMatchMapStatement.run(params);
			});

			match.players.forEach((player) => {
				const params = {
					matchId: match.id,
					steamId64: player.steamId64,
					name: player.name,
					team: player.team ?? null,
					side: player.side ?? null,
					online: player.online === true ? 1 : player.online === false ? 0 : null,
					isBot: player.steamId64.startsWith('BOT_') ? 1 : 0,
				};
				insertMatchPlayerStatement.run(params);
			});

			fs.renameSync(
				path.join(STORAGE_FOLDER, matchFile),
				path.join(STORAGE_FOLDER, 'migrated', matchFile)
			);
			console.log(`migrated match ${match.id}`);
		} catch (err) {
			console.error(`Could not migrate match ${matchFile}: ${String(err)}`);
			console.error(err);
		}
	});
};

const migrateManagedGameServer = () => {
	db.prepare(
		`CREATE TABLE IF NOT EXISTS managedGameServer (
            ip TEXT NOT NULL,
            port INTEGER NOT NULL,
            rconPassword TEXT NOT NULL,
            canBeUsed INTEGER NOT NULL,
            usedBy TEXT,
            PRIMARY KEY (ip, port)
        ) STRICT`
	).run();

	const insert = db.prepare(
		`INSERT INTO managedGameServer (
            ip,
            port,
            rconPassword,
            canBeUsed,
            usedBy
        ) VALUES (
            :ip,
            :port,
            :rconPassword,
            :canBeUsed,
            :usedBy
        )`
	);

	if (!fs.existsSync(path.join(STORAGE_FOLDER, 'managed_game_servers.json'))) {
		return;
	}
	const managedGameServers = JSON.parse(
		fs.readFileSync(path.join(STORAGE_FOLDER, 'managed_game_servers.json'), {
			encoding: 'utf-8',
		})
	) as IJsonManagedGameServer[];
	managedGameServers.forEach((managedGameServer, i) => {
		try {
			const params = {
				ip: managedGameServer.ip,
				port: managedGameServer.port,
				rconPassword: managedGameServer.rconPassword,
				canBeUsed: managedGameServer.canBeUsed ? 1 : 0,
				usedBy: managedGameServer.usedBy,
			};
			insert.run(params);
			console.log(
				`migrated managed gameserver ${managedGameServer.ip}:${managedGameServer.port}`
			);
		} catch (err) {
			console.error(`Could not migrate managed game server at index ${i}: ${String(err)}`);
			console.error(err);
		}
	});
	fs.renameSync(
		path.join(STORAGE_FOLDER, 'managed_game_servers.json'),
		path.join(STORAGE_FOLDER, 'migrated', 'managed_game_servers.json')
	);
};

const migrateEvents = () => {
	db.prepare(
		`CREATE TABLE IF NOT EXISTS event (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL,
            matchId TEXT NOT NULL,
            matchPassthrough TEXT,
            type TEXT NOT NULL,
            payload TEXT NOT NULL,
            FOREIGN KEY (matchId) REFERENCES match (id) ON UPDATE CASCADE ON DELETE CASCADE
        ) STRICT`
	).run();
	const insertStatement = db.prepare(
		`INSERT INTO event (
            timestamp,
            matchId,
            matchPassthrough,
            type,
            payload
        ) VALUES (
            :timestamp,
            :matchId,
            :matchPassthrough,
            :type,
            :payload
        )`
	);

	const eventsFiles = fs
		.readdirSync(path.join(STORAGE_FOLDER))
		.filter((fileName) => fileName.startsWith('events_') && fileName.endsWith('.jsonl'));
	eventsFiles.forEach((eventsFile) => {
		const matchId = eventsFile.substring(7, eventsFile.length - 6);
		try {
			const events = fs
				.readFileSync(path.join(STORAGE_FOLDER, eventsFile), { encoding: 'utf-8' })
				.trim()
				.split('\n')
				.map((line) => JSON.parse(line) as IJsonEvent);
			events.forEach((event) => {
				const { timestamp, matchId, matchPassthrough, type, ...payload } = event;
				const params = {
					timestamp,
					matchId,
					matchPassthrough,
					type,
					payload: JSON.stringify(payload),
				};
				insertStatement.run(params);
			});
			console.log(`Migrated events from match ${matchId}`);
			fs.renameSync(
				path.join(STORAGE_FOLDER, eventsFile),
				path.join(STORAGE_FOLDER, 'migrated', eventsFile)
			);
		} catch (err) {
			if (err instanceof SqliteError && err.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
				console.log(`Skip events from match ${matchId} (match does not exist).`);
				fs.renameSync(
					path.join(STORAGE_FOLDER, eventsFile),
					path.join(STORAGE_FOLDER, 'migrated', eventsFile)
				);
			} else {
				console.error(`Could not migrate events from file ${eventsFile}: ${String(err)}`);
				console.error(err);
			}
		}
	});
};

const migrateLogs = () => {
	const logsFiles = fs
		.readdirSync(path.join(STORAGE_FOLDER))
		.filter((fileName) => fileName.startsWith('logs_') && fileName.endsWith('.jsonl'));
	logsFiles.forEach((logsFile) => {
		fs.renameSync(
			path.join(STORAGE_FOLDER, logsFile),
			path.join(STORAGE_FOLDER, 'migrated', logsFile)
		);
	});
};

const createMatchPlayerEventTables = () => {
	db.prepare(
		`CREATE TABLE IF NOT EXISTS matchPlayerEventRound (
            timestamp TEXT NOT NULL,
            matchId TEXT NOT NULL,
            mapIndex INTEGER NOT NULL,
            roundNumber INTEGER NOT NULL,
            playerSteamId64 TEXT NOT NULL,
            PRIMARY KEY (matchId, mapIndex, roundNumber, playerSteamId64)
            FOREIGN KEY (matchId, mapIndex) REFERENCES matchMap (matchId, "index") ON UPDATE CASCADE ON DELETE CASCADE
        ) STRICT`
	).run();
	db.prepare(
		`CREATE TABLE IF NOT EXISTS matchPlayerEventAttack (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL,
            matchId TEXT NOT NULL,
            mapIndex INTEGER NOT NULL,
            roundNumber INTEGER NOT NULL,
            roundTimeMs INTEGER NOT NULL,
            "from" TEXT NOT NULL,
            "to" TEXT NOT NULL,
            weapon TEXT NOT NULL,
            damage INTEGER NOT NULL,
            damageArmor INTEGER NOT NULL,
            health INTEGER NOT NULL,
            armor INTEGER NOT NULL,
            hitGroup TEXT NOT NULL,
            isFriendlyFire INTEGER NOT NULL,
            FOREIGN KEY (matchId, mapIndex) REFERENCES matchMap (matchId, "index") ON UPDATE CASCADE ON DELETE CASCADE
        ) STRICT`
	).run();
	db.prepare(
		`CREATE TABLE IF NOT EXISTS matchPlayerEventKill (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL,
            matchId TEXT NOT NULL,
            mapIndex INTEGER NOT NULL,
            roundNumber INTEGER NOT NULL,
            roundTimeMs INTEGER NOT NULL,
            "from" TEXT NOT NULL,
            "to" TEXT NOT NULL,
            weapon TEXT NOT NULL,
            headShot INTEGER NOT NULL,
            noScope INTEGER NOT NULL,
            penetrated INTEGER NOT NULL,
            attackerInAir INTEGER NOT NULL,
            isFriendlyFire INTEGER NOT NULL,
            FOREIGN KEY (matchId, mapIndex) REFERENCES matchMap (matchId, "index") ON UPDATE CASCADE ON DELETE CASCADE
        ) STRICT`
	).run();
	db.prepare(
		`CREATE TABLE IF NOT EXISTS matchPlayerEventSuicide (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL,
            matchId TEXT NOT NULL,
            mapIndex INTEGER NOT NULL,
            roundNumber INTEGER NOT NULL,
            roundTimeMs INTEGER NOT NULL,
            "to" TEXT NOT NULL,
            weapon TEXT NOT NULL,
            FOREIGN KEY (matchId, mapIndex) REFERENCES matchMap (matchId, "index") ON UPDATE CASCADE ON DELETE CASCADE
        ) STRICT`
	).run();
	db.prepare(
		`CREATE TABLE IF NOT EXISTS matchPlayerEventAssist (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL,
            matchId TEXT NOT NULL,
            mapIndex INTEGER NOT NULL,
            roundNumber INTEGER NOT NULL,
            roundTimeMs INTEGER NOT NULL,
            "from" TEXT NOT NULL,
            "to" TEXT NOT NULL,
            isFriendlyFire INTEGER NOT NULL,
            FOREIGN KEY (matchId, mapIndex) REFERENCES matchMap (matchId, "index") ON UPDATE CASCADE ON DELETE CASCADE
        ) STRICT`
	).run();
	db.prepare(
		`CREATE TABLE IF NOT EXISTS matchPlayerEventBlind (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL,
            matchId TEXT NOT NULL,
            mapIndex INTEGER NOT NULL,
            roundNumber INTEGER NOT NULL,
            roundTimeMs INTEGER NOT NULL,
            "from" TEXT NOT NULL,
            "to" TEXT NOT NULL,
            seconds REAL NOT NULL,
            isFriendlyFire INTEGER NOT NULL,
            FOREIGN KEY (matchId, mapIndex) REFERENCES matchMap (matchId, "index") ON UPDATE CASCADE ON DELETE CASCADE
        ) STRICT`
	).run();
	db.prepare(
		`CREATE TABLE IF NOT EXISTS matchPlayerStats (
            matchId TEXT NOT NULL,
            mapIndex INTEGER NOT NULL,
            steamId64 TEXT NOT NULL,
            side TEXT,
            state TEXT,
            money INTEGER NOT NULL,
            kills INTEGER NOT NULL,
            deaths INTEGER NOT NULL,
            assists INTEGER NOT NULL,
            damage INTEGER NOT NULL,
            utilityDamage INTEGER NOT NULL,
            enemiesFlashed INTEGER NOT NULL,
            averageDamagePerRound INTEGER NOT NULL,
            health INTEGER NOT NULL,
            armor INTEGER NOT NULL,
            headshots INTEGER NOT NULL,
            items TEXT NOT NULL,
            PRIMARY KEY (matchId, mapIndex, steamId64)
            FOREIGN KEY (matchId, mapIndex) REFERENCES matchMap (matchId, "index") ON UPDATE CASCADE ON DELETE CASCADE
        ) STRICT`
	).run();
};
