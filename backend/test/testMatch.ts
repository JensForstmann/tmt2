import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import {
	IMatchCreateDto,
	IMatchMapUpdateDto,
	IMatchUpdateDto,
	IPlayer,
	TTeamAB,
} from '../../common';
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

/** Settings of the game server. */
const CONFIG_VARS = {
	mp_maxrounds: '24',
	mp_overtime_enable: 'true',
	mp_overtime_maxrounds: '6',
	mp_freezetime: '15',
	mp_team_intro_time: '6.5',
	mp_roundtime: '5',
	mp_roundtime_defuse: '1.92',
	mp_roundtime_hostage: '2',
	mp_c4timer: '40',
	mp_team_timeout_time: '60',
	mp_match_restart_delay: '25',
};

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
	/** Response of the game server for each command. */
	private readonly responses = new Map<string, string>();

	private constructor(
		private readonly server: FakeRconServer,
		private match: Match.Match
	) {
		Object.entries(CONFIG_VARS).forEach(([name, value]) => {
			this.setConfigVar(name, value);
		});
		server.respond = (command) => this.responses.get(command) ?? `response to ${command}`;
	}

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

	/** Creates a match whose election is just finished, the map change to de_dust2 is pending. */
	static async createElection(dto: Partial<IMatchCreateDto> = {}) {
		return await TestMatch.create({
			mapPool: ['de_dust2'],
			electionSteps: [
				{
					map: { mode: 'FIXED', fixed: 'de_dust2' },
					side: { mode: 'FIXED', fixed: 'TEAM_A_CT' },
				},
			],
			...dto,
		});
	}

	/** Creates a match which is in the warmup of de_dust2. Alpha starts as CT. */
	static async createWarmup(dto: Partial<IMatchCreateDto> = {}) {
		const testMatch = await TestMatch.createElection(dto);
		await testMatch.tick(15_000); // map change
		return testMatch;
	}

	/** Creates a match which is live on de_dust2 in its first round. Alpha starts as CT. */
	static async createLive(dto: Partial<IMatchCreateDto> = {}) {
		const testMatch = await TestMatch.createWarmup(dto);
		testMatch.matchMap.state = 'IN_PROGRESS';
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

	/** Forgets all commands received so far, so that only the new ones are checked. */
	clearCommands() {
		this.server.commands.length = 0;
	}

	setResponse(command: string, response: string) {
		this.responses.set(command, response);
	}

	setConfigVar(name: string, value: string) {
		this.setResponse(name, `${name} = ${value}`);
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

	async startFreezeTime(ctScore: number, tScore: number) {
		await this.log('Starting Freeze period', this.getMatchStatus(ctScore, tScore));
	}

	async startRound(ctScore: number, tScore: number) {
		await this.startFreezeTime(ctScore, tScore);
		await this.log('World triggered "Round_Start"');
	}

	/** @param ctScore score including this round */
	async endRound(
		winner: 'CT' | 'TERRORIST',
		ctScore: number,
		tScore: number,
		reason = winner === 'CT' ? 'SFUI_Notice_CTs_Win' : 'SFUI_Notice_Terrorists_Win'
	) {
		await this.log(
			`Team "${winner}" triggered "${reason}" (CT "${ctScore}") (T "${tScore}")`,
			this.getMatchStatus(ctScore, tScore),
			'World triggered "Round_End"'
		);
	}

	/** Comes directly after the end of the last round. */
	async endMap(ctScore: number, tScore: number) {
		await this.log(
			this.getMatchStatus(ctScore, tScore),
			`Game Over: competitive  ${this.matchMap.name} score ${ctScore}:${tScore} after 35 min`
		);
	}

	/**
	 * Sends what the game server logs when a round backup is loaded. The match is paused then.
	 * @param playerLines what is logged for the players before the backup is loaded
	 * @param freezeTimeLines what is logged at the start of the freeze time, e.g. the round stats
	 */
	async loadRoundBackup(
		ctScore: number,
		tScore: number,
		{ playerLines = [], freezeTimeLines = [] }: Partial<Record<string, string[]>> = {}
	) {
		await this.log(
			...playerLines,
			'World triggered "Match_Reloaded" on "de_dust2"',
			`World triggered "SFUI_Notice_Round_Draw" (CT "${ctScore}") (T "${tScore}")`,
			this.getMatchStatus(ctScore, tScore),
			'World triggered "Round_End"',
			'Starting Freeze period',
			...freezeTimeLines,
			this.getMatchStatus(ctScore, tScore)
		);
	}

	private getMatchStatus(ctScore: number, tScore: number) {
		return `MatchStatus: Score: ${ctScore}:${tScore} on map "${this.matchMap.name}" RoundsPlayed: ${ctScore + tScore}`;
	}

	async tick(milliseconds: number) {
		// in small steps, otherwise commands which are sent in the meantime would time out
		for (let rest = milliseconds; rest > 0; rest -= 1000) {
			mock.timers.tick(Math.min(rest, 1000));
			await this.waitUntilIdle();
		}
	}

	async update(dto: IMatchUpdateDto) {
		await Match.update(this.match, dto);
	}

	/** Loads a round backup like the HTTP API, unlike `loadRoundBackup()`. */
	async loadRoundBackupFile(file: string) {
		return await Match.loadRoundBackup(this.match, file);
	}

	async updateMatchMap(mapNumber: number, dto: IMatchMapUpdateDto) {
		await MatchMap.update(
			this.match,
			getDefined(this.data.matchMaps[mapNumber]),
			dto,
			mapNumber
		);
	}

	/**
	 * Simulates a restart of TMT: the match is stopped and loaded from the database again.
	 * The game server keeps running, so it still knows the match.
	 */
	async restartTmt() {
		this.setResponse('alias', `TMT_MATCH_ID : ${this.data.id}`);
		const id = this.data.id;
		await MatchService.remove(id);
		assert.equal(await MatchService.revive(id), 'REVIVED');
		this.match = getDefined(MatchService.get(id));
		// TMT ignores the logs of the game server for the first two seconds
		await this.tick(2000);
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
		try {
			let count: number;
			await this.match.rconConnection?.send(IDLE_CHECK);
			do {
				count = this.rconCommands.length;
				await this.match.rconConnection?.send(IDLE_CHECK);
			} while (this.rconCommands.length > count);
		} catch (err) {
			// TMT closes the connection at the end of a match
			if (!this.data.isStopped) {
				throw err;
			}
		}
		while (this.data.isStopped && this.data.isLive) {
			await setImmediate();
		}
	}
}
