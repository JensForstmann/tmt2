import { escapeRconString, IGameServer, IPlayer, TTeamAB, TTeamSides } from '../../common';
import * as Match from './match';
import { parseMapParts } from './matchMap';
import { Rcon } from './rcon-client';

/**
 * Color codes of the ingame chat, there are no others up to 1F.
 * 0A is a color, too, but the game server cuts off the message of `say` there (line break).
 */
export const colors = {
	white: '\u0001', // #FFFFFF
	red: '\u0002', // #FF0000
	purple: '\u0003', // #BB82F0
	green: '\u0004', // #41FF41
	lightGreen: '\u0005', // #C0FF91
	lime: '\u0006', // #A3FF48
	lightRed: '\u0007', // #FF4141
	grey: '\u0008', // #C6CBD0
	lightOrange: '\u0009', // #EDE47B
	blue: '\u000b', // #5F99D9
	darkBlue: '\u000c', // #4C6AFF
	violet: '\u000d', // #8948FF
	magenta: '\u000e', // #D32DE6
	softRed: '\u000f', // #EB4C4C
	orange: '\u0010', // #E4AF3A
};

export const removeColors = (string: string) => {
	Object.values(colors).forEach((colorCode) => (string = string.replaceAll(colorCode, '')));
	return string;
};

export const create = async (
	dto: Pick<IGameServer, 'ip' | 'port' | 'rconPassword'>,
	log: (msg: string) => void
): Promise<Rcon> => {
	const rcon = new Rcon({
		host: dto.ip,
		port: dto.port,
		password: dto.rconPassword,
	});

	rcon.on('error', (err) => log(`Rcon socket error: ${String(err)}`));

	await rcon.connect();
	return rcon;
};

/**
 * Executes a rcon command on the game server of the match. Errors are logged.
 *
 * @returns null if the command failed (e.g. no connection or timeout)
 */
export const exec = async (match: Match.Match, command: string): Promise<string | null> => {
	try {
		if (!match.rconConnection) {
			throw new Error('rconConnection is falsy');
		}
		return await match.rconConnection.send(command);
	} catch (err) {
		match.log(`Rcon error with command ${command}: ${String(err)}`);
		return null;
	}
};

interface IngamePlayer {
	userId: string;
	name: string;
}

/**
 * Reads the players which are currently on the game server.
 *
 * @returns null if the rcon command failed
 */
export const getPlayers = async (match: Match.Match): Promise<IngamePlayer[] | null> => {
	/* Example output from "rcon status":
	...
	...
	...
	---------players--------
	id     time ping loss      state   rate adr name
	65535 [NoChan]    0    0 challenging      0unknown ''
	65535 [NoChan]    0    0 challenging      0unknown ''
	2    00:40    0    0     active 786432 127.0.0.1:65498 'Nickname'
	65535 [NoChan]    0    0 challenging      0unknown ''
	65535 [NoChan]    0    0 challenging      0unknown ''
	14      BOT    0    0     active      0 'Aspirant'
	15      BOT    0    0     active      0 'Rex'
	65535 [NoChan]    0    0 challenging      0unknown ''
	24      BOT    0    0     active      0 'Cavalry'
	65535 [NoChan]    0    0 challenging      0unknown ''
	#end
	*/
	const status = await exec(match, 'status');
	if (status === null) {
		return null;
	}
	const playerLines =
		status
			.trim()
			.split('---------players--------')[1]
			?.trim()
			.split('\n')
			.filter((line, lineNumber) => lineNumber > 0) // remove header line
			.filter((line) => !line.startsWith('65535')) // remove these lines: 65535 [NoChan]    0    0 challenging      0unknown ''
			.map((line) => line.trim()) ?? [];

	// playerLines example:
	// 2    00:40    0    0     active 786432 127.0.0.1:65498 'Nickname'
	const players = playerLines
		.map((line) => {
			const matcher = /^(\d+)\s+\S+\s+\S+\s+\S+\s+\S+\s+\S+\s+\S+\s+'(.+)'$/.exec(line);
			return matcher
				? {
						userId: matcher[1],
						name: matcher[2],
					}
				: null;
		})
		.filter((player): player is IngamePlayer => player !== null);

	return players;
};

export const kickAll = async (match: Match.Match) => {
	const players = (await getPlayers(match)) ?? [];
	for (const player of players) {
		match.log(`Kick player id ${player.userId} (${player.name})`);
		await exec(match, `kickid ${player.userId}`);
	}
};

export const disconnect = async (match: Match.Match) => {
	try {
		await match.rconConnection?.end();
	} catch {
		// ignore error
	}
};

/** For chat messages, e.g. `MATCH IS ${formatNegative('PAUSED')}`. */
const formatColor = (color: string, text: string) => color + text + colors.white;

/** What happened: it goes on, e.g. a team is ready. */
export const formatPositive = (text: string) => formatColor(colors.lime, text);

/** What happened: it stops (e.g. a pause) or it is not possible (e.g. not your turn). */
export const formatNegative = (text: string) => formatColor(colors.lightRed, text);

/** @param side `TERRORIST` is the name of the T side in the log of the game server */
export const formatSide = (side: TTeamSides | 'TERRORIST') =>
	formatColor(side === 'CT' ? colors.blue : colors.orange, side);

/**
 * Has the color of the side.
 *
 * @param side default: the current side of the team
 */
export const formatTeamName = (
	match: Match.Match,
	teamAB: TTeamAB,
	side: TTeamSides = Match.getCurrentCtTeamAB(match) === teamAB ? 'CT' : 'T'
) =>
	formatColor(
		side === 'CT' ? colors.blue : colors.orange,
		escapeRconString(Match.getTeamByAB(match, teamAB).name)
	);

export const formatPlayerName = (player: Pick<IPlayer, 'name'>) =>
	formatColor(colors.lightGreen, escapeRconString(player.name));

export const formatMapName = (mapName: string | null | undefined) =>
	formatColor(colors.grey, escapeRconString(parseMapParts(mapName ?? '').external));
