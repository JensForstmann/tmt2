import { createSignal, untrack } from 'solid-js';
import { Event, Message, Payload, getErrorMessage } from '../../../common';

const WS_HOST = import.meta.env.DEV
	? `${window.location.protocol.replace('http', 'ws')}//${window.location.hostname}:8080`
	: `${window.location.protocol.replace('http', 'ws')}//${window.location.host}`;

interface Options {
	onEvent?: (event: Event) => void;
	afterConnect?: () => void;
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

	const [state, setState] = createSignal<'CLOSED' | 'CLOSING' | 'CONNECTING' | 'OPEN' | 'NEW'>(
		'NEW'
	);

	const rejectPendingRequests = (reason: string) => {
		requests.forEach((request) => request.reject(new Error(reason)));
		requests.clear();
	};

	const onClose = () => {
		setState('CLOSED');
		rejectPendingRequests('WebSocket connection closed');
		if (options?.autoReconnect) {
			setTimeout(() => reconnect(), 5_000);
		}
	};

	const reconnect = () => {
		if (ws) {
			ws.onclose = null;
			ws.onerror = null;
			ws.onopen = null;
			ws.onmessage = null;
			ws.close();
			// handlers are detached, so onClose will not run for the old connection
			rejectPendingRequests('WebSocket is reconnecting');
		}
		setState('CONNECTING');
		const newWs = new WebSocket(`${WS_HOST}/ws`);
		newWs.onclose = () => onClose();
		newWs.onerror = () => onClose();
		newWs.onopen = () => {
			setState('OPEN');
			options?.afterConnect?.();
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
				options?.onEvent?.(msg.payload as Event);
			} else {
				console.warn(`WebSocket type ${msg.type} is not implemented`);
			}
		};
		ws = newWs;
	};

	const disconnect = () => {
		setState('CLOSING');
		ws?.close();
	};

	if (options?.connect) {
		reconnect();
	}

	const sendRequest = <RequestPayload extends Payload, ResponsePayload extends Payload = Payload>(
		payload: RequestPayload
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
			requests.set(message.msgId, {
				resolve: (payload) => resolve(payload as ResponsePayload),
				reject: reject,
			});
			try {
				ws.send(JSON.stringify(message));
			} catch (err) {
				requests.delete(message.msgId);
				reject(new Error(getErrorMessage(err), { cause: err }));
			}
		});
	};

	const onResponse = (response: Message) => {
		const request = response.msgId === undefined ? undefined : requests.get(response.msgId);
		if (!request) {
			console.error(`Request with message id ${String(response.msgId)} could not be found`);
			return;
		}
		if (response.error) {
			request.reject(new Error(response.error));
		} else {
			request.resolve(response.payload);
		}
	};

	return {
		state,
		disconnect,
		reconnect,
		connect: reconnect,
		sendRequest,
	};
};
