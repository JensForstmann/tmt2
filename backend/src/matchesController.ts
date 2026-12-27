import {
	Body,
	Controller,
	Delete,
	Get,
	Middlewares,
	NoSecurity,
	Patch,
	Post,
	Query,
	Request,
	Route,
	Security,
	SuccessResponse,
} from '@tsoa/runtime';
import express, { RequestHandler } from 'express';
import { Event, IMatch, IMatchCreateDto, IMatchMapUpdateDto, IMatchUpdateDto } from '../../common';
import { ExpressRequest, IAuthResponse, IAuthResponseOptional } from './auth';
import * as DebugLog from './debugLog';
import { getLatestEventsFromDatabase } from './events';
import { HttpError } from './httpError';
import * as Match from './match';
import * as MatchMap from './matchMap';
import * as MatchService from './matchService';

const checkRconCommands = (
	rconCommands: IMatchCreateDto['rconCommands'] | string[],
	isLoggedIn: boolean
) => {
	if (isLoggedIn) {
		return;
	}
	const allRconCommands = Array.isArray(rconCommands)
		? rconCommands
		: [
				...(rconCommands?.init ?? []),
				...(rconCommands?.knife ?? []),
				...(rconCommands?.match ?? []),
				...(rconCommands?.end ?? []),
			];
	if (allRconCommands.find((cmd) => cmd.toLowerCase().includes('rcon_password'))) {
		throw new HttpError(
			403,
			'not allowed to set rcon_password (text "rcon_password" found in rcon commands)'
		);
	}
};

type TLogRequestHandler = RequestHandler<{ id: string; secret: string }>;

/**
 * Must be called before the body is read: the endpoint needs no login, so otherwise anybody could
 * fill up the memory of TMT.
 */
const checkLogSecret: TLogRequestHandler = (req, res, next) => {
	const { id, secret } = req.params;
	if (MatchService.get(id)?.data.logSecret === secret || MatchService.isStartingMatch(id)) {
		next();
		return;
	}
	// 410 tells the cs2 server to stop send logs
	console.info(`Return 410 to game server (match id: ${id})`);
	res.status(410).end();
};

/**
 * Unit: bytes. Usually a request has only a few KB, but the first ones of a new match might be much
 * larger, because the game server sends its old lines, too.
 */
const MAX_LOG_SIZE = 10 * 1024 * 1024;

const parseLogBody: TLogRequestHandler = express.text({ type: 'text/plain', limit: MAX_LOG_SIZE });

/** The body is a string afterwards. */
const readLogBody: TLogRequestHandler = (req, res, next) => {
	parseLogBody(req, res, (err?: unknown) => {
		if (err instanceof Error && 'status' in err && err.status === 413) {
			MatchService.get(req.params.id)?.log(
				`Ignore log data of the game server: request is too large (max. ${MAX_LOG_SIZE} bytes)`
			);
			// the game server would send the same data again and again without a 200
			res.status(200).end();
			return;
		}
		next(err);
	});
};

@Route('/api/matches')
@Security('bearer_token')
export class MatchesController extends Controller {
	/**
	 * Create and supervise a new match.
	 * The access token can only be omitted if anonymous access is allowed (TMT_ALLOW_ANONYMOUS).
	 */
	@Post()
	@SuccessResponse(201)
	@Security('bearer_token_optional')
	async createMatch(
		@Body() requestBody: IMatchCreateDto,
		@Request() req: ExpressRequest<IAuthResponseOptional>
	): Promise<IMatch> {
		if (requestBody.gameServer === null) {
			checkRconCommands(requestBody.rconCommands, req.user.type === 'GLOBAL');
		}
		const match = await MatchService.create(requestBody);
		this.setHeader('Location', `/api/matches/${match.data.id}`);
		this.setStatus(201);
		return MatchService.hideRconPassword(match.data, req.user.type === 'GLOBAL');
	}

