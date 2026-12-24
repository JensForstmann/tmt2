/**
 * Replaces the package `ws` (server side), and the global `WebSocket` of the browser for the
 * connection of the frontend. Both ends are connected directly.
 */

type Listener = (...args: never[]) => void;

class Emitter {
	private readonly listeners = new Map<string, Listener[]>();
	on(event: string, listener: Listener) {
		this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
	}
	emit(event: string, ...args: unknown[]) {
		this.listeners.get(event)?.forEach((l) => (l as (...a: unknown[]) => void)(...args));
	}
}

let server: Server | undefined;
let isMuted = false;
const connections = new Set<ServerSocket>();

/** The connection as seen by the backend. */
class ServerSocket extends Emitter {
	readonly bufferedAmount = 0;
	constructor(private readonly client: ClientSocket) {
		super();
	}
	send(data: string) {
		if (!isMuted) {
			queueMicrotask(() => this.client.receive(data));
		}
	}
	ping() {
		this.emit('pong');
	}
	terminate() {
		this.close(1006);
	}
	close(code = 1005) {
		if (connections.delete(this)) {
			this.emit('close');
			queueMicrotask(() => this.client.closedByServer(code));
		}
	}
}

export class Server extends Emitter {
	constructor() {
		super();
		// eslint-disable-next-line @typescript-eslint/no-this-alias
		server = this;
	}
	close() {
		server = undefined;
	}
}

/** The connection as seen by the frontend. */
class ClientSocket {
	onopen: (() => void) | null = null;
	onclose: ((event: CloseEvent) => void) | null = null;
	onmessage: ((event: MessageEvent<string>) => void) | null = null;
	private serverSocket: ServerSocket | undefined;

	constructor() {
		queueMicrotask(() => {
			if (!server) {
				this.closedByServer(1006);
				return;
			}
			this.serverSocket = new ServerSocket(this);
			connections.add(this.serverSocket);
			server.emit('connection', this.serverSocket, {
				socket: { remoteAddress: '172.16.2.1', remotePort: 50000 },
				headers: { 'user-agent': navigator.userAgent },
			});
			this.onopen?.();
		});
	}
	send(data: string) {
		queueMicrotask(() => this.serverSocket?.emit('message', data));
	}
	close() {
		this.serverSocket?.close();
	}
	receive(data: string) {
		this.onmessage?.(new MessageEvent('message', { data }));
	}
	closedByServer(code: number) {
		this.onclose?.(new CloseEvent('close', { code }));
	}
}

export const installWebSocket = () => {
	// other connections (hot module replacement of Vite) are not touched
	window.WebSocket = new Proxy(window.WebSocket, {
		construct: (target, args: [string, ...unknown[]]) =>
			args[0].endsWith('/ws')
				? new ClientSocket()
				: (Reflect.construct(target, args) as object),
	});
};

/** While muted nothing is sent to the frontend. Afterwards it must load everything again. */
export const muteClients = () => {
	isMuted = true;
};
export const unmuteAndReconnectClients = () => {
	isMuted = false;
	connections.forEach((connection) => connection.close(1006));
	// the frontend reconnects right away when the browser is back online
	queueMicrotask(() => queueMicrotask(() => window.dispatchEvent(new Event('online'))));
};
