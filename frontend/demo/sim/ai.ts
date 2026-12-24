/**
 * The brain of the simulated players: they join the server of a match and use TMT's chat commands
 * like real players would do. They look at the state of the match, but only act via the chat.
 */
import {
	getCurrentTeamSideAndRoundSwitch,
	IMatch,
	isElectionStepAdd,
	TTeamAB,
	TWho,
} from '../../../common';
import * as MatchService from '../../../backend/src/matchService';
import { getNow } from '../clock';
import {
	ACE_LINES,
	ChatContext,
	END_LINES,
	HELP_REASONS,
	KICKED_LINES,
	PAUSE_REASONS,
	reactToMessage,
	ROUND_LINES,
	say,
	TEAM_LINES,
	WARMUP_LINES,
} from './chat';
import { between, chance, pick, pickOrUndefined, shuffle } from './random';
import { createPlayers } from './rosters';
import { switchSide } from './server';
import { Side, SimPlayer, SimServer } from './types';

interface Plan {
	/** If the situation changes in the meantime, the plan is dropped. */
	key: string;
	/** time to think in seconds */
	delay: [number, number];
	execute: () => void;
}

export const getMatch = (server: SimServer): IMatch | undefined =>
	MatchService.getAllLive().find(
		(match) => match.gameServer.ip === server.ip && match.gameServer.port === server.port
	);

const getCurrentMap = (match: IMatch) =>
	match.state === 'MATCH_MAP' ? match.matchMaps[match.currentMap] : undefined;

const getWantedSide = (match: IMatch, team: TTeamAB): Side => {
	const map = getCurrentMap(match);
	const ctTeam = map ? getCurrentTeamSideAndRoundSwitch(map).currentCtTeamAB : 'TEAM_A';
	return team === ctTeam ? 'CT' : 'TERRORIST';
};

const getSpeaker = (server: SimServer, team: TTeamAB) =>
	pickOrUndefined(server.players.filter((p) => p.team === team));

const getExternalName = (map: string) => map.split('/').at(-1) ?? map;

export const getContext = (server: SimServer): ChatContext => {
	const match = getMatch(server);
	const map = match && getCurrentMap(match);
	const isStarted = map?.state === 'IN_PROGRESS' || map?.state === 'PAUSED';
	return {
		score: isStarted ? `${map.score.teamA}:${map.score.teamB}` : null,
		map: map ? getExternalName(map.name) : null,
		isPaused: map?.state === 'PAUSED',
		isLive: map?.state === 'IN_PROGRESS',
		canReady: map?.state === 'WARMUP' || map?.state === 'PAUSED',
	};
};

const getElectionPlan = (server: SimServer, match: IMatch): Plan | null => {
	const { election } = match;
	const step = match.electionSteps[election.currentStep];
	if (!step || election.state === 'FINISHED' || !match.parseIncomingLogs) {
		return null;
	}
	const key = `ELECTION ${election.currentStep} ${election.currentSubStep}`;
	const getTeam = (who: TWho): TTeamAB => {
		const team = who === 'TEAM_X' ? election.teamX : who === 'TEAM_Y' ? election.teamY : who;
		return team ?? pick<TTeamAB>(['TEAM_A', 'TEAM_B']);
	};
	const randomMap = () => getExternalName(pickOrUndefined(election.remainingMaps) ?? '');

	if (election.currentSubStep === 'MAP') {
		switch (step.map.mode) {
			case 'BAN':
			case 'PICK': {
				const { mode, who } = step.map;
				const command = mode === 'BAN' ? '.ban' : '.pick';
				return {
					key,
					delay: [5, 14],
					execute: () =>
						say(server, getSpeaker(server, getTeam(who)), `${command} ${randomMap()}`),
				};
			}
			case 'AGREE': {
				const { teamA, teamB } = election.currentAgree;
				const suggested = teamA ?? teamB;
				const team = teamA ? 'TEAM_B' : 'TEAM_A';
				return {
					key: `${key} ${teamA ?? ''} ${teamB ?? ''}`,
					delay: [5, 12],
					execute: () =>
						say(server, getSpeaker(server, team), `.agree ${suggested ?? randomMap()}`),
				};
			}
		}
	} else if (isElectionStepAdd(step) && step.side.mode === 'PICK') {
		const { who } = step.side;
		return {
			key,
			delay: [4, 10],
			execute: () =>
				say(server, getSpeaker(server, getTeam(who)), pick(['.ct', '.t', '.ct'])),
		};
	}
	return null;
};