	/**
	 * Get all matches.
	 * @param state State filter
	 * @param passthrough Passthrough filter
	 * @param isStopped Get only stopped or not stopped matches.
	 * @param isLive Filter for only live (currently active) matches, or the opposite.
	 */
	@Get()
	getAllMatches(
		@Request() req: ExpressRequest<IAuthResponse>,
		@Query('state') state?: string[],
		@Query('passthrough') passthrough?: string[],
		@Query('isStopped') isStopped?: boolean,
		@Query('isLive') isLive?: boolean,
		@Query('needsAttention') needsAttention?: boolean
	): IMatch[] {
		const live = MatchService.getAllLive();
		const storage = isLive === true ? [] : MatchService.getAllMatchesFromDatabase();
		const notLive = storage.filter((match) => !live.find((m) => match.id === m.id));
		return [...live, ...notLive]
			.map((m) => ({ ...m, isLive: !!live.find((l) => l.id === m.id) }))
			.filter((m) => state === undefined || state.includes(m.state))
			.filter(
				(m) =>
					passthrough === undefined ||
					(typeof m.passthrough === 'string' && passthrough.includes(m.passthrough))
			)
			.filter((m) => isStopped === undefined || m.isStopped === isStopped)
			.filter((m) => isLive === undefined || m.isLive === isLive)
			.filter(
				(m) =>
					needsAttention === undefined ||
					needsAttention === (m.needsAttentionSince !== null)
			)
			.map((m) => MatchService.hideRconPassword(m, req.user.type === 'GLOBAL'));
	}

	/**
	 * Get a specific match by id.
	 */
	@Get('{id}')
	getMatch(id: string, @Request() req: ExpressRequest<IAuthResponse>): IMatch | undefined {
		const match = MatchService.get(id);
		if (match) {
			return {
				...MatchService.hideRconPassword(match.data, req.user.type === 'GLOBAL'),
			};
		}

		const matchFromStorage = MatchService.getMatchFromDatabase(id);
		if (matchFromStorage) {
			return {
				...MatchService.hideRconPassword(matchFromStorage, req.user.type === 'GLOBAL'),
			};
		}

		this.setStatus(404);
		return;
	}

	/**
	 * Get the last 1000 events from a specific match.
	 */
	@Get('{id}/events')
	getEvents(id: string): Event[] {
		return getLatestEventsFromDatabase(id, 1000);
	}

	/**
	 * Get the last known round backups for a specific match.
	 * @param count The max. number of round backups to be returned.
	 */
	@Get('{id}/server/round_backups')
	async getRoundBackups(
		id: string,
		@Request() req: ExpressRequest<IAuthResponse>,
		@Query('count') count?: number
	): Promise<{ latestFiles: string[]; total: number } | undefined> {
		const match = MatchService.get(id);
		if (match) {
			return await Match.getRoundBackups(match, count);
		} else {
			this.setStatus(404);
			return;
		}
	}

	/**
	 * Load a round backup file for a specific match. Not possible during the election.
	 * @param file Name of the round backup file.
	 */
	@Post('{id}/server/round_backups/{file}')
	async loadRoundBackup(id: string, file: string): Promise<boolean | undefined> {
		const match = MatchService.get(id);
		if (match) {
			if (await Match.loadRoundBackup(match, file)) {
				return true;
			} else {
				this.setStatus(500);
				return false;
			}
		} else {
			this.setStatus(404);
			return;
		}
	}

