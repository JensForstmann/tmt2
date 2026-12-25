import { EventEmitter, once } from 'node:events';
import { AddressInfo, createServer, Socket } from 'node:net';
import { decodePacket, encodePacket, PacketType } from '../src/rcon-client/packet';
import { createSplitter } from '../src/rcon-client/splitter';

/** A minimal RCON server to test without a real game server. */
export class FakeRconServer {
	/** All commands received so far (without the login). */
	readonly commands: string[] = [];

	/**
	 * Creates the response for a command. With null the server doesn't answer, an array is sent as
	 * several packets.
	 */
	respond: (command: string) => string | Buffer[] | null | Promise<string> = (command) =>
		`response to ${command}`;

	/** Set to false to not answer login attempts. */
	answerLogin = true;

	private readonly events = new EventEmitter();
	private readonly sockets = new Set<Socket>();
	private readonly server = createServer((socket) => {
		this.handleConnection(socket);
	});

	private constructor(private readonly password: string) {}

	/** @param port by default any free port */
	static async start(password: string, port = 0) {
		const fakeServer = new FakeRconServer(password);
		fakeServer.server.listen(port, '127.0.0.1');
		await once(fakeServer.server, 'listening');
		return fakeServer;
	}

	get port() {
		return (this.server.address() as AddressInfo).port;
	}

	/** Waits until the server has received this number of commands in total. */
	async waitForCommands(count: number) {
		while (this.commands.length < count) {
			await once(this.events, 'command');
		}
	}

	/** Waits until the server receives the next login attempt. */
	async waitForLogin() {
		await once(this.events, 'login');
	}

	/** Waits until no client is connected any more. */
	async waitForDisconnect() {
		while (this.sockets.size > 0) {
			await once(this.events, 'disconnect');
		}
	}

	/** Closes all connections, but still accepts new ones. */
	disconnectClients() {
		this.sockets.forEach((socket) => socket.destroy());
	}

	async stop() {
		const closed = once(this.server, 'close');
		this.server.close();
		this.disconnectClients();
		await closed;
	}

	private handleConnection(socket: Socket) {
		this.sockets.add(socket);
		socket.on('close', () => {
			this.sockets.delete(socket);
			this.events.emit('disconnect');
		});
		// the client may close the connection at any time
		socket.on('error', () => socket.destroy());

		const send = (id: number, type: PacketType, data: string | Buffer) => {
			if (socket.writable) {
				socket.write(encodePacket({ id, type, payload: Buffer.from(data) }));
			}
		};

		const handleCommand = async (id: number, command: string) => {
			const response = this.respond(command);
			this.commands.push(command);
			this.events.emit('command');
			if (response !== null) {
				const packets = Array.isArray(response) ? response : [await response];
				packets.forEach((packet) => {
					send(id, PacketType.CommandResponse, packet);
				});
			}
		};

		socket.pipe(createSplitter()).on('data', (data: Buffer) => {
			const { id, type, payload } = decodePacket(data);
			const text = payload.toString();
			if (type !== PacketType.Auth) {
				void handleCommand(id, text);
				return;
			}
			this.events.emit('login');
			if (this.answerLogin) {
				// game servers send an empty response before the actual result of the login
				send(id, PacketType.CommandResponse, '');
				send(text === this.password ? id : -1, PacketType.AuthResponse, '');
			}
		});
	}
}
