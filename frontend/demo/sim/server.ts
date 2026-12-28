/**
 * A simulated CS2 server: executes RCON commands, plays rounds and writes the same log lines as a
 * real server. It knows nothing about TMT.
 */
import { getCurrentTeamSideAndRoundSwitch, IMatchMap } from '../../../common';
import { Date, getNow } from '../clock';
import { between, chance, integer, pick, pickOrUndefined, shuffle } from './random';
import { Bomb, Equipment, FeedEntry, Side, SimPlayer, SimServer } from './types';
import { CHEAP_WEAPONS, getWeapon, GRENADES, PISTOLS as BUYABLE_PISTOLS, RIFLES } from './weapons';

const DEFAULT_CVARS = {
	hostname: 'TMT Demo Server',
	sv_password: '',
	game_type: '0',
	game_mode: '1',
	sv_game_mode_flags: '0',
	sv_skirmish_id: '0',
	sv_cheats: 'false',
	sv_gravity: '800',
	mp_autokick: 'true',
	mp_autoteambalance: 'true',
	mp_limitteams: '2',
	mp_friendlyfire: 'true',
	mp_maxrounds: '24',
	mp_overtime_enable: 'true',
	mp_overtime_maxrounds: '6',
	mp_overtime_startmoney: '10000',
	mp_match_can_clinch: 'true',
	mp_freezetime: '15',
	mp_team_intro_time: '6.500000',
	mp_round_restart_delay: '7',
	mp_match_restart_delay: '20',
	mp_roundtime: '1.920000',
	mp_roundtime_defuse: '1.920000',
	mp_roundtime_hostage: '1.920000',
	mp_c4timer: '40',
	mp_startmoney: '800',
	mp_maxmoney: '16000',
	mp_give_player_c4: 'true',
	mp_ct_default_secondary: 'weapon_hkp2000',
	mp_t_default_secondary: 'weapon_glock',
	mp_team_timeout_time: '30',
	mp_team_timeout_max: '4',
	mp_warmuptime: '600',
	mp_warmup_pausetimer: 'false',
	mp_teamname_1: '',
	mp_teamname_2: '',
	mp_logdetail: '0',
	mp_logdetail_items: 'false',
	mp_logmoney: 'false',
	mp_backup_round_file: 'backup',
	mp_backup_round_auto: 'true',
	mp_backup_restore_load_autopause: 'true',
	mp_backup_round_file_pattern:
		'%prefix%_%date%_%time%_%team1%_%team2%_%map%_round%round%_score_%score1%_%score2%.txt',
	tv_enable: 'true',
	tv_port: '27020',
	tv_password: '',
	tv_delay: '105',
	tv_enable1: 'false',
	tv_port1: '27021',
	tv_password1: '',
	tv_delay1: '0',
	bot_quota: '0',
	bot_difficulty: '3',
};

const MAPS = [
	'ar_baggage',
	'ar_shoots',
	'cs_italy',
	'cs_office',
	'de_ancient',
	'de_anubis',
	'de_dust2',
	'de_inferno',
	'de_mirage',
	'de_nuke',
	'de_overpass',
	'de_train',
	'de_vertigo',
];

const KNOWN_CVAR_PREFIX = /^(mp|sv|tv|bot|cash|ammo|cl|host|net|r|weapon|ff|spec|cs|game)_\w+$/;

const HIT_GROUPS = ['chest', 'chest', 'stomach', 'left arm', 'right arm', 'left leg', 'right leg'];

export const createServer = (
	ip: string,
	port: number,
	password: string,
	config: Record<string, string>
): SimServer => ({
	ip,
	port,
	password,
	config,
	cvars: { ...DEFAULT_CVARS, ...config },
	aliases: {},
	logAddresses: [],
	phase: 'WARMUP',
	phaseEndsAt: null,
	map: 'de_dust2',
	isPaused: false,
	timeout: null,
	timeoutsLeft: { CT: 4, TERRORIST: 4 },
	restartAt: null,
	scoreCt: 0,
	scoreT: 0,
	lossBonus: { CT: 1, TERRORIST: 1 },
	gameStartedAt: getNow(),
	roundStartedAt: getNow(),
	nextActionAt: 0,
	bomb: null,
	bombCarrierId: null,
	players: [],
	tasks: [],
	backups: [],
	feed: [],
	lastId: 0,
	isAutopilot: true,
	plan: null,
	nextIdeaAt: getNow() + 30_000,
	needsHelp: null,
	emptySinceAt: null,
});

const outbox = new WeakMap<SimServer, string[]>();
export const takeLogLines = (server: SimServer) => {
	const lines = outbox.get(server) ?? [];
	outbox.delete(server);
	return lines;
};

const pad = (value: number, length = 2) => value.toString().padStart(length, '0');

const log = (server: SimServer, line: string) => {
	const d = new Date();
	const date = `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()}`;
	const time = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
	const lines = outbox.get(server) ?? [];
	lines.push(`${date} - ${time}.${pad(d.getMilliseconds(), 3)} - ${line}`);
	outbox.set(server, lines);
};

const FEED_LENGTH = 300;
const addToFeed = (
	server: SimServer,
	kind: FeedEntry['kind'],
	text: string,
	player?: SimPlayer,
	isTeamChat = false
) => {
	server.feed.push({
		id: ++server.lastId,
		shownAt: getNow(),
		kind,
		text,
		name: player?.name ?? null,
		side: player?.side ?? null,
		isTeamChat,
	});
	server.feed.splice(0, server.feed.length - FEED_LENGTH);
};

const ref = (p: SimPlayer) => `"${p.name}<${p.id}><${p.steamId}><${p.side}>"`;
const position = () => `[${integer(-2000, 2000)} ${integer(-2000, 2000)} ${integer(-400, 100)}]`;

export const getPlayer = (server: SimServer, id: number | null) =>
	server.players.find((p) => p.id === id);
const getAlive = (server: SimServer, side: Side) =>
	server.players.filter((p) => p.alive && p.side === side);
const getOtherSide = (side: Side): Side => (side === 'CT' ? 'TERRORIST' : 'CT');

