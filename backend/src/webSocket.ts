import http from 'http';
import * as WebSocket from 'ws';
import * as Auth from './auth';
import * as MatchService from './matchService';
import {
	AuthRequest,
	GetEventsRequest,
	GetEventsResponse,
	GetMatchesRequest,
	GetMatchesResponse,
	IMatch,
	IWebSocketClient,
	Message,
	Payload,
	getErrorMessage,
	WebSocketEvent,
} from '../../common';
import { getLatestEventsFromDatabase } from './events';

interface Client {
	ws: WebSocket;
	ip?: string;
	port?: number;
	forwardedFor?: string | string[];
	userAgent?: string;
	connectedAt: number;
	matches: Set<string>;
	isGlobalAdmin: boolean;
	/** Answered the last WebSocket ping (see `pingClients`). */
	isAlive: boolean;
}
const CLIENTS = new Map<WebSocket, Client>();

/**
 * How often clients are pinged. A client which has not answered the previous ping by then is
 * disconnected: its connection is gone without having been closed (e.g. laptop asleep, network changed).
 */
const PING_INTERVAL_MS = 30_000;

/**
 * Maximum size of a message from a client (bytes), the connection is closed if it's exceeded.
 * The largest message of the frontend is GET_MATCHES with the ids and secrets of 100 matches (about 7 KB).
 */
const MAX_PAYLOAD = 100 * 1024;

class FatalError extends Error {}

class ResponseError extends Error {}

let wsServer: WebSocket.Server | undefined;
let pingInterval: NodeJS.Timeout | undefined;

const pingClients = () => {
	CLIENTS.forEach((c) => {
		if (!c.isAlive) {
			c.ws.terminate(); // triggers 'close', which removes the client
			return;
		}
		c.isAlive = false;
		c.ws.ping();
	});
};

export const setup = (httpServer: http.Server) => {
	wsServer = new WebSocket.Server({
		server: httpServer,
		path: '/ws',
		maxPayload: MAX_PAYLOAD,
	});
	wsServer.on('connection', (webSocket: WebSocket, req) => {
		CLIENTS.set(webSocket, {
			ws: webSocket,
			ip: req.socket.remoteAddress,
			port: req.socket.remotePort,
			forwardedFor: req.headers['x-forwarded-for'],
			userAgent: req.headers['user-agent'],
			connectedAt: Date.now(),
			matches: new Set(),
			isGlobalAdmin: false,
			isAlive: true,
		});

		webSocket.on('pong', () => {
			const c = CLIENTS.get(webSocket);
			if (c) {
				c.isAlive = true;
			}
		});

		webSocket.on('message', (data) => {
			onMessage(webSocket, data);
		});

		// e.g. message too large or invalid frame: without a listener the error would crash TMT.
		// The connection is closed automatically.
		webSocket.on('error', (err) => {
			console.warn(
				`Error in webSocket connection from ${req.socket.remoteAddress ?? 'unknown'}: ${String(err)}`
			);
		});

		webSocket.on('close', () => CLIENTS.delete(webSocket));
	});
	pingInterval = setInterval(pingClients, PING_INTERVAL_MS);
};

/** Closes all connections (the frontend reconnects automatically) and accepts no new ones. */
export const closeAll = () => {
	clearInterval(pingInterval);
	wsServer?.close();
	CLIENTS.forEach((client) => client.ws.close(1001, 'TMT is shutting down'));
};

/** Only the useful information, the WebSocket object itself is huge and contains internals. */
export const getClients = (): IWebSocketClient[] => {
	return [...CLIENTS.values()].map((c) => ({
		ip: c.ip ?? null,
		port: c.port ?? null,
		forwardedFor: Array.isArray(c.forwardedFor)
			? c.forwardedFor.join(', ')
			: (c.forwardedFor ?? null),
		userAgent: c.userAgent ?? null,
		connectedAt: c.connectedAt,
		isGlobalAdmin: c.isGlobalAdmin,
		matchIds: [...c.matches],
		bufferedAmount: c.ws.bufferedAmount,
	}));
};

