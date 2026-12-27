import { FakeRconServer } from '../../backend/test/fakeRconServer';

const RCON_PASSWORD = 'secret';

/** Settings TMT reads from the game server. */
const CONFIG_VARS: Partial<Record<string, string>> = {
	mp_maxrounds: '24',
	mp_overtime_enable: 'true',
	mp_overtime_maxrounds: '6',
	mp_freezetime: '15',
	mp_roundtime: '5',
	mp_roundtime_defuse: '1.92',
	mp_c4timer: '40',
};

/** A simulated game server: it answers RCON commands and sends log lines to TMT. */
export class GameServer {
	private constructor(private readonly server: FakeRconServer) {
		server.respond = (command) => {
			const value = CONFIG_VARS[command];
			return value === undefined ? '' : `${command} = ${value}`;
		};
	}

	static async start() {
		return new GameServer(await FakeRconServer.start(RCON_PASSWORD));
	}

	/** To create a match on this server. */
	get address() {
		return { ip: '127.0.0.1', port: this.server.port, rconPassword: RCON_PASSWORD };
	}

	/** All commands received so far. */
	get commands(): readonly string[] {
		return this.server.commands;
	}

	/** Sends log lines (without date and time) to the address TMT has added to the server. */
	async log(...lines: string[]) {
		const address = this.commands
			.map((command) => /^logaddress_add_http "(.+)"$/.exec(command)?.[1])
			.findLast((url) => url !== undefined);
		if (address === undefined) {
			throw new Error('TMT has not added its log address to the game server');
		}
		const response = await fetch(address, {
			method: 'POST',
			headers: { 'Content-Type': 'text/plain' },
			body: lines.map((line) => `01/01/2026 - 00:00:00.000 - ${line}\n`).join(''),
		});
		if (!response.ok) {
			throw new Error(`TMT did not accept the log: ${response.status}`);
		}
	}

	async stop() {
		await this.server.stop();
	}
}