const getNumber = (server: SimServer, cvar: keyof typeof DEFAULT_CVARS) => {
	const value = parseFloat(server.cvars[cvar] ?? '');
	return isNaN(value) ? parseFloat(DEFAULT_CVARS[cvar]) : value;
};
const isEnabled = (server: SimServer, cvar: keyof typeof DEFAULT_CVARS) =>
	server.cvars[cvar] === 'true';

const roundsPlayed = (server: SimServer) => server.scoreCt + server.scoreT;

/** The team which started as CT is team 1 (mp_teamname_1). */
const isSwitched = (server: SimServer, rounds: number) =>
	getCurrentTeamSideAndRoundSwitch({
		startAsCtTeam: 'TEAM_A',
		score: { teamA: rounds, teamB: 0 },
		maxRounds: getNumber(server, 'mp_maxrounds'),
		overTimeEnabled: isEnabled(server, 'mp_overtime_enable'),
		overTimeMaxRounds: getNumber(server, 'mp_overtime_maxrounds'),
	} as IMatchMap).currentCtTeamAB === 'TEAM_B';

const getTeamName = (server: SimServer, side: Side) => {
	const isTeam1 = (side === 'CT') !== isSwitched(server, roundsPlayed(server));
	const name = isTeam1 ? server.cvars.mp_teamname_1 : server.cvars.mp_teamname_2;
	if (name) {
		return name;
	}
	return side === 'CT' ? 'Counter-Terrorists' : 'Terrorists';
};

// ---------------------------------------- players ----------------------------------------

