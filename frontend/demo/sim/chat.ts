/** What the players write: small talk, and answers to the messages of the admin (or other players). */
import { getNow } from '../clock';
import { between, chance, pick, shuffle } from './random';
import { SimPlayer, SimServer } from './types';

export interface ChatContext {
	/** e.g. "7:5", null if no map is being played */
	score: string | null;
	map: string | null;
	isPaused: boolean;
	isLive: boolean;
	/** The players wait for something, e.g. the warmup. */
	canReady: boolean;
}

export type ChatIntent = 'READY' | 'PAUSE' | null;

type Lines = [string, ...string[]];

export const say = (
	server: SimServer,
	player: SimPlayer | undefined,
	text: string,
	delay = 0,
	isTeamChat = false
) => {
	if (player) {
		const dueAt = getNow() + delay;
		server.tasks.push({ type: 'SAY', dueAt, playerId: player.id, text, isTeamChat });
	}
};

interface Rule {
	pattern: RegExp;
	lines: (context: ChatContext) => Lines;
	/** how many players answer */
	count?: [number, number];
	intent?: ChatIntent;
}

/** The first rule which matches is used. */
const RULES: Rule[] = [
	{
		pattern: /\b(unpause|continue|resume|weiter)\b/i,
		lines: (c) =>
			c.isPaused
				? ['ok, ready', 'we are good to go', 'yep lets continue']
				: ['its not even paused?', 'we are playing already :D'],
		intent: 'READY',
	},
	{
		pattern: /\b(pause|break|timeout|wait|hold on|warte[nt]?)\b/i,
		lines: (c) =>
			c.isLive && !c.isPaused
				? ['ok, one sec', 'sure, pausing', 'ok admin']
				: ['ok we wait', 'no problem', 'take your time'],
		intent: 'PAUSE',
	},
	{
		pattern: /\b(ready|rdy|start|begin|go go|bereit|los)\b/i,
		lines: (c) =>
			c.canReady
				? ['yes, ready', 'ok go', 'rdy', 'sec... ok ready']
				: ['we already started lol', 'its running already'],
		intent: 'READY',
	},
	{
		pattern: /\b(fixed|solved|works?|better|sorted|geht|gelöst)\b/i,
		lines: () => ['yes all good now, thx', 'works, thank you!', 'yep, thanks for the help'],
	},
	{
		pattern: /\b(help|problem|issue|what'?s (up|wrong)|hilfe|was ist los)\b/i,
		lines: () => ['no all fine here', 'nah all good', 'everything ok on our side'],
	},
	{
		pattern: /\b(score|winning|leading|stand|führt)\b/i,
		lines: (c) =>
			c.score
				? [`its ${c.score}`, `${c.score} right now`, `${c.score}, close one`]
				: ['no score yet', 'match didnt start yet'],
	},
	{
		pattern: /\b(which|what|welche) map\b|\bmap\?/i,
		lines: (c) =>
			c.map
				? [c.map, `${c.map}, my favorite`, `${c.map} :/`]
				: ['still voting', 'no idea yet'],
	},
	{
		pattern: /\b(cheat\w*|hack\w*|wallhack\w*|aimbot|ban you)\b/i,
		lines: () => ['nobody cheats here lol', 'thats just skill', 'check the demo :D', '???'],
		count: [2, 3],
	},
	{
		pattern: /\b(gl|hf|good luck|have fun|viel (glück|spa(ß|ss)))\b/i,
		lines: () => ['thx, u2', 'gl hf all', 'gl hf', 'ty!'],
		count: [2, 4],
	},
	{
		pattern: /\b(gg|wp|well played|good game|nice|great|n1)\b/i,
		lines: () => ['thx :)', 'ty', '<3', 'gg'],
		count: [1, 3],
	},
	{
		pattern: /\b(thanks?|thx|ty|danke)\b/i,
		lines: () => ['np', 'no problem', 'yw'],
	},
	{
		pattern: /\b(bye|cu|goodbye|tschüss|ciao)\b/i,
		lines: () => ['bye', 'cya', 'o/'],
		count: [1, 3],
	},
	{
		pattern: /\b(noobs?|suck|bad|idiots?|losers?)\b/i,
		lines: () => ['wow ok', 'rude', ':(', 'says the one with the rcon password'],
		count: [2, 3],
	},
	{
		pattern: /\b(how are you|how is it going|how'?s it going|wie geht)/i,
		lines: () => ['good, u?', 'tired but fine', 'would be better with more headshots'],
	},
	{
		pattern: /\b(bots?|real|simulat\w+|fake|demo|ai)\b/i,
		lines: () => ['we are 100% real humans', 'beep boop', 'simulated? me?', 'I feel real tbh'],
	},
	{
		pattern: /^\W*(hi|hello|hey|hallo|moin|servus|yo|salut|bonjour|good (morning|evening))\b/i,
		lines: () => ['hi', 'hello admin', 'hey o/', 'moin', 'hi there'],
		count: [2, 4],
	},
	{
		pattern: /\b(admin|ref|referee)\b/i,
		lines: () => ['hi admin', 'admin is watching, behave', 'o7'],
	},
	{
		pattern: /\?\s*$/,
		lines: () => ['yes', 'no', 'idk', 'maybe', 'good question', 'ask the other team'],
	},
];

const FALLBACK: Lines = ['ok', 'k', '?', 'hm', 'alright', 'lol'];

/**
 * The players react to a message.
 * @param author player who wrote the message, undefined for messages of the console
 */
export const reactToMessage = (
	server: SimServer,
	message: string,
	context: ChatContext,
	author?: SimPlayer
): ChatIntent => {
	const text = message.trim();
	const others = shuffle(server.players.filter((p) => p !== author));
	const mentioned = others.find((p) => text.toLowerCase().includes(p.name.toLowerCase()));
	const rule = RULES.find((r) => r.pattern.test(text));

	if (!author && server.needsHelp !== null && rule?.intent !== 'PAUSE') {
		// a player called for an admin before: now there is one
		const caller = others.find((p) => p.name === server.needsHelp);
		server.needsHelp = null;
		say(server, caller, pick(HELP_DETAILS), between(1500, 3500));
		say(server, caller, pick(HELP_SOLVED), between(9000, 14000));
		return rule?.intent ?? null;
	}
	if (!rule && !mentioned && author && chance(0.5)) {
		return null;
	}
	const [min, max] = rule?.count ?? [1, 2];
	const count = mentioned ? 1 : Math.round(between(min, max));
	const responders = mentioned ? [mentioned, ...others.filter((p) => p !== mentioned)] : others;
	const lines = shuffle(rule?.lines(context) ?? FALLBACK);
	let delay = 0;
	responders.slice(0, Math.min(count, lines.length)).forEach((player, i) => {
		delay += between(1200, 3500);
		say(server, player, lines[i] ?? 'ok', delay);
	});
	return rule?.intent ?? null;
};

export const HELP_REASONS: Lines = [
	'my sound is gone, can an admin help?',
	'our coach cant join the server',
	'can an admin check the score pls',
	'my mouse just died, need a minute',
];
const HELP_DETAILS: Lines = [
	'hi admin, my headset disconnected, trying to fix it',
	'thx for coming, one sec I restart my mouse software',
	'hey, I think I got it, testing',
];
const HELP_SOLVED: Lines = [
	'ok works again, thx admin',
	'all good now, thank you!',
	'fixed it, sorry for the trouble',
];
export const PAUSE_REASONS: Lines = [
	'sorry, need a short break',
	'one of us lags, 1 min pls',
	'doorbell, brb',
	'tech pause pls',
];
export const WARMUP_LINES: Lines = [
	'gl hf',
	'hf all',
	'everyone here?',
	'warming up my aim',
	'gl',
	'this map again',
	'who has the lineups',
];
export const ROUND_LINES: Lines = [
	'ns',
	'nice one',
	'wp',
	'how did that hit',
	'he was one hp',
	'n1',
	'lucky',
	'what a round',
	'unlucky',
	'nt',
];
export const ACE_LINES: Lines = ['ACE!', 'omg', 'what was that', 'insane', 'clip that'];
export const TEAM_LINES: Lines = [
	'rush B',
	'eco this one',
	'full buy',
	'smoke mid pls',
	'one more',
	'stack A',
	'play for picks',
	'save if we lose the site',
];
export const END_LINES: Lines = [
	'gg',
	'gg wp',
	'ggwp',
	'well played',
	'gg, close one',
	'good game',
];
export const KICKED_LINES: Lines = [
	'why did you kick me??',
	'ok I got kicked, what did I do',
	'back again, dont kick me pls',
];
