import { createSignal, untrack } from 'solid-js';
import {
	WebSocketEvent,
	Message,
	Payload,
	PingRequest,
	PingResponse,
	getErrorMessage,
} from '../../../common';

const WS_HOST = import.meta.env.DEV
	? `${window.location.protocol.replace('http', 'ws')}//${window.location.hostname}:8080`
	: `${window.location.protocol.replace('http', 'ws')}//${window.location.host}`;

/** How often the connection is checked with a PING request. */
const HEARTBEAT_INTERVAL_MS = 15_000;
/** Without an answer within this time the connection counts as lost. */
const HEARTBEAT_TIMEOUT_MS = 5_000;
/** Delays between reconnect attempts, the last one is repeated. */
const RECONNECT_DELAYS_MS = [1_000, 2_000, 5_000];
/** Close code the backend uses when TMT shuts down (e.g. for a restart). */
const CLOSE_CODE_GOING_AWAY = 1001;

interface Options {
	onEvent?: (event: WebSocketEvent) => void;
	/** Called with every PING response. */
	onPing?: (response: PingResponse) => void;
	connect?: boolean;
	autoReconnect?: boolean;
}

type Requests = Map<
	number,
	{
		resolve: (payload: Message['payload']) => void;
		reject: (reason: Error) => void;
	}
>;