	/**
	 * Update a specific match.
	 */
	@Patch('{id}')
	async updateMatch(
		id: string,
		@Body() requestBody: IMatchUpdateDto,
		@Request() req: ExpressRequest<IAuthResponse>
	): Promise<void> {
		const match = MatchService.get(id);
		if (match) {
			if (match.data.gameServer.hideRconPassword) {
				checkRconCommands(requestBody.rconCommands, req.user.type === 'GLOBAL');
			}
			await Match.update(match, requestBody);
			return;
		}

		// for offline matches only allow to update game server to get match running again
		const offlineMatch = MatchService.getMatchFromDatabase(id);
		if (!offlineMatch) {
			this.setStatus(404);
			return;
		}
		if (!requestBody.gameServer) {
			throw new HttpError(
				409,
				'Match is not being supervised, only the game server can be updated'
			);
		}
		offlineMatch.gameServer = {
			...requestBody.gameServer,
			hideRconPassword: offlineMatch.gameServer.hideRconPassword,
		};
		MatchService.save(offlineMatch);
	}

	/**
	 * Update a specific match map. First map has the map number 0.
	 */
	@Patch('{id}/matchMap/{mapNumber}')
	async updateMatchMap(
		id: string,
		mapNumber: number,
		@Body() requestBody: IMatchMapUpdateDto
	): Promise<void> {
		const match = MatchService.get(id);
		if (!match) {
			this.setStatus(404);
			return;
		}
		const matchMap = match.data.matchMaps[mapNumber];
		if (!matchMap) {
			this.setStatus(404);
			return;
		}
		await MatchMap.update(match, matchMap, requestBody, mapNumber);
	}

	/**
	 * Stop supervising a specific match. TMT will execute the "end rcon commands" and afterwards no longer listen to the game server.
	 */
	@Delete('{id}')
	async deleteMatch(id: string): Promise<void> {
		if (!(await MatchService.remove(id))) {
			if (!MatchService.removeStopped(id)) {
				this.setStatus(404);
			}
		}
	}

	/**
	 * Revive a specific match. TMT will start supervising a (stopped) match again (listen to the game sever and execute rcon commands).
	 */
	@Patch('{id}/revive')
	async reviveMatch(id: string): Promise<void> {
		const result = await MatchService.revive(id);
		if (result === 'NOT_FOUND') {
			this.setStatus(404);
		} else if (result === 'ALREADY_LIVE') {
			throw new HttpError(409, 'Match is already being supervised or is starting up');
		}
	}

	/**
	 * Execute rcon commands on the game server. Returns one response per command, which is null if the command failed (e.g. no connection or timeout).
	 */
	@Post('{id}/server/rcon')
	async rcon(
		id: string,
		@Body() requestBody: string[],
		@Request() req: ExpressRequest<IAuthResponse>
	): Promise<(string | null)[] | undefined> {
		const match = MatchService.get(id);
		if (!match) {
			this.setStatus(404);
			return;
		}
		if (match.data.gameServer.hideRconPassword) {
			checkRconCommands(requestBody, req.user.type === 'GLOBAL');
		}
		return await Match.execManyRcon(match, requestBody);
	}

	/**
	 * Endpoint the game server sends its log file to. Not meant for direct use!
	 */
	@NoSecurity()
	@Post('{id}/server/log/{secret}')
	@Middlewares(checkLogSecret, readLogBody)
	receiveLog(id: string, secret: string, @Body() requestBody: unknown): void {
		if (typeof requestBody !== 'string') {
			throw new HttpError(400, 'log data must be sent as text/plain');
		}
		// before the checks below: also written while the match is starting (the debug log
		// checks the secret itself)
		DebugLog.writeGameLines(id, secret, requestBody);
		// check again: the match might have been stopped while the body was read
		const match = MatchService.get(id);
		if (match?.data.logSecret === secret) {
			this.setStatus(200);
			// async, so game server does not have to wait for processing (it will resend data if it takes too long)
			Match.onLog(match, requestBody).catch((err: unknown) => {
				// console.error(err);
				match.log(`Error in Match.onLog(): ${String(err)}`);
			});
		} else if (MatchService.isStartingMatch(id)) {
			// drop logs for matches in startup phase
			this.setStatus(200);
		} else {
			// 410 tells the cs2 server to stop send logs
			console.info(`Return 410 to game server (match id: ${id})`);
			this.setStatus(410);
		}
	}
}
