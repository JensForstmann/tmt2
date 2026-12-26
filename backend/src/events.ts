import {
	BaseEvent,
	ChatEvent,
	ElectionEndEvent,
	ElectionMapStep,
	ElectionSideStep,
	Event,
	getOtherTeamAB,
	IGameServer,
	IMatchMap,
	IPlayer,
	ITeam,
	KillAssistEvent,
	KillEvent,
	KnifeRoundEndEvent,
	LiveEvent,
	KnifeSideChosenEvent,
	LogEvent,
	MapEndEvent,
	MapStartEvent,
	MatchCreateEvent,
	MatchEndEvent,
	MatchStopEvent,
	MatchUpdateEvent,
	NeedsAttentionEvent,
	RoundEndEvent,
	TMapMode,
	TSideMode,
	TTeamAB,
	TTeamString,
	WebSocketEvent,
} from '../../common';
import { db } from './database';
import * as Match from './match';
import * as MatchService from './matchService';
import { Settings } from './settings';
import * as WebSocket from './webSocket';

const send = (match: Match.Match, data: Event) => {
	if (match.unsavedEvents) {
		// nobody knows the match yet, it is still being created
		match.unsavedEvents.push(data);
		return;
	}

	saveEventToDb(data);
	WebSocket.publish(data);

	const url = match.data.webhookUrl;
	if (url?.startsWith('http') && Settings.WEBHOOK_EVENTS.includes(data.type)) {
		fetch(url, {
			method: 'POST',
			headers: {
				...match.data.webhookHeaders,
				'Content-Type': 'application/json',
			},
			body: JSON.stringify(data),
			signal: AbortSignal.timeout(Settings.WEBHOOK_TIMEOUT),
		}).catch((err: unknown) => {
			console.warn(
				`Sending ${data.type} webhook for match ${match.data.id} to ${url} failed: ${String(err)}`
			);
		});
	}
};

/** Only for the web interface: no database and no webhook. */
const sendLive = (match: Match.Match, data: LiveEvent) => {
	// otherwise nobody knows the match yet, it is still being created
	if (!match.unsavedEvents) {
		WebSocket.publish(data);
	}
};

const getBaseEvent = <T extends WebSocketEvent['type']>(
	match: Match.Match,
	type: T
): Omit<BaseEvent, 'type'> & { type: T } => {
	return {
		timestamp: new Date().toISOString(),
		matchId: match.data.id,
		matchPassthrough: match.data.passthrough ?? null,
		type: type,
	};
};

export const onElectionEnd = (match: Match.Match) => {
	const data: ElectionEndEvent = {
		...getBaseEvent(match, 'MAP_ELECTION_END'),
		mapNames: match.data.matchMaps.map((matchMaps) => matchMaps.name),
	};
	send(match, data);
};

export const onElectionMapStep = (
	match: Match.Match,
	mode: TMapMode,
	mapName: string,
	pickerTeam: ITeam | null
) => {
	const data: ElectionMapStep = {
		...getBaseEvent(match, 'ELECTION_MAP_STEP'),
		mode: mode,
		mapName: mapName,
		pickerTeam: pickerTeam,
	};
	send(match, data);
};

export const onElectionSideStep = (
	match: Match.Match,
	mode: TSideMode,
	options: Omit<ElectionSideStep, 'mode' | 'type' | keyof BaseEvent> | null
) => {
	const data: ElectionSideStep = {
		...getBaseEvent(match, 'ELECTION_SIDE_STEP'),
		mode: mode,
		pickerTeam: options?.pickerTeam ?? null,
		pickerSide: options?.pickerSide ?? null,
		ctTeam: options?.ctTeam ?? null,
		tTeam: options?.tTeam ?? null,
	};
	send(match, data);
};

export const onKnifeRoundEnd = (match: Match.Match, matchMap: IMatchMap, winnerTeam: ITeam) => {
	const data: KnifeRoundEndEvent = {
		...getBaseEvent(match, 'KNIFE_END'),
		mapIndex: match.data.currentMap,
		mapName: matchMap.name,
		matchMapCount: match.data.matchMaps.length,
		winnerTeam: winnerTeam,
	};
	send(match, data);
};

