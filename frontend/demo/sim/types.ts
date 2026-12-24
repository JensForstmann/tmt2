/**
 * The state of the simulated game servers. It only contains plain data, so it can be saved and
 * restored. All points of time (unix time in ms) have a name which ends with "At": they are moved
 * when the state is restored (see world.ts).
 */

export type Side = 'CT' | 'TERRORIST';

export interface Equipment {
	armor: number;
	helmet: boolean;
	defuser: boolean;
	primary: string | null;
	secondary: string | null;
	grenades: string[];
}

export interface SimPlayer extends Equipment {
	/** user id on the server */
	id: number;
	name: string;
	/** e.g. [U:1:4100000001] */
	steamId: string;
	/** which team of the match the player wants to play for */
	team: 'TEAM_A' | 'TEAM_B';
	side: Side;
	/** 0 to 1 */
	skill: number;
	alive: boolean;
	health: number;
	money: number;
	/** damage taken in the current round: player id -> damage */
	damageBy: Record<number, number>;
	kills: number;
	deaths: number;
	roundKills: number;
}

export type Task =
	| { type: 'SAY'; dueAt: number; playerId: number; text: string; isTeamChat: boolean }
	| { type: 'BUY'; dueAt: number; playerId: number }
	| { type: 'LEAVE_BUYZONE'; dueAt: number; playerId: number }
	| { type: 'JOIN'; dueAt: number; player: SimPlayer }
	| { type: 'LEAVE'; dueAt: number; playerId: number; reason: string };

/** A line of the in-game chat or kill feed for the demo panel. */
export interface FeedEntry {
	id: number;
	shownAt: number;
	kind: 'CONSOLE' | 'PLAYER' | 'KILL' | 'INFO';
	/** may contain the color codes of the game */
	text: string;
	name: string | null;
	side: Side | null;
	isTeamChat: boolean;
}

export interface Backup {
	file: string;
	scoreCt: number;
	scoreT: number;
	map: string;
	money: Record<string, number>;
	/** steam id -> side */
	sides: Record<string, Side>;
	/** steam id -> equipment at the start of the freeze time (before buying) */
	equipment: Record<string, Equipment>;
}

/**
 * - `OFF`: the server was shut down and starts again
 * - `LOADING`: a map is being loaded
 * - `FREEZE`: freeze time, also if the match is paused
 */
export type Phase = 'OFF' | 'LOADING' | 'WARMUP' | 'FREEZE' | 'LIVE' | 'ROUND_OVER' | 'GAME_OVER';

export interface Bomb {
	site: 'A' | 'B';
	planterId: number;
	/** the planting is finished */
	plantedAt: number;
	isPlanted: boolean;
	explodesAt: number | null;
	defuserId: number | null;
	defusedAt: number | null;
}

export interface SimServer {
	ip: string;
	port: number;
	password: string;
	/** Config vars which are different from the defaults after every start, like in a server.cfg. */
	config: Record<string, string>;
	cvars: Record<string, string>;
	aliases: Record<string, string>;
	logAddresses: string[];
	phase: Phase;
	/** null: no end, e.g. warmup or paused */
	phaseEndsAt: number | null;
	map: string;
	isPaused: boolean;
	/** side whose timeout is active or starts with the next freeze time */
	timeout: { side: Side; isActive: boolean } | null;
	timeoutsLeft: Record<Side, number>;
	restartAt: number | null;
	scoreCt: number;
	scoreT: number;
	lossBonus: Record<Side, number>;
	gameStartedAt: number;
	roundStartedAt: number;
	/** next event of the running round */
	nextActionAt: number;
	bomb: Bomb | null;
	bombCarrierId: number | null;
	players: SimPlayer[];
	tasks: Task[];
	backups: Backup[];
	feed: FeedEntry[];
	lastId: number;
	/** The players use TMT's commands on their own (ready, bans, side, ...). */
	isAutopilot: boolean;
	/** what the players are about to do, see ai.ts */
	plan: { key: string; dueAt: number } | null;
	nextIdeaAt: number;
	/** the last time somebody answered to the chat of the admin */
	needsHelp: string | null;
	emptySinceAt: number | null;
}
