import { mock } from 'node:test';
import { IMatchCreateDto, IMatchUpdateDto, IPlayer, TTeamAB } from '../../common';
import * as commands from '../src/commands';
import * as Election from '../src/election';
import { removeColors } from '../src/gameServer';
import * as Match from '../src/match';
import * as MatchMap from '../src/matchMap';
import * as MatchService from '../src/matchService';
import { runMigrations } from '../src/migrations/migrations';
import { FakeRconServer } from './fakeRconServer';

// same as in index.ts
runMigrations();
Match.registerCommandHandlers();
MatchMap.registerCommandHandlers();
Election.registerCommandHandlers();

const IDLE_CHECK = 'idle check';
const RCON_PASSWORD = 'secret';

export const createPlayer = (name: string, team: TTeamAB | null): IPlayer => ({
	steamId64: '',
	name,
	team,
	side: null,
	online: true,
	isBot: false,
});

/**
 * A match which is connected to a fake game server.
 * Time is mocked: it only passes with `tick()`.
 */
export class TestMatch {
	private constructor(
		private readonly server: FakeRconServer,
		private readonly match: Match.Match
	) {}

	/** Creates a match and waits until TMT is ready and all automatic election steps are done. */
	static async create(dto: Pick<IMatchCreateDto, 'mapPool' | 'electionSteps'>) {
		mock.timers.enable({ apis: ['setTimeout'] });
		const server = await FakeRconServer.start(RCON_PASSWORD);
		const match = await MatchService.create({
			teamA: { name: 'Alpha' },
			teamB: { name: 'Beta' },
			gameServer: { ip: '127.0.0.1', port: server.port, rconPassword: RCON_PASSWORD },
			...dto,
		});
		const testMatch = new TestMatch(server, match);
		// TMT ignores the logs of the game server for the first two seconds
		await testMatch.tick(2000);
		return testMatch;
	}

	get data() {
		return this.match.data;
	}

	/** All commands the game server has received. */
	get rconCommands() {
		return this.server.commands.filter((command) => command !== IDLE_CHECK);
	}

	/** All chat messages of TMT without colors and prefix. */
	get chat() {
		return this.rconCommands
			.filter((command) => command.startsWith('say '))
			.map((command) => removeColors(command).replace('say [TMT] ', ''));
	}

	/** Executes an ingame command, e.g. `.ban de_nuke`. */
	async command(player: IPlayer, command: commands.TCommand, ...parameters: string[]) {
		// not awaited: the last command of an election takes until the map is changed
		void commands.onCommand({
			match: this.match,
			player,
			command,
			parameters,
			teamString: 'CT',
		});
		await this.waitUntilIdle();
	}

	async tick(milliseconds: number) {
		mock.timers.tick(milliseconds);
		await this.waitUntilIdle();
	}

	async update(dto: IMatchUpdateDto) {
		await Match.update(this.match, dto);
	}

	async restartElection() {
		await Election.restart(this.match);
	}

	async stop() {
		await MatchService.remove(this.match.data.id);
		await this.server.stop();
		mock.timers.reset();
	}

	/**
	 * Waits until TMT sends no more commands to the game server.
	 * Commands are sent one after the other. So if nothing was sent between two own commands,
	 * TMT isn't waiting for a response any more.
	 */
	private async waitUntilIdle() {
		let count: number;
		await this.match.rconConnection?.send(IDLE_CHECK);
		do {
			count = this.server.commands.length;
			await this.match.rconConnection?.send(IDLE_CHECK);
		} while (this.server.commands.length > count + 1);
	}
}
