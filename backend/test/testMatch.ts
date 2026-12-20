import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { IMatchCreateDto, IMatchUpdateDto, IPlayer, TTeamAB } from '../../common';
import * as commands from '../src/commands';
import * as Election from '../src/election';
import { getLatestEventsFromDatabase } from '../src/events';
import { removeColors } from '../src/gameServer';
import { getDefined } from '../src/getDefined';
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
	static async create(
		dto: Pick<IMatchCreateDto, 'mapPool' | 'electionSteps'> & Partial<IMatchCreateDto>
	) {
		mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.UTC(2026, 0, 1) });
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

	/** Creates a match which is live on de_dust2 in its first round. Alpha starts as CT. */
	static async createLive(dto: Partial<IMatchCreateDto> = {}) {
		const testMatch = await TestMatch.create({
			mapPool: ['de_dust2'],
			electionSteps: [
				{
					map: { mode: 'FIXED', fixed: 'de_dust2' },
					side: { mode: 'FIXED', fixed: 'TEAM_A_CT' },
				},
			],
			...dto,
		});
		await testMatch.tick(15_000); // map change
		testMatch.matchMap.state = 'IN_PROGRESS';
		// player events can only be saved if the map is in the database
		MatchService.save(testMatch.data);
		await testMatch.startRound(0, 0);
		return testMatch;
	}

	get data() {
		return this.match.data;
	}

	/** The current map. */
	get matchMap() {
		return getDefined(this.data.matchMaps[this.data.currentMap]);
	}

	get events() {
		return getLatestEventsFromDatabase(this.data.id);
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

	/** Sends log lines (without date and time) like the game server. */
	async sendLog(...lines: string[]) {
		const body = lines.map((line) => `01/01/2026 - 00:00:00.000 - ${line}\n`).join('');
		// not awaited: processing can take some time, e.g. until a map is changed
		void Match.onLog(this.match, body);
		await this.waitUntilIdle();
	}

	/** Same as `sendLog()`, but fails if TMT has problems with a line. */
	async log(...lines: string[]) {
		await this.sendLog(...lines);
		assert.deepEqual(this.logErrors, []);
	}

	/** Errors while processing log lines: TMT catches them and continues with the next line. */
	get logErrors() {
		return this.events.flatMap((event) =>
			event.type === 'LOG' && event.message.startsWith('Error') ? event.message : []
		);
	}

	async startRound(ctScore: number, tScore: number) {
		await this.log(
			'Starting Freeze period',
			this.getMatchStatus(ctScore, tScore),
			'World triggered "Round_Start"'
		);
	}

	/** @param ctScore score including this round */
	async endRound(winner: 'CT' | 'TERRORIST', ctScore: number, tScore: number) {
		const reason = winner === 'CT' ? 'SFUI_Notice_CTs_Win' : 'SFUI_Notice_Terrorists_Win';
		await this.log(
			`Team "${winner}" triggered "${reason}" (CT "${ctScore}") (T "${tScore}")`,
			'World triggered "Round_End"',
			this.getMatchStatus(ctScore, tScore)
		);
	}

	/** Sends what the game server logs when a round backup is loaded. The match is paused then. */
	async loadRoundBackup(ctScore: number, tScore: number) {
		await this.log(
			'World triggered "Match_Reloaded" on "de_dust2"',
			`World triggered "SFUI_Notice_Round_Draw" (CT "${ctScore}") (T "${tScore}")`,
			this.getMatchStatus(ctScore, tScore),
			'World triggered "Round_End"',
			'Starting Freeze period',
			this.getMatchStatus(ctScore, tScore)
		);
	}

	private getMatchStatus(ctScore: number, tScore: number) {
		return `MatchStatus: Score: ${ctScore}:${tScore} on map "de_dust2" RoundsPlayed: ${ctScore + tScore}`;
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
			count = this.rconCommands.length;
			await this.match.rconConnection?.send(IDLE_CHECK);
		} while (this.rconCommands.length > count);
	}
}