export const playerSay = (
	server: SimServer,
	player: SimPlayer,
	text: string,
	isTeamChat = false
) => {
	const message = text.replace(/["\r\n]/g, '').trim();
	if (message) {
		log(server, `${ref(player)} say${isTeamChat ? '_team' : ''} "${message}"`);
		addToFeed(server, 'PLAYER', message, player, isTeamChat);
	}
};

export const joinServer = (server: SimServer, player: SimPlayer) => {
	if (server.players.some((p) => p.steamId === player.steamId)) {
		return;
	}
	player.id = ++server.lastId;
	const isNextRound = server.phase === 'LIVE' || server.phase === 'ROUND_OVER';
	equip(server, player);
	player.alive = !isNextRound;
	player.money = getNumber(server, 'mp_startmoney');
	server.players.push(player);
	const unassigned = `"${player.name}<${player.id}><${player.steamId}><>"`;
	log(server, `${unassigned} connected, address "172.16.1.${integer(2, 250)}:27005"`);
	log(server, `${unassigned} STEAM USERID validated`);
	log(server, `${unassigned} entered the game`);
	logSwitch(server, player, 'Unassigned');
	addToFeed(server, 'INFO', `${player.name} joined the game`);
};

export const leaveServer = (server: SimServer, player: SimPlayer, reason: string) => {
	if (!server.players.includes(player)) {
		return;
	}
	log(server, `${ref(player)} disconnected (reason "${reason}")`);
	addToFeed(server, 'INFO', `${player.name} left the game`);
	if (player.alive && server.phase === 'LIVE') {
		log(server, `${ref(player)} ${position()} committed suicide with "world"`);
	}
	player.alive = false;
	server.players = server.players.filter((p) => p !== player);
	server.tasks = server.tasks.filter(
		(task) => task.type === 'JOIN' || task.playerId !== player.id
	);
	if (server.phase === 'LIVE') {
		dropBomb(server, player);
		checkElimination(server);
	}
};

const logSwitch = (server: SimServer, player: SimPlayer, from: string) => {
	log(
		server,
		`"${player.name}<${player.id}><${player.steamId}>" switched from team <${from}> to <${player.side}>`
	);
};

export const switchSide = (server: SimServer, player: SimPlayer, side: Side) => {
	if (player.side !== side) {
		const from = player.side;
		player.side = side;
		logSwitch(server, player, from);
	}
};

const swapSides = (server: SimServer) => {
	server.players.forEach((p) => switchSide(server, p, getOtherSide(p.side)));
};

const getKnife = (player: SimPlayer) => (player.side === 'CT' ? 'knife' : 'knife_t');
const getBestWeapon = (player: SimPlayer) => player.primary ?? player.secondary ?? getKnife(player);

/** Gives the player the default equipment. */
const equip = (server: SimServer, player: SimPlayer) => {
	const secondary =
		server.cvars[player.side === 'CT' ? 'mp_ct_default_secondary' : 'mp_t_default_secondary'];
	player.primary = null;
	player.secondary = secondary ? secondary.replace(/^weapon_/, '') : null;
	player.grenades = [];
	player.armor = 0;
	player.helmet = false;
	player.defuser = false;
};

/** The player spawns with the default equipment. */
const spawn = (server: SimServer, player: SimPlayer) => {
	equip(server, player);
	player.alive = true;
	log(server, `${ref(player)} picked up "knife"`);
	if (player.secondary) {
		log(server, `${ref(player)} picked up "${player.secondary}"`);
	}
};

const changeMoney = (server: SimServer, player: SimPlayer, change: number, purchase = '') => {
	const before = player.money;
	const amount =
		change > 0 ? Math.min(change, getNumber(server, 'mp_maxmoney') - before) : change;
	if (amount === 0) {
		return;
	}
	player.money += amount;
	log(
		server,
		`${ref(player)} money change ${before}${amount < 0 ? '-' : '+'}${Math.abs(amount)} = $${player.money} (tracked)${purchase && ` (purchase: ${purchase})`}`
	);
};

const buy = (server: SimServer, player: SimPlayer) => {
	const { side } = player;
	const purchase = (name: string, price: number, pickedUpAs = name) => {
		if (player.money < price) {
			return false;
		}
		const isItem = name.startsWith('item_');
		log(server, `${ref(player)} purchased "${name}"`);
		changeMoney(server, player, -price, isItem ? name : `weapon_${name}`);
		log(server, `${ref(player)} picked up "${pickedUpAs}"`);
		return true;
	};
	const purchaseWeapon = (name: string) => purchase(name, getWeapon(name).price);
	const purchaseArmor = () => {
		if (
			(!player.helmet || player.armor < 60) &&
			purchase('item_assaultsuit', 1000, 'vesthelm')
		) {
			player.armor = 100;
			player.helmet = true;
		} else if (player.armor < 60 && purchase('item_kevlar', 650, 'vest')) {
			player.armor = 100;
		}
	};
	const purchaseGrenades = (count: number) => {
		for (const { name, price } of shuffle(GRENADES[side]).slice(0, count)) {
			if (!player.grenades.includes(name) && purchase(name, price)) {
				player.grenades.push(name);
			}
		}
	};

	const isPistolRound = roundsPlayed(server) % (getNumber(server, 'mp_maxrounds') / 2) === 0;
	if (isPistolRound && player.money <= 1000) {
		if (chance(0.5) && purchase('item_kevlar', 650, 'vest')) {
			player.armor = 100;
		} else {
			purchaseGrenades(2);
		}
		return;
	}
	const team = server.players.filter((p) => p.side === side);
	const averageMoney = team.reduce((sum, p) => sum + p.money, 0) / team.length;
	if (!player.primary) {
		if (player.money >= 6000 && player.skill > 0.6 && chance(0.4) && purchaseWeapon('awp')) {
			player.primary = 'awp';
		} else if (player.money >= 3700) {
			const rifle = pick(RIFLES[side]);
			player.primary = purchaseWeapon(rifle) ? rifle : null;
		} else if (averageMoney > 2200 && averageMoney < 3700 && chance(0.6)) {
			const weapon = pick(CHEAP_WEAPONS[side]);
			player.primary = purchaseWeapon(weapon) ? weapon : null;
		}
	}
	if (player.primary) {
		purchaseArmor();
		purchaseGrenades(player.money > 1500 ? 4 : 2);
		if (side === 'CT' && !player.defuser && player.money > 800 && chance(0.7)) {
			player.defuser = purchase('item_defuser', 400, 'defuser');
		}
	} else if (player.money > 1200 && chance(0.4)) {
		const pistol = pick(BUYABLE_PISTOLS[side]);
		player.secondary = purchaseWeapon(pistol) ? pistol : player.secondary;
	}
};

const leaveBuyzone = (server: SimServer, player: SimPlayer) => {
	const items = [
		`weapon_${getKnife(player)}`,
		player.secondary && `weapon_${player.secondary}`,
		player.primary && `weapon_${player.primary}`,
		...player.grenades.map((name) => `weapon_${name}`),
		server.bombCarrierId === player.id && 'weapon_c4',
		player.defuser && 'defuser',
		player.armor > 0 && `kevlar(${player.armor})`,
		player.helmet && 'helmet',
		server.bombCarrierId === player.id && 'C4',
	].filter(Boolean);
	log(server, `${ref(player)} left buyzone with [ ${items.join(' ')} ]`);
};

// ---------------------------------------- phases ----------------------------------------

const logStatus = (server: SimServer) => {
	log(server, `MatchStatus: Team playing "CT": ${getTeamName(server, 'CT')}`);
	log(server, `MatchStatus: Team playing "TERRORIST": ${getTeamName(server, 'TERRORIST')}`);
	log(
		server,
		`MatchStatus: Score: ${server.scoreCt}:${server.scoreT} on map "${server.map}" RoundsPlayed: ${roundsPlayed(server)}`
	);
};

/** Some of the values of CS2, they are logged at every start of the freeze time. */
const logRoundStats = (server: SimServer) => {
	const format = (values: (string | number)[]) =>
		values.map((value, i) => value.toString().padStart(i === 0 ? 20 : 7)).join(',');
	log(server, 'JSON_BEGIN{');
	log(server, '"name": "round_stats",');
	log(server, `"round_number" : "${roundsPlayed(server) + 1}",`);
	log(server, `"fields" : "${format(['accountid', 'team', 'money', 'kills', 'deaths'])}"`);
	log(server, '"players" : {');
	server.players.forEach((player) => {
		const accountId = /\d+(?=\]$)/.exec(player.steamId)?.[0] ?? 0;
		const team = player.side === 'CT' ? 3 : 2;
		log(
			server,
			`"player_${player.id}" : "${format([accountId, team, player.money, player.kills, player.deaths])}"`
		);
	});
	log(server, '}}JSON_END');
};

const loadMap = (server: SimServer, map: string) => {
	server.phase = 'LOADING';
	server.phaseEndsAt = getNow() + 5000;
	server.map = map;
	server.restartAt = null;
	server.isPaused = false;
	server.timeout = null;
	server.scoreCt = 0;
	server.scoreT = 0;
	server.bomb = null;
	server.bombCarrierId = null;
	server.tasks = server.tasks.filter((task) => task.type === 'JOIN' || task.type === 'LEAVE');
	server.plan = null;
	log(server, `Loading map "${map}"`);
	addToFeed(server, 'INFO', `Changing map to ${map}`);
};

const startWarmup = (server: SimServer) => {
	server.phase = 'WARMUP';
	server.phaseEndsAt = null;
	server.scoreCt = 0;
	server.scoreT = 0;
	log(server, `Started map "${server.map}"`);
	server.players.forEach((player) => {
		log(server, `"${player.name}<${player.id}><${player.steamId}><>" entered the game`);
		logSwitch(server, player, 'Unassigned');
		equip(server, player);
		player.alive = true;
		player.health = 100;
	});
	log(server, 'World triggered "Warmup_Start"');
};

const restartGame = (server: SimServer) => {
	server.restartAt = null;
	server.scoreCt = 0;
	server.scoreT = 0;
	server.gameStartedAt = getNow();
	const timeouts = getNumber(server, 'mp_team_timeout_max');
	server.timeoutsLeft = { CT: timeouts, TERRORIST: timeouts };
	server.timeout = null;
	server.isPaused = false;
	server.players.forEach((player) => {
		player.kills = 0;
		player.deaths = 0;
	});
	resetEconomy(server, getNumber(server, 'mp_startmoney'));
	log(server, `World triggered "Match_Start" on "${server.map}"`);
	startFreezeTime(server);
};

const resetEconomy = (server: SimServer, money: number) => {
	server.lossBonus = { CT: 1, TERRORIST: 1 };
	server.players.forEach((player) => {
		player.money = money;
		player.alive = false; // gets the default equipment with the next spawn
	});
};

const saveBackup = (server: SimServer) => {
	const d = new Date();
	const values: Record<string, string> = {
		prefix: server.cvars.mp_backup_round_file ?? 'backup',
		date: `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`,
		time: `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`,
		map: server.map.replace(/\W/g, '_'),
		round: pad(roundsPlayed(server)),
		score1: server.scoreCt.toString(),
		score2: server.scoreT.toString(),
		team1: 'team1',
		team2: 'team2',
	};
	const pattern = server.cvars.mp_backup_round_file_pattern ?? '';
	server.backups.push({
		file: pattern.replace(/%(\w+)%/g, (_, key: string) => values[key] ?? ''),
		scoreCt: server.scoreCt,
		scoreT: server.scoreT,
		map: server.map,
		money: Object.fromEntries(server.players.map((p) => [p.steamId, p.money])),
		sides: Object.fromEntries(server.players.map((p) => [p.steamId, p.side])),
		equipment: Object.fromEntries(
			server.players.map((p) => [
				p.steamId,
				{
					armor: p.armor,
					helmet: p.helmet,
					defuser: p.defuser,
					primary: p.primary,
					secondary: p.secondary,
					grenades: [...p.grenades],
				},
			])
		),
	});
	server.backups.splice(0, server.backups.length - 60);
};

const startFreezeTime = (server: SimServer, isRestored = false) => {
	const now = getNow();
	server.phase = 'FREEZE';
	server.bomb = null;
	server.bombCarrierId = null;
	server.tasks = server.tasks.filter((t) => t.type !== 'BUY' && t.type !== 'LEAVE_BUYZONE');

	log(server, 'Starting Freeze period');
	logRoundStats(server);
	server.players.forEach((player) => {
		if (!player.alive) {
			spawn(server, player);
		}
		player.health = 100;
		player.damageBy = {};
		player.roundKills = 0;
		if (player.money > 0) {
			server.tasks.push({
				type: 'BUY',
				dueAt: now + between(1500, 9000),
				playerId: player.id,
			});
		}
	});
	if (isEnabled(server, 'mp_give_player_c4')) {
		giveBomb(server, pickOrUndefined(getAlive(server, 'TERRORIST')));
	}
	logStatus(server);
	if (!isRestored && isEnabled(server, 'mp_backup_round_auto')) {
		saveBackup(server);
	}

	const half = getNumber(server, 'mp_maxrounds') / 2;
	const hasIntro = roundsPlayed(server) === 0 || roundsPlayed(server) === half;
	const intro = hasIntro ? getNumber(server, 'mp_team_intro_time') : 0;
	const freezeTime = (getNumber(server, 'mp_freezetime') + intro) * 1000;
	if (server.timeout) {
		startTimeout(server, server.timeout.side);
	} else {
		server.phaseEndsAt = server.isPaused ? null : now + freezeTime;
	}
};

const startTimeout = (server: SimServer, side: Side) => {
	server.timeout = { side, isActive: true };
	server.phaseEndsAt = getNow() + getNumber(server, 'mp_team_timeout_time') * 1000;
};

const startRound = (server: SimServer) => {
	const now = getNow();
	server.phase = 'LIVE';
	server.roundStartedAt = now;
	server.nextActionAt = now + between(6000, 14000);
	const isHostageMap = server.map.startsWith('cs_');
	const minutes =
		getNumber(server, isHostageMap ? 'mp_roundtime_hostage' : 'mp_roundtime_defuse') ||
		getNumber(server, 'mp_roundtime');
	server.phaseEndsAt = now + Math.floor(minutes * 60) * 1000;
	log(server, 'World triggered "Round_Start"');
	server.players.forEach((player) => {
		server.tasks.push({
			type: 'LEAVE_BUYZONE',
			dueAt: now + between(500, 4000),
			playerId: player.id,
		});
	});
};

const WIN_REWARD = 3250;
const BOMB_WIN_REWARD = 3500;

const endRound = (
	server: SimServer,
	winner: Side,
	reason:
		| 'SFUI_Notice_CTs_Win'
		| 'SFUI_Notice_Terrorists_Win'
		| 'SFUI_Notice_Target_Saved'
		| 'SFUI_Notice_Target_Bombed'
		| 'SFUI_Notice_Bomb_Defused'
) => {
	if (server.phase !== 'LIVE') {
		return;
	}
	server.phase = 'ROUND_OVER';
	server.phaseEndsAt = getNow() + getNumber(server, 'mp_round_restart_delay') * 1000;
	const loser = getOtherSide(winner);
	const winnerName = getTeamName(server, winner); // before the score changes (switch of the sides)
	if (winner === 'CT') {
		server.scoreCt++;
	} else {
		server.scoreT++;
	}
	log(
		server,
		`Team "${winner}" triggered "${reason}" (CT "${server.scoreCt}") (T "${server.scoreT}")`
	);
	for (const side of ['CT', 'TERRORIST'] as const) {
		const score = side === 'CT' ? server.scoreCt : server.scoreT;
		const count = server.players.filter((p) => p.side === side).length;
		log(server, `Team "${side}" scored "${score}" with "${count}" players`);
	}
	logStatus(server);
	log(server, 'World triggered "Round_End"');
	addToFeed(server, 'INFO', `${winnerName} won the round`);

	if (getNumber(server, 'mp_startmoney') > 0) {
		const isBomb = reason.includes('Bomb');
		server.players.forEach((player) => {
			const lossReward = 1400 + 500 * Math.min(4, server.lossBonus[loser]);
			const reward =
				player.side === winner ? (isBomb ? BOMB_WIN_REWARD : WIN_REWARD) : lossReward;
			changeMoney(server, player, reward);
		});
		server.lossBonus[winner] = Math.max(0, server.lossBonus[winner] - 1);
		server.lossBonus[loser] = Math.min(4, server.lossBonus[loser] + 1);
	}

	if (isGameOver(server)) {
		const minutes = Math.round((getNow() - server.gameStartedAt) / 60_000);
		log(
			server,
			`Game Over: competitive  ${server.map} score ${server.scoreCt}:${server.scoreT} after ${minutes} min`
		);
		server.phase = 'GAME_OVER';
		server.phaseEndsAt = null;
	}
};

const isGameOver = (server: SimServer) => {
	const rounds = roundsPlayed(server);
	const maxRounds = getNumber(server, 'mp_maxrounds');
	const best = Math.max(server.scoreCt, server.scoreT);
	if (rounds <= maxRounds) {
		const canClinch = isEnabled(server, 'mp_match_can_clinch');
		if (canClinch && best > maxRounds / 2) {
			return true;
		}
		if (rounds < maxRounds) {
			return false;
		}
		const isDraw = server.scoreCt === server.scoreT;
		return !isDraw || !isEnabled(server, 'mp_overtime_enable');
	}
	const overtimeRounds = getNumber(server, 'mp_overtime_maxrounds');
	const overtime = Math.ceil((rounds - maxRounds) / overtimeRounds);
	return best > maxRounds / 2 + (overtime * overtimeRounds) / 2;
};

const startNextRound = (server: SimServer) => {
	const rounds = roundsPlayed(server);
	const maxRounds = getNumber(server, 'mp_maxrounds');
	const hasSwitched = isSwitched(server, rounds) !== isSwitched(server, rounds - 1);
	if (hasSwitched) {
		swapSides(server);
		[server.scoreCt, server.scoreT] = [server.scoreT, server.scoreCt];
	}
	if (rounds >= maxRounds) {
		const overtimeHalf = getNumber(server, 'mp_overtime_maxrounds') / 2;
		if ((rounds - maxRounds) % overtimeHalf === 0) {
			resetEconomy(server, getNumber(server, 'mp_overtime_startmoney'));
		}
	} else if (hasSwitched) {
		resetEconomy(server, getNumber(server, 'mp_startmoney'));
	}
	startFreezeTime(server);
};

// ---------------------------------------- round ----------------------------------------

const giveBomb = (server: SimServer, player: SimPlayer | undefined) => {
	server.bombCarrierId = player?.id ?? null;
	if (player) {
		log(server, `${ref(player)} picked up "c4"`);
		log(server, `${ref(player)} triggered "Got_The_Bomb"`);
	}
};

const dropBomb = (server: SimServer, player: SimPlayer) => {
	if (server.bombCarrierId === player.id) {
		log(server, `${ref(player)} triggered "Dropped_The_Bomb"`);
		giveBomb(server, pickOrUndefined(getAlive(server, 'TERRORIST')));
	}
};

/** Ends the round if nobody of a team is alive. Returns true if the round is over. */
const checkElimination = (server: SimServer) => {
	if (getAlive(server, 'CT').length === 0) {
		endRound(server, 'TERRORIST', 'SFUI_Notice_Terrorists_Win');
	} else if (getAlive(server, 'TERRORIST').length === 0 && !server.bomb?.isPlanted) {
		endRound(server, 'CT', 'SFUI_Notice_CTs_Win');
	}
	return server.phase !== 'LIVE';
};

const attack = (
	server: SimServer,
	attacker: SimPlayer,
	victim: SimPlayer,
	weapon: string,
	baseDamage: number,
	hitGroup: string
) => {
	const damage = Math.max(1, Math.round(baseDamage));
	const armorDamage = victim.armor > 0 ? Math.min(victim.armor, Math.ceil(damage / 6)) : 0;
	const dealt = Math.min(victim.health, damage);
	victim.health -= dealt;
	victim.armor -= armorDamage;
	victim.damageBy[attacker.id] = (victim.damageBy[attacker.id] ?? 0) + dealt;
	log(
		server,
		`${ref(attacker)} ${position()} attacked ${ref(victim)} ${position()} with "${weapon}" (damage "${damage}") (damage_armor "${armorDamage}") (health "${victim.health}") (armor "${victim.armor}") (hitgroup "${hitGroup}")`
	);
	if (victim.health > 0) {
		return;
	}

	const isHeadshot = hitGroup === 'head';
	const flags = [
		isHeadshot && 'headshot',
		weapon === 'awp' && chance(0.08) && 'noscope',
		!weapon.startsWith('knife') && chance(0.05) && 'penetrated',
		!weapon.startsWith('knife') && chance(0.06) && 'throughsmoke',
		chance(0.02) && 'attackerblind',
		chance(0.02) && 'attackerinair',
	].filter(Boolean);
	log(
		server,
		`${ref(attacker)} ${position()} killed ${ref(victim)} ${position()} with "${weapon}"${flags.length > 0 ? ` (${flags.join(' ')})` : ''}`
	);
	addToFeed(
		server,
		'KILL',
		`${attacker.name} [${weapon}${isHeadshot ? ', headshot' : ''}] ${victim.name}`,
		attacker
	);
	const assistant = server.players.find(
		(p) => p !== attacker && p.side === attacker.side && (victim.damageBy[p.id] ?? 0) > 25
	);
	if (assistant) {
		log(server, `${ref(assistant)} assisted killing ${ref(victim)}`);
	} else if (chance(0.08)) {
		const flasher = pickOrUndefined(
			getAlive(server, attacker.side).filter((p) => p !== attacker)
		);
		if (flasher) {
			log(server, `${ref(flasher)} flash-assisted killing ${ref(victim)}`);
		}
	}
	attacker.kills++;
	attacker.roundKills++;
	victim.deaths++;
	victim.alive = false;
	if (getNumber(server, 'mp_startmoney') > 0) {
		changeMoney(server, attacker, getWeapon(weapon).killReward);
	}
	dropBomb(server, victim);
};

const shoot = (server: SimServer, attacker: SimPlayer, victim: SimPlayer) => {
	const weapon = getBestWeapon(attacker);
	const isKnife = weapon.startsWith('knife');
	const isHeadshot = !isKnife && weapon !== 'awp' && chance(0.1 + attacker.skill * 0.2);
	const { damage } = getWeapon(weapon);
	const noArmor = victim.armor > 0 ? 1 : 1.25;
	attack(
		server,
		attacker,
		victim,
		weapon,
		damage * noArmor * between(0.8, 1.15) * (isHeadshot ? 3.8 : 1),
		isHeadshot ? 'head' : isKnife ? 'generic' : (pickOrUndefined(HIT_GROUPS) ?? 'chest')
	);
};

/** A duel: usually one of both dies, sometimes both get away. */
const duel = (server: SimServer) => {
	const ct = pickOrUndefined(getAlive(server, 'CT'));
	const t = pickOrUndefined(getAlive(server, 'TERRORIST'));
	if (!ct || !t) {
		return;
	}
	const strength = (p: SimPlayer) =>
		getWeapon(getBestWeapon(p)).power * (0.4 + p.skill) * (0.5 + p.health / 200);
	const isCtBetter = chance(strength(ct) / (strength(ct) + strength(t)));
	const [winner, loser] = isCtBetter ? [ct, t] : [t, ct];
	for (let hits = chance(0.4) ? integer(1, 2) : 0; hits > 0 && winner.health > 35; hits--) {
		shoot(server, loser, winner);
	}
	if (!winner.alive) {
		return;
	}
	const maxHits = chance(0.8) ? Infinity : integer(1, 2);
	for (let hits = 0; hits < maxHits && loser.alive; hits++) {
		shoot(server, winner, loser);
	}
};

const throwGrenade = (server: SimServer) => {
	const thrower = pickOrUndefined(server.players.filter((p) => p.alive && p.grenades.length > 0));
	const grenade = thrower?.grenades.pop();
	if (!thrower || !grenade) {
		return;
	}
	const enemies = shuffle(getAlive(server, getOtherSide(thrower.side)));
	const loggedAs = grenade === 'incgrenade' ? 'molotov' : grenade;
	const entity = integer(100, 900);
	const suffix = grenade === 'flashbang' ? ` flashbang entindex ${entity})` : '';
	log(server, `${ref(thrower)} threw ${loggedAs} ${position()}${suffix}`);
	if (grenade === 'flashbang') {
		enemies.slice(0, integer(0, 2)).forEach((victim) => {
			log(
				server,
				`${ref(victim)} blinded for ${between(0.5, 4.5).toFixed(2)} by ${ref(thrower)} from flashbang entindex ${entity} `
			);
		});
	} else if (grenade === 'hegrenade' && enemies[0] && chance(0.6)) {
		attack(server, thrower, enemies[0], 'hegrenade', between(8, 55), 'generic');
	} else if (loggedAs === 'molotov' && enemies[0] && chance(0.5)) {
		for (let ticks = integer(1, 4); ticks > 0 && enemies[0].alive; ticks--) {
			attack(server, thrower, enemies[0], 'inferno', between(3, 8), 'generic');
		}
	}
};

const startPlanting = (server: SimServer, carrier: SimPlayer) => {
	const site = pick<Bomb['site']>(['A', 'B']);
	log(server, `${ref(carrier)} triggered "Bomb_Begin_Plant" at bombsite ${site}`);
	const plantedAt = getNow() + 3200;
	server.bomb = {
		site,
		planterId: carrier.id,
		plantedAt,
		isPlanted: false,
		explodesAt: null,
		defuserId: null,
		defusedAt: null,
	};
	server.nextActionAt = plantedAt;
};

const finishPlanting = (server: SimServer, bomb: Bomb) => {
	const planter = getPlayer(server, bomb.planterId);
	if (!planter?.alive) {
		server.bomb = null;
		return;
	}
	bomb.isPlanted = true;
	bomb.explodesAt = getNow() + getNumber(server, 'mp_c4timer') * 1000;
	server.bombCarrierId = null;
	server.phaseEndsAt = null; // the round time no longer matters
	log(server, `${ref(planter)} triggered "Planted_The_Bomb" at bombsite ${bomb.site}`);
	addToFeed(server, 'INFO', `The bomb has been planted at ${bomb.site}`);
	if (getNumber(server, 'mp_startmoney') > 0) {
		changeMoney(server, planter, 300);
	}
};

const startDefusing = (server: SimServer, bomb: Bomb) => {
	const defuser =
		getAlive(server, 'CT').find((p) => p.defuser) ?? pickOrUndefined(getAlive(server, 'CT'));
	if (defuser) {
		const kit = defuser.defuser ? 'With' : 'Without';
		log(server, `${ref(defuser)} triggered "Begin_Bomb_Defuse_${kit}_Kit"`);
		bomb.defuserId = defuser.id;
		bomb.defusedAt = getNow() + (defuser.defuser ? 5000 : 10000);
	}
};

const explode = (server: SimServer) => {
	server.players
		.filter((p) => p.alive && chance(p.side === 'CT' ? 0.35 : 0.15))
		.forEach((player) => {
			log(server, `${ref(player)} ${position()} was killed by the bomb.`);
			log(server, `${ref(player)} ${position()} committed suicide with "world"`);
			player.alive = false;
			player.deaths++;
		});
	endRound(server, 'TERRORIST', 'SFUI_Notice_Target_Bombed');
};

const playRound = (server: SimServer) => {
	const now = getNow();
	const { bomb } = server;
	if (server.players.length < 2) {
		server.nextActionAt = now + 5000;
		return;
	}
	if (bomb && !bomb.isPlanted) {
		finishPlanting(server, bomb);
		server.nextActionAt = now + between(2000, 6000);
		return;
	}
	if (bomb?.explodesAt && now >= bomb.explodesAt) {
		explode(server);
		return;
	}
	if (bomb?.defusedAt && now >= bomb.defusedAt) {
		const defuser = getPlayer(server, bomb.defuserId);
		if (defuser?.alive) {
			log(server, `${ref(defuser)} triggered "Defused_The_Bomb"`);
			endRound(server, 'CT', 'SFUI_Notice_Bomb_Defused');
			return;
		}
		bomb.defusedAt = null;
	}

	if (checkElimination(server)) {
		return;
	}
	const ts = getAlive(server, 'TERRORIST').length;
	const cts = getAlive(server, 'CT').length;
	if (bomb && ts === 0) {
		if (!bomb.defusedAt) {
			startDefusing(server, bomb);
		}
		server.nextActionAt = Math.min(bomb.defusedAt ?? Infinity, bomb.explodesAt ?? Infinity);
		return;
	}
	if (chance(0.45)) {
		throwGrenade(server);
	}
	const secondsPlayed = (now - server.roundStartedAt) / 1000;
	const carrier = getPlayer(server, server.bombCarrierId);
	if (!bomb && carrier?.alive && secondsPlayed > 28 && chance(ts > cts ? 0.5 : 0.22)) {
		startPlanting(server, carrier);
		return;
	}
	const isSaving = bomb && cts < ts - 1;
	if (!isSaving || chance(0.4)) {
		duel(server);
	}
	if (!checkElimination(server)) {
		const isKnifeRound = server.players.every((p) => !p.primary && !p.secondary);
		server.nextActionAt = now + (isKnifeRound ? between(1500, 5000) : between(2500, 10500));
		if (bomb?.explodesAt) {
			server.nextActionAt = Math.min(server.nextActionAt, bomb.explodesAt);
		}
	}
};

/** Everything which is due right now. Called whenever the time given by `getNextDueAt` is reached. */
export const updateServer = (server: SimServer) => {
	const now = getNow();
	const dueTasks = server.tasks.filter((task) => task.dueAt <= now);
	server.tasks = server.tasks.filter((task) => task.dueAt > now);
	dueTasks.forEach((task) => {
		if (task.type === 'JOIN') {
			joinServer(server, task.player);
			return;
		}
		const player = getPlayer(server, task.playerId);
		if (!player) {
			return;
		}
		switch (task.type) {
			case 'SAY':
				playerSay(server, player, task.text, task.isTeamChat);
				break;
			case 'BUY':
				if (server.phase === 'FREEZE' && player.alive) {
					buy(server, player);
				}
				break;
			case 'LEAVE_BUYZONE':
				if (server.phase === 'LIVE' && player.alive) {
					leaveBuyzone(server, player);
				}
				break;
			case 'LEAVE':
				leaveServer(server, player, task.reason);
				break;
		}
	});

	if (server.restartAt !== null && now >= server.restartAt) {
		restartGame(server);
		return;
	}
	if (server.phase === 'LIVE' && now >= server.nextActionAt) {
		playRound(server);
	}
	if (server.phaseEndsAt === null || now < server.phaseEndsAt) {
		return;
	}
	switch (server.phase) {
		case 'OFF':
			loadMap(server, 'de_dust2');
			break;
		case 'LOADING':
			startWarmup(server);
			break;
		case 'FREEZE':
			if (server.timeout?.isActive) {
				const side = server.timeout.side;
				server.timeout = null;
				log(server, `Match pause is disabled - TimeOut${side === 'CT' ? 'CT' : 'T'}s`);
				server.phaseEndsAt = server.isPaused
					? null
					: now + getNumber(server, 'mp_freezetime') * 1000;
			} else {
				startRound(server);
			}
			break;
		case 'LIVE':
			if (!server.bomb) {
				endRound(server, 'CT', 'SFUI_Notice_Target_Saved');
			}
			break;
		case 'ROUND_OVER':
			startNextRound(server);
			break;
	}
};

export const getNextDueAt = (server: SimServer) =>
	Math.min(
		server.phaseEndsAt ?? Infinity,
		server.restartAt ?? Infinity,
		server.phase === 'LIVE' ? server.nextActionAt : Infinity,
		...server.tasks.map((task) => task.dueAt)
	);

// ---------------------------------------- RCON ----------------------------------------

const TIMEOUT_COMMANDS: Record<string, Side | undefined> = {
	timeout_ct_start: 'CT',
	timeout_terrorist_start: 'TERRORIST',
};

const takeTimeout = (server: SimServer, side: Side) => {
	const isPlaying = ['FREEZE', 'LIVE', 'ROUND_OVER'].includes(server.phase);
	if (!isPlaying || server.timeout || server.isPaused || server.timeoutsLeft[side] <= 0) {
		return '';
	}
	server.timeoutsLeft[side]--;
	server.timeout = { side, isActive: false };
	const message = `Match pause is enabled - TimeOut${side === 'CT' ? 'CT' : 'T'}s`;
	log(server, message);
	if (server.phase === 'FREEZE') {
		startTimeout(server, side);
	}
	return message;
};

const pause = (server: SimServer) => {
	if (server.isPaused) {
		return '';
	}
	server.isPaused = true;
	if (server.phase === 'FREEZE' && !server.timeout?.isActive) {
		server.phaseEndsAt = null;
	}
	const message = 'Match pause is enabled - mp_pause_match';
	log(server, message);
	return message;
};

const unpause = (server: SimServer) => {
	if (!server.isPaused) {
		return '';
	}
	server.isPaused = false;
	if (server.phase === 'FREEZE' && !server.timeout?.isActive) {
		server.phaseEndsAt = getNow() + getNumber(server, 'mp_freezetime') * 1000;
	}
	const message = 'Match pause is disabled - mp_unpause_match';
	log(server, message);
	return message;
};

const listBackups = (server: SimServer, count: number) => {
	const prefix = `${server.cvars.mp_backup_round_file ?? ''}_`;
	const files = server.backups.map((b) => b.file).filter((file) => file.startsWith(prefix));
	const latest = files.slice(-count).reverse();
	return [
		`${files.length} backup files found, showing latest ${latest.length}:`,
		...latest.map((file) => ` ${file}`),
	].join('\n');
};

/** Logs the weapons and grenades which the player gets, but (like CS2) not the armor. */
const restoreEquipment = (server: SimServer, player: SimPlayer, equipment?: Equipment) => {
	if (!equipment) {
		return;
	}
	const { primary, defuser, grenades } = equipment;
	// a backup from the knife round has no pistol
	const secondary = equipment.secondary ?? player.secondary;
	[
		secondary !== player.secondary && secondary,
		primary,
		defuser && 'defuser',
		...grenades,
	].forEach((name) => {
		if (name) {
			log(server, `${ref(player)} picked up "${name}"`);
		}
	});
	Object.assign(player, equipment, { secondary, grenades: [...grenades] });
};

const loadBackup = (server: SimServer, file: string) => {
	const backup = server.backups.find((b) => b.file === file);
	if (!backup || server.phase === 'LOADING') {
		return `Failed to load file: ${file}`;
	}
	server.map = backup.map;
	server.scoreCt = backup.scoreCt;
	server.scoreT = backup.scoreT;
	server.restartAt = null;
	server.timeout = null;
	server.players.forEach((player) => {
		if (player.alive) {
			log(server, `${ref(player)} ${position()} committed suicide with "world"`);
		}
		switchSide(server, player, backup.sides[player.steamId] ?? player.side);
		spawn(server, player);
		const money = backup.money[player.steamId] ?? player.money;
		// CS2 also starts with the start money and logs only the difference
		player.money = getNumber(server, 'mp_startmoney');
		changeMoney(server, player, money - player.money);
		restoreEquipment(server, player, backup.equipment[player.steamId]);
	});
	log(server, `World triggered "Match_Reloaded" on "${server.map}"`);
	addToFeed(server, 'INFO', `Round backup loaded: ${file}`);
	startFreezeTime(server, true);
	return `Loading file: ${file}`;
};

const getStatus = (server: SimServer) =>
	[
		`Server:  Running [0.0.0.0:${server.port}]`,
		'Client:  Disconnected',
		`hostname : ${server.cvars.hostname ?? ''}`,
		'version  : 1.41.0.0/14100 (simulated)',
		`map      : ${server.map}`,
		`players  : ${server.players.length} humans, 0 bots (12 max)`,
		'---------players--------',
		'  id     time ping loss      state   rate adr name',
		...server.players.map(
			(p) =>
				`${p.id.toString().padStart(4)}    12:34   ${integer(8, 45)}    0     active 786432 172.16.1.${(p.id % 250) + 1}:27005 '${p.name}'`
		),
		'#end',
	].join('\n');

const shutDown = (server: SimServer) => {
	[...server.players].forEach((p) => leaveServer(server, p, 'NETWORK_DISCONNECT_SHUTDOWN'));
	server.cvars = { ...DEFAULT_CVARS, ...server.config };
	server.aliases = {};
	server.logAddresses = [];
	server.tasks = [];
	server.plan = null;
	server.restartAt = null;
	server.isPaused = false;
	server.phase = 'OFF';
	server.phaseEndsAt = getNow() + 25_000;
};

const HELP = `This is a simulated game server. Some commands which have an effect:
  status, say <text>, changelevel <map>, maps *
  mp_pause_match, mp_unpause_match, timeout_ct_start, timeout_terrorist_start
  mp_restartgame <seconds>, mp_swapteams, mp_warmup_start, mp_warmup_end
  mp_backup_restore_list_files, mp_backup_restore_load_file <file>
  kickid <id>, kick <name>, quit
  config vars like mp_freezetime, mp_maxrounds, mp_c4timer, tv_delay or sv_password`;

/** Splits at semicolons, but not within quotes. `say` takes the rest of the line. */
const splitCommands = (line: string): string[] =>
	/^\s*say(_team)?\s/.test(line) ? [line] : (line.match(/(?:"[^"]*"|[^;"])+/g) ?? []);