const onMessage = (webSocket: WebSocket, data: WebSocket.RawData) => {
	let msg: Message | undefined;
	let c: Client | undefined;
	try {
		c = CLIENTS.get(webSocket);
		if (!c) {
			throw new FatalError('WebSocket message came from unknown client');
		}

		try {
			// always a Buffer, because binaryType of the WebSocket is not changed (default: nodebuffer)
			msg = JSON.parse((data as Buffer).toString()) as Message;
		} catch {
			// msg stays undefined, handled below
		}
		if (!msg) {
			throw new FatalError('Could not json parse webSocket data');
		}

		if (msg.type !== 'REQUEST') {
			throw new FatalError(`WebSocket message type ${msg.type} is not supported`);
		}

		if (!msg.payload) {
			throw new FatalError(`WebSocket request message needs a payload`);
		}

		if (!('request' in msg.payload)) {
			throw new FatalError(`Property 'request' is required in a request payload`);
		}
		const request = msg.payload.request;

		switch (request) {
			case 'AUTH':
				auth(c, msg, msg.payload);
				break;
			case 'GET_MATCHES':
				getMatches(c, msg, msg.payload);
				break;
			case 'GET_EVENTS':
				getEvents(c, msg, msg.payload);
				break;
			case 'PING':
				sendResponse(c, msg, { timestamp: new Date().toISOString() });
				break;
			default:
				console.warn(`WebSocket request ${String(request)} not implemented`);
		}
	} catch (err) {
		if (err instanceof FatalError || msg?.msgId === undefined || !c) {
			console.warn(`Fatal error in handling webSocket message: ${String(err)}`);
		} else {
			console.warn(`Error in handling webSocket message: ${String(err)}`);
			webSocket.send(
				JSON.stringify({
					type: 'RESPONSE',
					msgId: msg.msgId,
					error: getErrorMessage(err),
				} satisfies Message)
			);
		}
	}
};

const sendResponse = (c: Client, req: Message, payload: Payload) => {
	c.ws.send(
		JSON.stringify({
			type: 'RESPONSE',
			msgId: req.msgId,
			payload: payload,
		} satisfies Message)
	);
};

const auth = (c: Client, req: Message, payload: AuthRequest) => {
	const authResponse = Auth.isAuthorized(payload.token);
	if (!authResponse) {
		throw new ResponseError('Auth failed');
	}
	c.isGlobalAdmin = true;
	sendResponse(c, req, { type: 'ACK' });
};

/** Loads only what is needed, because there might be many matches in the database. */
const loadRequestedMatches = (c: Client, requested: GetMatchesRequest['matches']): IMatch[] => {
	if (!requested) {
		// without a login the secret of each match is needed
		return c.isGlobalAdmin ? MatchService.getAll() : [];
	}
	const ids = new Set(requested.map((m) => m.id));
	return [...ids]
		.map((id) => MatchService.get(id)?.data ?? MatchService.getMatchFromDatabase(id))
		.filter((match) => match !== undefined);
};

const getMatches = (c: Client, req: Message, payload: GetMatchesRequest) => {
	const matches: IMatch[] = [];
	for (const match of loadRequestedMatches(c, payload.matches)) {
		const requestEntry = payload.matches?.find((m) => m.id === match.id);
		const hasAccess = c.isGlobalAdmin || requestEntry?.secret === match.tmtSecret;
		if (hasAccess) {
			matches.push(MatchService.hideRconPassword(match, c.isGlobalAdmin));
			if (!c.isGlobalAdmin) {
				c.matches.add(match.id);
			}
		}
	}

	const res: GetMatchesResponse = {
		timestamp: new Date().toISOString(),
		matches: matches,
	};
	sendResponse(c, req, res);
};

const getEvents = (c: Client, req: Message, payload: GetEventsRequest) => {
	if (!c.isGlobalAdmin && !c.matches.has(payload.matchId)) {
		throw new ResponseError('Not allowed');
	}
	const res: GetEventsResponse = {
		events: getLatestEventsFromDatabase(payload.matchId),
	};
	sendResponse(c, req, res);
};

export const publish = (msg: WebSocketEvent) => {
	CLIENTS.forEach((c, ws) => {
		if (c.isGlobalAdmin || c.matches.has(msg.matchId)) {
			ws.send(
				JSON.stringify({
					type: 'EVENT',
					payload: msg,
				} satisfies Message<WebSocketEvent>)
			);
		}
	});
};
