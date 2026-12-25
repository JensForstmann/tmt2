import { Socket, connect } from 'net';

import { decodePacket, encodePacket, PacketType, Packet } from './packet';
import { createSplitter } from './splitter';
import { PromiseQueue } from './queue';
import { EventEmitter } from 'events';

export interface RconOptions {
	host: string;
	/** @default 25575 */
	port?: number;
	password: string;
	/**
	 * Maximum time for a packet to arrive before an error is thrown
	 * @default 2000 ms
	 */
	timeout?: number;
	/**
	 * Maximum number of parallel requests. Most minecraft servers can
	 * only reliably process one packet at a time.
	 * @default 1
	 */
	maxPending?: number;
}

const defaultOptions = {
	port: 25575,
	timeout: 2000,
	maxPending: 1,
};

/**
 * Long responses are split over several packets, without any information if more will follow. But
 * then the first packet is large: only after such a packet the client waits for more.
 * (The usual trick, an additional empty packet to find the end, isn't handled well by every game.)
 * Unit: bytes
 */
const MIN_SIZE_OF_SPLIT_RESPONSE = 1000;
/** The response is complete if no other packet arrives within this time. Unit: ms */
const NEXT_PACKET_TIMEOUT = 200;

/** event name -> listener arguments */
interface Events {
	connect: [];
	authenticated: [];
	end: [];
	error: [error: Error];
}

export class Rcon {
	static async connect(config: RconOptions): Promise<Rcon> {
		const rcon = new Rcon(config);
		await rcon.connect();
		return rcon;
	}

	private sendQueue: PromiseQueue;
	private callbacks = new Map<number, (packet: Packet) => void>();
	private requestId = 0;

	config: Required<RconOptions>;

	// untyped on purpose: only accessed via the strictly typed methods on/once/off/emit below
	private emitter = new EventEmitter();
	socket: Socket | null = null;
	authenticated = false;

	constructor(config: RconOptions) {
		this.config = { ...defaultOptions, ...config };
		this.sendQueue = new PromiseQueue(this.config.maxPending);

		if (config.maxPending) this.emitter.setMaxListeners(config.maxPending);
	}

	// Node's typed EventEmitter would also accept unknown event names,
	// these methods only allow the events defined in `Events`.
	on<E extends keyof Events>(event: E, listener: (...args: Events[E]) => void) {
		this.emitter.on(event, listener);
		return this;
	}

	once<E extends keyof Events>(event: E, listener: (...args: Events[E]) => void) {
		this.emitter.once(event, listener);
		return this;
	}

	off<E extends keyof Events>(event: E, listener: (...args: Events[E]) => void) {
		this.emitter.removeListener(event, listener);
		return this;
	}

	private emit<E extends keyof Events>(event: E, ...args: Events[E]) {
		return this.emitter.emit(event, ...args);
	}

	async connect() {
		if (this.socket) {
			throw new Error('Already connected or connecting');
		}

		const socket = (this.socket = connect({
			host: this.config.host,
			port: this.config.port,
		}));
		setTimeout(() => {
			if (socket.connecting) {
				socket.emit('error', new Error(`Connection timeout`));
				socket.end();
				socket.destroy();
			}
		}, 2000);

		try {
			await new Promise<void>((resolve, reject) => {
				socket.once('error', reject);
				socket.on('connect', () => {
					socket.off('error', reject);
					resolve();
				});
			});
		} catch (error) {
			this.socket = null;
			throw error;
		}

		socket.setNoDelay(true);
		socket.on('error', (error) => this.emit('error', error));

		this.emit('connect');

		this.socket.on('close', () => {
			this.emit('end');
			this.sendQueue.pause();
			this.socket = null;
			this.authenticated = false;
			// otherwise commands still waiting in the queue would never get an answer
			this.sendQueue.rejectWaiting(new Error('Connection closed'));
		});

		this.socket.pipe(createSplitter()).on('data', this.handlePacket.bind(this));

		const id = this.requestId;
		let packet: Packet;
		try {
			packet = await this.sendPacket(PacketType.Auth, Buffer.from(this.config.password));
		} catch (error) {
			// otherwise the connection would stay open after a timeout
			socket.destroy();
			this.socket = null;
			throw error;
		}

		this.sendQueue.resume();

		if (packet.id != id || packet.id == -1) {
			this.sendQueue.pause();
			this.socket.destroy();
			this.socket = null;
			throw new Error('Rcon authentication failed');
		}

		this.authenticated = true;
		this.emit('authenticated');
		return this;
	}

	/**
	  Close the connection to the server.
	*/
	async end() {
		if (!this.socket || this.socket.connecting) {
			throw new Error('Not connected');
		}
		if (!this.socket.writable) throw new Error('End called twice');
		this.sendQueue.pause();
		this.socket.end();
		await new Promise<void>((resolve) => this.on('end', resolve));
	}

	/**
	  Send a command to the server.

	  @param command The command that will be executed on the server.
	  @returns A promise that will be resolved with the command's response from the server.
	*/
	async send(command: string) {
		const payload = await this.sendRaw(Buffer.from(command, 'utf-8'));
		return payload.toString('utf-8');
	}

	async sendRaw(buffer: Buffer) {
		if (!this.authenticated || !this.socket) throw new Error('Not connected');
		const packet = await this.sendPacket(PacketType.Command, buffer);
		return packet.payload;
	}

	private async sendPacket(type: PacketType, payload: Buffer) {
		const id = this.requestId++;

		const createSendPromise = () => {
			if (!this.socket) throw new Error('Not connected');
			this.socket.write(encodePacket({ id, type, payload }));

			return new Promise<Packet>((resolve, reject) => {
				const payloads: Buffer[] = [];

				const cleanUp = () => {
					clearTimeout(timeout);
					this.off('end', onEnd);
					this.callbacks.delete(id);
				};
				const onEnd = () => {
					cleanUp();
					reject(new Error('Connection closed'));
				};
				this.on('end', onEnd);

				let timeout = setTimeout(() => {
					cleanUp();
					reject(new Error(`Timeout for packet id ${id}`));
				}, this.config.timeout);

				this.callbacks.set(id, (packet) => {
					payloads.push(packet.payload);
					const finish = () => {
						cleanUp();
						// joined before it is decoded: a character can be split, too
						resolve({ ...packet, payload: Buffer.concat(payloads) });
					};
					if (
						payloads.length === 1 &&
						packet.payload.length < MIN_SIZE_OF_SPLIT_RESPONSE
					) {
						finish();
						return;
					}
					clearTimeout(timeout);
					timeout = setTimeout(finish, NEXT_PACKET_TIMEOUT);
				});
			});
		};

		if (type == PacketType.Auth) {
			return createSendPromise();
		} else {
			return await this.sendQueue.add(createSendPromise);
		}
	}

	private handlePacket(data: Buffer) {
		const packet = decodePacket(data);

		if (!this.authenticated && packet.type == PacketType.CommandResponse) {
			return;
		}

		let id: number = packet.id;

		if (!this.authenticated && packet.type == PacketType.AuthResponse && packet.id == -1) {
			id = this.requestId - 1;
		}

		// there is none if the response comes too late
		this.callbacks.get(id)?.(packet);
	}
}