export const execute = (server: SimServer, line: string): string =>
	splitCommands(line)
		.map((command) => executeSingle(server, command.trim()))
		.filter((response) => response !== '')
		.join('\n');

const executeSingle = (server: SimServer, command: string): string => {
	const name = /^\S+/.exec(command)?.[0].toLowerCase() ?? '';
	const rest = command.slice(name.length).trim();
	const value = /^"([^"]*)"/.exec(rest)?.[1] ?? rest;
	const side = TIMEOUT_COMMANDS[name];
	if (side) {
		return takeTimeout(server, side);
	}

	switch (name) {
		case '':
			return '';
		case 'help':
			return HELP;
		case 'say':
			log(server, `"Console<0>" say "${rest}"`);
			addToFeed(server, 'CONSOLE', rest);
			return '';
		case 'echo':
			return value;
		case 'status':
		case 'users':
			return getStatus(server);
		case 'maps':
			return MAPS.join('\n');
		case 'version':
			return 'Simulated game server of the TMT demo';
		case 'alias': {
			const [key = '', ...content] = rest.split(' ');
			if (key) {
				server.aliases[key] = content.join(' ');
				return '';
			}
			return Object.entries(server.aliases)
				.map(([k, v]) => `${k} : ${v}`)
				.join('\n');
		}
		case 'log':
			return '';
		case 'logaddress_list_http':
			return server.logAddresses.join('\n');
		case 'logaddress_delall_http':
			server.logAddresses = [];
			return '';
		case 'logaddress_add_http':
			server.logAddresses.push(value);
			return '';
		case 'map':
		case 'changelevel':
			if (!MAPS.includes(value.toLowerCase())) {
				return `${name} ${value}: invalid map name`;
			}
			loadMap(server, value.toLowerCase());
			return '';
		case 'host_workshop_map':
			loadMap(server, `workshop_${value}`);
			return '';
		case 'mp_pause_match':
			return pause(server);
		case 'mp_unpause_match':
			return unpause(server);
		case 'mp_warmup_start':
			startWarmup(server);
			return '';
		case 'mp_warmup_end':
			if (server.phase === 'WARMUP') {
				log(server, 'World triggered "Warmup_End"');
				restartGame(server);
			}
			return '';
		case 'mp_restartgame': {
			const seconds = Math.max(1, parseInt(value) || 1);
			server.restartAt = getNow() + seconds * 1000;
			log(server, `World triggered "Restart_Round_(${seconds}_seconds)"`);
			addToFeed(server, 'INFO', `The game will restart in ${seconds} seconds`);
			return '';
		}
		case 'mp_swapteams':
			swapSides(server);
			[server.cvars.mp_teamname_1, server.cvars.mp_teamname_2] = [
				server.cvars.mp_teamname_2 ?? '',
				server.cvars.mp_teamname_1 ?? '',
			];
			return '';
		case 'mp_backup_restore_list_files':
			return listBackups(server, parseInt(value) || 5);
		case 'mp_backup_restore_load_file':
			return loadBackup(server, value);
		case 'kick':
		case 'kickid': {
			const player = server.players.find((p) =>
				name === 'kick'
					? p.name.toLowerCase() === value.toLowerCase()
					: p.id === parseInt(value)
			);
			if (!player) {
				return `${name}: player not found`;
			}
			leaveServer(server, player, 'NETWORK_DISCONNECT_KICKED');
			return `Kicked ${player.name}`;
		}
		case 'quit':
		case 'exit':
		case '_restart':
			shutDown(server);
			return '';
	}

	const current = server.cvars[name];
	if (current === undefined && !KNOWN_CVAR_PREFIX.test(name)) {
		return `Unknown command '${name}'!`;
	}
	if (rest === '') {
		return current === undefined ? `Unknown command '${name}'!` : `${name} = ${current}`;
	}
	const isBoolean = current === 'true' || current === 'false';
	server.cvars[name] = isBoolean ? (/^(1|true)$/i.test(value) ? 'true' : 'false') : value;
	return `${name} = ${server.cvars[name]}`;
};
