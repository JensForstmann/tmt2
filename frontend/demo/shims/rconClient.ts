/** Replaces backend/src/rcon-client: connects to the simulated game servers. */
import * as World from '../sim/world';

interface RconOptions {
	host: string;
	port: number;
	password: string;
}

export class Rcon implements World.RconConnection {
	authenticated = false;
	private key = '';
	private readonly endListeners: (() => void)[] = [];

	constructor(private readonly config: RconOptions) {}

	on(event: 'end' | 'error', listener: (error: Error) => void) {
		if (event === 'end') {
			this.endListeners.push(listener as () => void);
		}
		return this;
	}

	connect() {
		return new Promise<this>((resolve) => {
			const { host, port, password } = this.config;
			this.key = World.connectRcon(host, port, password, this);
			this.authenticated = true;
			resolve(this);
		});
	}

	send(command: string) {
		return new Promise<string>((resolve) => {
			if (!this.authenticated) {
				throw new Error('Not connected');
			}
			resolve(World.execRcon(this.key, command));
		});
	}

	end() {
		return new Promise<void>((resolve) => {
			if (!this.authenticated) {
				throw new Error('Not connected');
			}
			World.disconnectRcon(this.key, this);
			this.onServerClosed();
			resolve();
		});
	}

	onServerClosed() {
		this.authenticated = false;
		this.endListeners.forEach((listener) => listener());
	}
}