const getMapPlan = (server: SimServer, match: IMatch): Plan | null => {
	const map = getCurrentMap(match);
	if (!map) {
		return null;
	}
	const key = `MAP ${match.currentMap} ${map.state}`;
	const unreadyTeam = !map.readyTeams.teamA ? 'TEAM_A' : !map.readyTeams.teamB ? 'TEAM_B' : null;
	switch (map.state) {
		case 'WARMUP':
		case 'PAUSED': {
			if (!unreadyTeam || (map.state === 'WARMUP' && server.phase !== 'WARMUP')) {
				return null;
			}
			// either team can be the first one
			const isFirst = !map.readyTeams.teamA && !map.readyTeams.teamB;
			const team = isFirst ? pick<TTeamAB>(['TEAM_A', 'TEAM_B']) : unreadyTeam;
			const isWaitingForAdmin = map.state === 'PAUSED' && server.needsHelp !== null;
			return {
				key: `${key} ${isFirst ? 'BOTH' : unreadyTeam} ${isWaitingForAdmin ? 'ADMIN' : ''}`,
				delay: isWaitingForAdmin ? [90, 150] : isFirst ? [12, 25] : [4, 10],
				execute: () => {
					server.needsHelp = null;
					say(
						server,
						getSpeaker(server, team),
						pick(['.ready', '.ready', '.rdy', '!ready'])
					);
				},
			};
		}
		case 'AFTER_KNIFE': {
			const winner = map.knifeWinner;
			return (
				winner && {
					key,
					delay: [6, 14],
					execute: () =>
						say(
							server,
							getSpeaker(server, winner),
							pick(['.stay', '.switch', '.ct', '.t'])
						),
				}
			);
		}
		default:
			return null;
	}
};

const getPlan = (server: SimServer, match: IMatch): Plan | null => {
	if (server.players.length === 0) {
		return null;
	}
	// first of all every player needs a team
	const withoutTeam = server.players.filter((player) =>
		match.players.some((p) => !p.team && p.online && p.name === player.name)
	);
	if (withoutTeam.length > 0 && match.parseIncomingLogs) {
		return {
			key: 'TEAM',
			delay: [1, 3],
			execute: () =>
				shuffle(withoutTeam).forEach((player, i) =>
					say(server, player, player.team === 'TEAM_A' ? '.team a' : '.team b', i * 600)
				),
		};
	}
	return match.state === 'ELECTION' ? getElectionPlan(server, match) : getMapPlan(server, match);
};

const isPending = (server: SimServer, steamId: string) =>
	server.tasks.some((task) => task.type === 'JOIN' && task.player.steamId === steamId);

/** Fills the server with the players of both teams. */
const invitePlayers = (
	server: SimServer,
	match: IMatch,
	isPlayingSomewhere: (steamId: string) => boolean
) => {
	const teamSize = server.cvars.game_mode === '2' ? 2 : 5;
	const now = getNow();
	for (const team of ['TEAM_A', 'TEAM_B'] as const) {
		const joining = server.tasks.filter((t) => t.type === 'JOIN' && t.player.team === team);
		const missing =
			teamSize - joining.length - server.players.filter((p) => p.team === team).length;
		if (missing <= 0) {
			continue;
		}
		const { playerSteamIds64 } = team === 'TEAM_A' ? match.teamA : match.teamB;
		createPlayers(
			team,
			playerSteamIds64,
			missing,
			(steamId) => isPlayingSomewhere(steamId) || isPending(server, steamId)
		).forEach((player, i) => {
			player.side = getWantedSide(match, team);
			server.tasks.push({
				type: 'JOIN',
				dueAt: now + 2500 + i * 1800 + between(0, 1500),
				player,
			});
		});
	}
};

const sendPlayersHome = (server: SimServer) => {
	const now = getNow();
	shuffle(server.players).forEach((player, i) => {
		if (i < 4) {
			say(server, player, pick(END_LINES), between(500, 6000));
		}
		if (!server.tasks.some((t) => t.type === 'LEAVE' && t.playerId === player.id)) {
			server.tasks.push({
				type: 'LEAVE',
				dueAt: now + between(10_000, 40_000),
				playerId: player.id,
				reason: 'NETWORK_DISCONNECT_DISCONNECT_BY_USER',
			});
		}
	});
};

/** Now and then the players do something without a reason. */
const haveIdea = (server: SimServer, match: IMatch) => {
	const map = getCurrentMap(match);
	const player = pickOrUndefined(server.players);
	if (!player) {
		return;
	}
	if (map?.state !== 'IN_PROGRESS') {
		if (chance(0.5)) {
			say(server, player, pick(WARMUP_LINES));
		}
		return;
	}
	const idea = Math.random();
	if (idea < 0.03 && match.needsAttentionSince === null) {
		callAdmin(server, player);
	} else if (idea < 0.06 && !server.isPaused) {
		say(server, player, '.pause');
		say(server, player, pick(PAUSE_REASONS), 2000);
	} else if (idea < 0.12 && server.phase !== 'GAME_OVER') {
		say(server, player, '.tac');
	} else if (idea < 0.5) {
		say(server, player, pick(TEAM_LINES), 0, true);
	} else if (idea < 0.8) {
		say(server, player, pick(ROUND_LINES));
	}
};

