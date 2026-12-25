import SteamID from 'steamid';
import { IPlayer, TTeamAB, TTeamSides, TTeamString } from '../../common';
import { db, prepareOnce } from './database';
import * as Match from './match';

export const getSteamID64 = (steamId: string) => {
	return new SteamID(steamId).getSteamID64();
};

/** @param steamId as in the logs of the game server, "BOT" for bots */
export const toSteamId64 = (name: string, steamId: string) =>
	steamId === 'BOT' ? `BOT_${name}` : getSteamID64(steamId);

export const getForcedTeam = (match: Match.Match, steamId64: string): TTeamAB | null => {
	const isTeamA = match.data.teamA.playerSteamIds64.includes(steamId64);
	const isTeamB = match.data.teamB.playerSteamIds64.includes(steamId64);
	if (isTeamA === isTeamB) {
		// either: configured for no teams
		// or: configured for both teams
		return null;
	}
	return isTeamA ? 'TEAM_A' : 'TEAM_B';
};

export const forcePlayerIntoTeams = (match: Match.Match) => {
	match.data.players.forEach((player) => {
		const prevTeamAB = player.team;
		const newTeamAB = getForcedTeam(match, player.steamId64);
		if (newTeamAB && prevTeamAB !== newTeamAB) {
			const fromTeam = prevTeamAB
				? ` from ${prevTeamAB} (${Match.getTeamByAB(match, prevTeamAB).name})`
				: '';
			const toTeam = ` into team ${newTeamAB} (${Match.getTeamByAB(match, newTeamAB).name})`;
			match.log(`Force player ${player.name}${fromTeam}${toTeam}`);
			player.team = newTeamAB;
		}
	});
};

export const getSideFromTeamString = (teamString: TTeamString): TTeamSides | null => {
	switch (teamString) {
		case 'CT':
			return 'CT';
		case 'TERRORIST':
			return 'T';
	}
	return null;
};

export interface IDbMatchPlayer {
	matchId: string;
	steamId64: string;
	name: string;
	team: string | null;
	side: string | null;
	online: number | null;
	isBot: number;
}

export const matchPlayerToDb = (matchId: string, player: IPlayer): IDbMatchPlayer => {
	return {
		matchId: matchId,
		steamId64: player.steamId64,
		name: player.name,
		team: player.team,
		side: player.side,
		online: player.online ? 1 : 0,
		isBot: player.isBot ? 1 : 0,
	};
};

export const matchPlayerFromDb = (dbMatchPlayer: IDbMatchPlayer): IPlayer => {
	return {
		steamId64: dbMatchPlayer.steamId64,
		name: dbMatchPlayer.name,
		team: dbMatchPlayer.team as TTeamAB | null,
		side: dbMatchPlayer.side as TTeamSides | null,
		online: dbMatchPlayer.online === null ? null : !!dbMatchPlayer.online,
		isBot: !!dbMatchPlayer.isBot,
	};
};

export const deletePlayersFromDb = (matchId: string) => {
	db.prepare<{ matchId: string }>('DELETE FROM matchPlayer WHERE matchId = :matchId').run({
		matchId: matchId,
	});
};

export const savePlayerToDb = (matchId: string, player: IPlayer) => {
	prepareOnce(
		`INSERT INTO matchPlayer (
					matchId,
					steamId64,
					name,
					team,
					side,
					online,
					isBot
				) VALUES (
					:matchId,
					:steamId64,
					:name,
					:team,
					:side,
					:online,
					:isBot
				) ON CONFLICT (matchId, steamId64) DO UPDATE SET
					matchId = :matchId,
					steamId64 = :steamId64,
					name = :name,
					team = :team,
					side = :side,
					online = :online,
					isBot = :isBot
				WHERE matchId = :matchId AND steamId64 = :steamId64
				`
	).run(matchPlayerToDb(matchId, player));
};