export const createWebSocket = (options?: Options) => {
	const requests: Requests = new Map();
	let ws: WebSocket | undefined;
	let msgId = 0;
	let reconnectAttempt = 0;
	let reconnectTimeout: ReturnType<typeof setTimeout> | undefined;
	let heartbeatInterval: ReturnType<typeof setInterval> | undefined;

	const [state, setState] = createSignal<'CLOSED' | 'CONNECTING' | 'OPEN' | 'NEW'>('NEW');
	/** If a connection was open at least once since the page was loaded. */
	const [hasConnected, setHasConnected] = createSignal(false);
	/** TMT closed the connection because it is shutting down. Reset when connected again. */
	const [isServerShuttingDown, setIsServerShuttingDown] = createSignal(false);

	const rejectPendingRequests = (reason: string) => {
		requests.forEach((request) => request.reject(new Error(reason)));
		requests.clear();
	};

	const stopHeartbeat = () => {
		clearInterval(heartbeatInterval);
		heartbeatInterval = undefined;
	};

	/** Checks that the connection still delivers messages: a lost connection is not always closed. */
	const checkConnection = () => {
		const checkedWs = ws;
		if (!checkedWs || untrack(state) !== 'OPEN') {
			return;
		}
		sendRequest<PingResponse>({ request: 'PING' } satisfies PingRequest, HEARTBEAT_TIMEOUT_MS)
			.then((response) => options?.onPing?.(response))
			.catch(() => {
				// only if it is still the same connection (it might have been replaced meanwhile)
				if (ws === checkedWs && untrack(state) === 'OPEN') {
					console.warn('WebSocket connection does not respond: reconnect');
					onClose();
				}
			});
	};

	const scheduleReconnect = () => {
		clearTimeout(reconnectTimeout);
		const delay =
			RECONNECT_DELAYS_MS[Math.min(reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)];
		reconnectAttempt++;
		reconnectTimeout = setTimeout(reconnect, delay);
	};

	/** The current connection is closed or lost. */
	const onClose = (ev?: CloseEvent) => {
		if (ev?.code === CLOSE_CODE_GOING_AWAY) {
			setIsServerShuttingDown(true);
		}
		detach();
		// first the state: errors of the rejected requests are known to be caused by the lost connection
		setState('CLOSED');
		rejectPendingRequests('WebSocket connection closed');
		if (options?.autoReconnect) {
			scheduleReconnect();
		}
	};

	/** Closes the current connection without calling its handlers. */
	const detach = () => {
		stopHeartbeat();
		if (ws) {
			ws.onclose = null;
			ws.onopen = null;
			ws.onmessage = null;
			ws.close();
			ws = undefined;
		}
	};

	const reconnect = () => {
		clearTimeout(reconnectTimeout);
		const hadConnection = ws !== undefined;
		detach();
		setState('CONNECTING');
		if (hadConnection) {
			// handlers are detached, so onClose will not run for the old connection
			rejectPendingRequests('WebSocket is reconnecting');
		}
		const newWs = new WebSocket(`${WS_HOST}/ws`);
		newWs.onclose = onClose;
		newWs.onopen = () => {
			reconnectAttempt = 0;
			setIsServerShuttingDown(false);
			setHasConnected(true);
			setState('OPEN');
			heartbeatInterval = setInterval(checkConnection, HEARTBEAT_INTERVAL_MS);
		};
		newWs.onmessage = (ev: MessageEvent<string>) => {
			let msg: Message | undefined;
			try {
				msg = JSON.parse(ev.data) as Message;
			} catch {
				// msg stays undefined, handled below
			}
			if (!msg) {
				console.warn('Could not parse webSocket message');
			} else if (msg.type === 'RESPONSE') {
				onResponse(msg);
			} else if (msg.type === 'EVENT') {
				options?.onEvent?.(msg.payload as WebSocketEvent);
			} else {
				console.warn(`WebSocket type ${msg.type} is not implemented`);
			}
		};
		ws = newWs;
	};

	/** Connect now instead of waiting for the next attempt, e.g. when the network is back. */
	const reconnectIfClosed = () => {
		if (untrack(state) === 'CLOSED') {
			reconnectAttempt = 0;
			reconnect();
		}
	};

	if (options?.autoReconnect) {
		window.addEventListener('online', reconnectIfClosed);
		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState !== 'visible') {
				return;
			}
			// after e.g. a laptop was asleep: don't wait for the next attempt or heartbeat
			reconnectIfClosed();
			checkConnection();
		});
	}

	if (options?.connect) {
		reconnect();
	}

	/** @param timeoutMs reject if there is no response within this time */
	const sendRequest = <ResponsePayload extends Payload = Payload>(
		payload: Payload,
		timeoutMs?: number
	): Promise<ResponsePayload> => {
		return new Promise((resolve, reject) => {
			if (!ws || untrack(state) !== 'OPEN') {
				reject(new Error('WebSocket is not ready'));
				return;
			}
			const message = {
				type: 'REQUEST',
				msgId: msgId++,
				payload: payload,
			} satisfies Message;
			const timeout =
				timeoutMs === undefined
					? undefined
					: setTimeout(() => {
							requests.delete(message.msgId);
							reject(new Error('WebSocket request timed out'));
						}, timeoutMs);
			requests.set(message.msgId, {
				resolve: (payload) => {
					clearTimeout(timeout);
					resolve(payload as ResponsePayload);
				},
				reject: (reason) => {
					clearTimeout(timeout);
					reject(reason);
				},
			});
			try {
				ws.send(JSON.stringify(message));
			} catch (err) {
				clearTimeout(timeout);
				requests.delete(message.msgId);
				reject(new Error(getErrorMessage(err), { cause: err }));
			}
		});
	};

	const onResponse = (response: Message) => {
		const id = response.msgId;
		const request = id === undefined ? undefined : requests.get(id);
		if (id === undefined || !request) {
			// e.g. the response came after the request timed out
			console.warn(`Request with message id ${String(id)} could not be found`);
			return;
		}
		requests.delete(id);
		if (response.error) {
			request.reject(new Error(response.error));
		} else {
			request.resolve(response.payload);
		}
	};

	return {
		state,
		hasConnected,
		isServerShuttingDown,
		/** Connect again right away (resets the delay between attempts). */
		reconnect: () => {
			reconnectAttempt = 0;
			reconnect();
		},
		sendRequest,
	};
};