/**
 * Must be called after `startAsCtTeam` of the match map is set to the side the winner has chosen.
 */
export const onKnifeSideChosen = (match: Match.Match, matchMap: IMatchMap, winnerTeam: TTeamAB) => {
	const data: KnifeSideChosenEvent = {
		...getBaseEvent(match, 'KNIFE_SIDE_CHOSEN'),
		mapIndex: match.data.currentMap,
		mapName: matchMap.name,
		matchMapCount: match.data.matchMaps.length,
		winnerTeam: Match.getTeamByAB(match, winnerTeam),
		winnerSide: winnerTeam === matchMap.startAsCtTeam ? 'CT' : 'T',
		ctTeam: Match.getTeamByAB(match, matchMap.startAsCtTeam),
		tTeam: Match.getTeamByAB(match, getOtherTeamAB(matchMap.startAsCtTeam)),
	};
	send(match, data);
};

export const onRoundEnd = (match: Match.Match, matchMap: IMatchMap, winnerTeam: ITeam) => {
	const data: RoundEndEvent = {
		...getBaseEvent(match, 'ROUND_END'),
		mapIndex: match.data.currentMap,
		mapName: matchMap.name,
		matchMapCount: match.data.matchMaps.length,
		winnerTeam: winnerTeam,
		scoreTeamA: matchMap.score.teamA,
		scoreTeamB: matchMap.score.teamB,
	};
	send(match, data);
};

export const onPlayerSay = (
	match: Match.Match,
	player: IPlayer,
	message: string,
	isTeamChat: boolean,
	teamString: TTeamString
) => {
	const data: ChatEvent = {
		...getBaseEvent(match, 'CHAT'),
		player: player,
		playerTeam: player.team ? Match.getTeamByAB(match, player.team) : null,
		message: message,
		isTeamChat: isTeamChat,
		teamString: teamString,
	};
	send(match, data);
};

export const onConsoleSay = (match: Match.Match, message: string) => {
	const data: ChatEvent = {
		...getBaseEvent(match, 'CHAT'),
		player: null,
		playerTeam: null,
		message: message,
		isTeamChat: false,
		teamString: null,
	};
	send(match, data);
};

export const onMatchEnd = (match: Match.Match, wonMapsTeamA: number, wonMapsTeamB: number) => {
	const data: MatchEndEvent = {
		...getBaseEvent(match, 'MATCH_END'),
		wonMapsTeamA: wonMapsTeamA,
		wonMapsTeamB: wonMapsTeamB,
		winnerTeam:
			wonMapsTeamA === wonMapsTeamB
				? null
				: wonMapsTeamA > wonMapsTeamB
					? match.data.teamA
					: match.data.teamB,
		mapResults: match.data.matchMaps
			.filter((map) => map.state === 'FINISHED')
			.map((matchMap) => ({
				mapName: matchMap.name,
				scoreTeamA: matchMap.score.teamA,
				scoreTeamB: matchMap.score.teamB,
				winnerTeam:
					matchMap.score.teamA === matchMap.score.teamB
						? null
						: matchMap.score.teamA > matchMap.score.teamB
							? match.data.teamA
							: match.data.teamB,
			})),
		matchMapCount: match.data.matchMaps.length,
	};
	send(match, data);
};

export const onMapStart = (match: Match.Match, matchMap: IMatchMap) => {
	const data: MapStartEvent = {
		...getBaseEvent(match, 'MAP_START'),
		mapIndex: match.data.currentMap,
		mapName: matchMap.name,
		matchMapCount: match.data.matchMaps.length,
	};
	send(match, data);
};

export const onMapEnd = (match: Match.Match, matchMap: IMatchMap) => {
	const data: MapEndEvent = {
		...getBaseEvent(match, 'MAP_END'),
		mapIndex: match.data.currentMap,
		mapName: matchMap.name,
		matchMapCount: match.data.matchMaps.length,
		scoreTeamA: matchMap.score.teamA,
		scoreTeamB: matchMap.score.teamB,
		winnerTeam:
			matchMap.score.teamA === matchMap.score.teamB
				? null
				: matchMap.score.teamA > matchMap.score.teamB
					? match.data.teamA
					: match.data.teamB,
	};
	send(match, data);
};

