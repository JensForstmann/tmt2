/** All simulated game servers: their RCON connections, their logs and the passing of time. */
import { clearTimeout, getNow, setTimeout } from '../clock';
import * as Ai from './ai';
import {
	createServer,
	execute,
	getNextDueAt,
	playerSay,
	takeLogLines,
	updateServer,
} from './server';
import { SimPlayer, SimServer } from './types';

export interface RconConnection {
	onServerClosed: () => void;
}

const servers = new Map<string, SimServer>();
const connections = new Map<string, Set<RconConnection>>();
/** While paused nothing happens on the servers. */
let isRunning = false;
let timer: number | undefined;
let sendLog: (url: string, body: string) => Promise<number> = () => Promise.resolve(200);

const THINK_INTERVAL_MS = 1000;
let nextThinkAt = 0;

const getKey = (ip: string, port: number) => `${ip}:${port}`;
export const getServers = () => [...servers.values()];
export const getServer = (ip: string, port: number) => servers.get(getKey(ip, port));

export const addServer = (
	ip: string,
	port: number,
	password: string,
	config: Record<string, string> = {}
) => {
	const server = createServer(ip, port, password, config);
	servers.set(getKey(ip, port), server);
	return server;
};

export const setLogReceiver = (receiver: typeof sendLog) => {
	sendLog = receiver;
};

const flushLogs = (server: SimServer) => {
	const lines = takeLogLines(server);
	if (lines.length === 0) {
		return;
	}
	const body = lines.map((line) => `${line}\n`).join('');
	server.logAddresses.forEach((address) => {
		void sendLog(address, body).then((status) => {
			if (status === 410) {
				// like the real game server
				server.logAddresses = server.logAddresses.filter((a) => a !== address);
			}
		});
	});
};

export const connectRcon = (
	ip: string,
	port: number,
	password: string,
	connection: RconConnection
) => {
	const key = getKey(ip, port);
	// every address has a server in the demo, so matches can also be created with any game server
	const server = servers.get(key) ?? addServer(ip, port, password);
	if (server.phase === 'OFF') {
		throw new Error(`connect ECONNREFUSED ${key}`);
	}
	if (server.password !== password) {
		throw new Error('Rcon authentication failed');
	}
	connections.set(key, (connections.get(key) ?? new Set()).add(connection));
	return key;
};

export const disconnectRcon = (key: string, connection: RconConnection) => {
	connections.get(key)?.delete(connection);
};

export const execRcon = (key: string, command: string) => {
	const server = servers.get(key);
	if (!server) {
		throw new Error('Not connected');
	}
	const playersBefore = [...server.players];
	const response = execute(server, command);

	if (server.phase === 'OFF') {
		const closed = [...(connections.get(key) ?? [])];
		connections.delete(key);
		closed.forEach((connection) => connection.onServerClosed());
	} else {
		playersBefore
			.filter((player) => !server.players.includes(player))
			.forEach((player) => Ai.onKicked(server, player));
		const message = /^say (.*)$/.exec(command)?.[1];
		// messages of TMT (and of the rcon commands of a match) are not from a human
		if (message && !message.includes('[TMT]') && !message.startsWith('>')) {
			Ai.onMessage(server, message);
		}
	}
	flushLogs(server);
	schedule();
	return response;
};

const isPlayingSomewhere = (steamId: string) =>
	getServers().some(
		(server) =>
			server.players.some((p) => p.steamId === steamId) ||
			server.tasks.some((task) => task.type === 'JOIN' && task.player.steamId === steamId)
	);

const update = () => {
	const now = getNow();
	const isThinking = now >= nextThinkAt;
	if (isThinking) {
		nextThinkAt = now + THINK_INTERVAL_MS;
	}
	for (const server of servers.values()) {
		if (getNextDueAt(server) <= now) {
			updateServer(server);
			Ai.complainAfterKick(server);
		}
		if (isThinking) {
			Ai.think(server, isPlayingSomewhere);
		}
		flushLogs(server);
	}
	schedule();
};

const schedule = () => {
	clearTimeout(timer);
	if (isRunning) {
		const nextDueAt = Math.min(nextThinkAt, ...getServers().map(getNextDueAt));
		timer = setTimeout(update, Math.max(0, nextDueAt - getNow()));
	}
};

export const start = () => {
	isRunning = true;
	schedule();
};

/** The visitor writes something in the in-game chat. */
export const sayAsPlayer = (
	server: SimServer,
	player: SimPlayer,
	message: string,
	isTeamChat: boolean
) => {
	playerSay(server, player, message, isTeamChat);
	if (!isTeamChat) {
		Ai.onMessage(server, message, player);
	}
	flushLogs(server);
	schedule();
};

export const exportServers = () => structuredClone(getServers());

/** Moves all points of time, see types.ts. */
const shiftTimes = (value: unknown, ms: number) => {
	if (typeof value !== 'object' || value === null) {
		return;
	}
	const object = value as Record<string, unknown>;
	for (const [key, entry] of Object.entries(object)) {
		if (typeof entry === 'number' && key.endsWith('At')) {
			object[key] = entry + ms;
		} else {
			shiftTimes(entry, ms);
		}
	}
};

/** @param savedAt when the servers were exported: the time since then did not pass for them */
export const importServers = (imported: SimServer[], savedAt: number) => {
	servers.clear();
	shiftTimes(imported, getNow() - savedAt);
	imported.forEach((server) => servers.set(getKey(server.ip, server.port), server));
};