export const callAdmin = (server: SimServer, player: SimPlayer) => {
	server.needsHelp = player.name;
	say(server, player, '.admin');
	say(server, player, pick(HELP_REASONS), 2500);
};

const lastPhases = new WeakMap<SimServer, SimServer['phase']>();
const reactToPhase = (server: SimServer) => {
	const previous = lastPhases.get(server);
	lastPhases.set(server, server.phase);
	if (previous !== 'LIVE' || server.phase === 'LIVE') {
		return;
	}
	const best = server.players.find((p) => p.roundKills >= 4);
	const others = shuffle(server.players.filter((p) => p !== best));
	if (server.phase === 'GAME_OVER') {
		others.slice(0, 6).forEach((p) => say(server, p, pick(END_LINES), between(800, 9000)));
	} else if (best) {
		others.slice(0, 2).forEach((p) => say(server, p, pick(ACE_LINES), between(800, 4000)));
	} else if (chance(0.25)) {
		say(server, others[0], pick(ROUND_LINES), between(800, 4000));
	}
};

/** Called about once per second. */
export const think = (server: SimServer, isPlayingSomewhere: (steamId: string) => boolean) => {
	const now = getNow();
	const match = getMatch(server);
	reactToPhase(server);
	if (server.phase === 'OFF') {
		return;
	}
	if (!match) {
		server.emptySinceAt ??= now;
		if (now - server.emptySinceAt > 5000 && server.players.length > 0) {
			sendPlayersHome(server);
		}
		server.plan = null;
		return;
	}
	server.emptySinceAt = null;

	// kicked at the end of the match: don't come back
	if (match.state !== 'FINISHED') {
		invitePlayers(server, match, isPlayingSomewhere);
	}
	if (server.phase === 'WARMUP' || server.phase === 'LOADING') {
		// like the scoreboard tells them
		server.players.forEach((p) => switchSide(server, p, getWantedSide(match, p.team)));
	}

	const teamSize = server.cvars.game_mode === '2' ? 2 : 5;
	const isComplete = server.players.length >= teamSize * 2;
	const plan = server.isAutopilot && isComplete ? getPlan(server, match) : null;
	if (!plan) {
		server.plan = null;
	} else if (server.plan?.key !== plan.key) {
		server.plan = { key: plan.key, dueAt: now + between(...plan.delay) * 1000 };
	} else if (now >= server.plan.dueAt) {
		plan.execute();
		// tries it again if it had no effect
		server.plan = { key: plan.key, dueAt: now + 15_000 };
	}

	if (now >= server.nextIdeaAt) {
		server.nextIdeaAt = now + between(25_000, 70_000);
		if (server.isAutopilot) {
			haveIdea(server, match);
		}
	}
};

/** @param author undefined for messages of the console (= the admin) */
export const onMessage = (server: SimServer, message: string, author?: SimPlayer) => {
	if (/^[.!]/.test(message)) {
		return;
	}
	const context = getContext(server);
	const intent = reactToMessage(server, message, context, author);
	if (!server.isAutopilot || author) {
		return;
	}
	if (intent === 'READY' && context.canReady) {
		// one after the other
		(['TEAM_A', 'TEAM_B'] as const).forEach((team, i) =>
			say(server, getSpeaker(server, team), '.ready', 4000 + i * 2500)
		);
	} else if (intent === 'PAUSE' && context.isLive && !context.isPaused) {
		say(server, pickOrUndefined(server.players), '.pause', 4000);
	}
};

export const onKicked = (server: SimServer, player: SimPlayer) => {
	const match = getMatch(server);
	if (!match || match.state === 'FINISHED') {
		return;
	}
	const dueAt = getNow() + between(8000, 15000);
	server.tasks.push({ type: 'JOIN', dueAt, player });
	const complainer = pickOrUndefined(server.players);
	say(server, complainer, `why was ${player.name} kicked?`, between(1500, 4000));
	kickedPlayers.add(player);
};

const kickedPlayers = new WeakSet<SimPlayer>();
export const complainAfterKick = (server: SimServer) => {
	server.players.forEach((player) => {
		if (kickedPlayers.delete(player)) {
			say(server, player, pick(KICKED_LINES), 2000);
		}
	});
};