export const onLog = (match: Match.Match, message: string) => {
	const data: LogEvent = {
		...getBaseEvent(match, 'LOG'),
		message: message,
	};
	send(match, data);
};

export const onKill = (match: Match.Match, kill: Omit<KillEvent, keyof BaseEvent>) => {
	sendLive(match, { ...getBaseEvent(match, 'KILL'), ...kill });
};

export const onKillAssist = (
	match: Match.Match,
	assist: Omit<KillAssistEvent, keyof BaseEvent>
) => {
	sendLive(match, { ...getBaseEvent(match, 'KILL_ASSIST'), ...assist });
};

export const onMatchCreate = (match: Match.Match) => {
	const data: MatchCreateEvent = {
		...getBaseEvent(match, 'MATCH_CREATE'),
		match: {
			...MatchService.hideRconPassword(match.data, false),
		},
	};
	send(match, data);
};

export const onMatchUpdate = (match: Match.Match, path: (string | number)[], value: unknown) => {
	// change value if it's a rconPassword and the hideRconPassword flag is set
	const firstPath = path[0] as keyof Match.Match['data'] | undefined;
	const secondPath = path[1] as keyof Match.Match['data']['gameServer'] | undefined;
	if (match.data.gameServer.hideRconPassword) {
		if (firstPath === 'gameServer' && secondPath === 'rconPassword') {
			// only exactly the rconPassword is updated
			value = '' satisfies IGameServer['rconPassword'];
		} else if (firstPath === 'gameServer' && secondPath === undefined) {
			// complete gameServer object is updated
			// copy it: value is the same object that is stored in match.data.gameServer
			value = { ...(value as IGameServer), rconPassword: '' } satisfies IGameServer;
		}
	}

	const data: MatchUpdateEvent = {
		...getBaseEvent(match, 'MATCH_UPDATE'),
		path: path,
		value: value,
	};
	sendLive(match, data);
};

export const onMatchStop = (match: Match.Match) => {
	const data: MatchStopEvent = getBaseEvent(match, 'MATCH_STOP');
	send(match, data);
};

/** @param player player who called an admin, `null` if it was set via the API */
export const onNeedsAttention = (match: Match.Match, player: IPlayer | null) => {
	const data: NeedsAttentionEvent = {
		...getBaseEvent(match, 'NEEDS_ATTENTION'),
		player: player,
		playerTeam: player?.team ? Match.getTeamByAB(match, player.team) : null,
	};
	send(match, data);
};

const eventToDb = (event: Event): IDbEvent => {
	const { timestamp, matchId, matchPassthrough, type, ...payload } = event;
	return {
		timestamp,
		matchId,
		matchPassthrough,
		type,
		payload: JSON.stringify(payload),
	};
};

const eventFromDb = (dbEvent: IDbEvent): Event => {
	return {
		...JSON.parse(dbEvent.payload),
		timestamp: dbEvent.timestamp,
		matchId: dbEvent.matchId,
		matchPassthrough: dbEvent.matchPassthrough,
		type: dbEvent.type,
	} as Event;
};

interface IDbEvent {
	timestamp: string;
	matchId: string;
	matchPassthrough: string | null;
	type: string;
	payload: string;
}

export const saveEventToDb = (event: Event) => {
	db.prepare<IDbEvent>(
		`INSERT INTO event (
			timestamp,
			matchId,
			matchPassthrough,
			type,
			payload
		) VALUES (
			:timestamp,
			:matchId,
			:matchPassthrough,
			:type,
			:payload
		)`
	).run(eventToDb(event));
};

export const getLatestEventsFromDatabase = (matchId: string, numberOfEvents = 1000): Event[] => {
	const rows = db
		.prepare<{ matchId: string; numberOfEvents: number }, IDbEvent>(
			`SELECT * FROM event WHERE matchId = :matchId ORDER BY id DESC LIMIT :numberOfEvents`
		)
		.all({ matchId: matchId, numberOfEvents: numberOfEvents });
	return rows.map(eventFromDb).reverse();
};
