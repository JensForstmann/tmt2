/** The invented tournament: creates the matches of the demo, so there is always something to see. */
import { IMatchCreateDto, IElectionStep, getErrorMessage } from '../../common';
import * as ManagedGameServers from '../../backend/src/managedGameServers';
import * as MatchService from '../../backend/src/matchService';
import * as Presets from '../../backend/src/presets';
import { console, fastForward, getNow, getRealNow, setOffset, setTimeout } from './clock';
import { callAdmin, getMatch } from './sim/ai';
import { chance, integer, pick, shuffle } from './sim/random';
import { createTeamDto, TEAM_NAMES } from './sim/rosters';
import * as World from './sim/world';

const RCON_PASSWORD = 'demo-rcon';
/** Private addresses (RFC 1918), so they never belong to a server on the internet. */
const SERVERS = [11, 12, 13, 14, 15, 16].map((n) => ({ ip: `172.16.0.${n}`, port: 27015 }));

const PASSTHROUGH = 'demo-tournament';
/** There are always this many matches of the tournament ... */
const LIVE_MATCHES = 3;
/** ... and at least this many free game servers for the matches of the visitor. */
const FREE_SERVERS = 2;

const MINUTE = 60_000;

const MAP_POOL = [
	'de_ancient',
	'de_anubis',
	'de_dust2',
	'de_inferno',
	'de_mirage',
	'de_nuke',
	'de_vertigo',
];

const ban = (who: 'TEAM_A' | 'TEAM_B'): IElectionStep => ({ map: { mode: 'BAN', who } });

const BEST_OF_1: IElectionStep[] = [
	ban('TEAM_A'),
	ban('TEAM_B'),
	ban('TEAM_A'),
	ban('TEAM_B'),
	ban('TEAM_A'),
	ban('TEAM_B'),
	{ map: { mode: 'RANDOM_PICK' }, side: { mode: 'KNIFE' } },
];

const BEST_OF_3: IElectionStep[] = [
	ban('TEAM_A'),
	ban('TEAM_B'),
	{ map: { mode: 'PICK', who: 'TEAM_A' }, side: { mode: 'PICK', who: 'TEAM_B' } },
	{ map: { mode: 'PICK', who: 'TEAM_B' }, side: { mode: 'PICK', who: 'TEAM_A' } },
	ban('TEAM_A'),
	ban('TEAM_B'),
	{ map: { mode: 'RANDOM_PICK' }, side: { mode: 'KNIFE' } },
];

const createMatchDto = (
	teamA: string,
	teamB: string,
	electionSteps: IElectionStep[]
): IMatchCreateDto => ({
	passthrough: PASSTHROUGH,
	mapPool: MAP_POOL,
	teamA: createTeamDto(teamA),
	teamB: createTeamDto(teamB),
	electionSteps,
	gameServer: null,
	// same as in the default preset
	rconCommands: Presets.getAll()[0]?.data.rconCommands,
	matchEndAction: 'NONE',
});

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const getLiveMatches = () =>
	MatchService.getAllLive().filter((match) => match.passthrough === PASSTHROUGH);

const createNextMatch = async () => {
	const busy = getLiveMatches().flatMap((match) => [match.teamA.name, match.teamB.name]);
	const [teamA, teamB] = shuffle(TEAM_NAMES.filter((name) => !busy.includes(name)));
	if (teamA && teamB) {
		await MatchService.create(
			createMatchDto(teamA, teamB, shuffle([BEST_OF_1, BEST_OF_3])[0] ?? BEST_OF_1)
		);
	}
};

/** Starts a new match some time after another one is over. */
export const startDirector = async () => {
	for (;;) {
		await wait(MINUTE);
		const freeServers = ManagedGameServers.getAll().filter((s) => s.canBeUsed && !s.usedBy);
		if (getLiveMatches().length < LIVE_MATCHES && freeServers.length > FREE_SERVERS) {
			try {
				await createNextMatch();
			} catch (err) {
				console.warn(`Cannot create the next match: ${getErrorMessage(err)}`);
			}
		}
	}
};

const createPassword = (prefix: string) => `${prefix}-${integer(1000, 9999)}`;

/**
 * Passwords and CSTV settings of the game servers (one item per server). They are different in every
 * world, but all variants always exist: with and without password, and none, one or two CSTV servers.
 */
const createServerSettings = (): Record<string, string>[] => {
	const openServers = integer(1, 2);
	const passwords = shuffle(
		SERVERS.map((_, i) => (i < openServers ? '' : createPassword('lan')))
	);
	const tvVariants = shuffle([
		{ tv: true, tv1: false },
		{ tv: true, tv1: false },
		{ tv: true, tv1: true },
		{ tv: true, tv1: true },
		{ tv: false, tv1: true },
		{ tv: false, tv1: false },
	]);
	return SERVERS.map((_, i) => {
		const { tv, tv1 } = tvVariants[i % tvVariants.length] ?? { tv: true, tv1: false };
		return {
			sv_password: passwords[i] ?? '',
			tv_enable: String(tv),
			tv_password: chance(0.5) ? createPassword('tv') : '',
			tv_delay: pick(['30', '60', '90', '105', '120']),
			tv_enable1: String(tv1),
			tv_password1: chance(0.5) ? createPassword('cast') : '',
			// usually for casters and observers, who need less delay
			tv_delay1: pick(['0', '5', '10', '15']),
		};
	});
};

/** Creates a new world. What happened before the visitor came is played in fast-forward. */
export const createWorld = async () => {
	const settings = createServerSettings();
	SERVERS.forEach(({ ip, port }, i) => {
		World.addServer(ip, port, RCON_PASSWORD, settings[i]);
		ManagedGameServers.add({
			ip,
			port,
			rconPassword: RCON_PASSWORD,
			canBeUsed: true,
			usedBy: null,
		});
	});

	/** minutes before now -> what happened */
	const history: [number, () => Promise<unknown>][] = [
		[
			46,
			() =>
				MatchService.create(createMatchDto('Null Pointers', 'Smoke Criminals', BEST_OF_3)),
		],
		[38, () => MatchService.create(createMatchDto('Eco Warriors', 'Team Lurkers', BEST_OF_1))],
		[15, () => MatchService.create(createMatchDto('Bomb Squad', 'Dust Bunnies', BEST_OF_1))],
		[1, () => MatchService.create(createMatchDto('Lag Legends', 'Clutch Kickers', BEST_OF_3))],
		[
			0.7,
			() => {
				// a match which needs the attention of the admin
				const server = World.getServers().find(
					(s) => getMatch(s)?.teamA.name === 'Bomb Squad'
				);
				const player = server?.players[0];
				if (server && player) {
					callAdmin(server, player);
				}
				return Promise.resolve();
			},
		],
	];
	setOffset(-(history[0]?.[0] ?? 0) * MINUTE);
	World.start();
	history.forEach(([minutes, action]) => {
		setTimeout(() => void action(), getRealNow() - minutes * MINUTE - getNow());
	});
	await fastForward(() => getNow() >= getRealNow());
};
