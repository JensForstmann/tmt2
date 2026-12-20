import {
	Body,
	Controller,
	Delete,
	Get,
	OperationId,
	Patch,
	Post,
	Route,
	Security,
	ValidateError,
} from '@tsoa/runtime';
import {
	IManagedGameServer,
	IManagedGameServerCreateDto,
	IManagedGameServerUpdateDto,
} from '../../common';
import { HttpError } from './httpError';
import * as ManagedGameServers from './managedGameServers';

@Route('/api/gameservers')
@Security('bearer_token')
export class GameServersController extends Controller {
	/**
	 * Get all managed game servers.
	 */
	@Get()
	getGameServers(): IManagedGameServer[] {
		return ManagedGameServers.getAll();
	}

	/**
	 * Add a new managed game server.
	 */
	@Post()
	createGameServer(@Body() requestBody: IManagedGameServerCreateDto): IManagedGameServer {
		const managedGameServer: IManagedGameServer = {
			...requestBody,
			canBeUsed: requestBody.canBeUsed ?? true,
			usedBy: null,
		};
		if (!requestBody.ip) {
			throw new HttpError(400, 'invalid ip');
		}
		ManagedGameServers.add(managedGameServer);
		return managedGameServer;
	}

	/**
	 * Change an existing managed game server.
	 * The ip and port in the request body must match the ones in the path.
	 */
	@Patch('{ip}/{port}')
	updateGameServer(
		@Body() requestBody: IManagedGameServerUpdateDto,
		ip: string,
		port: number
	): IManagedGameServer {
		const fields: Record<string, { message: string }> = {};
		if (requestBody.ip !== ip) {
			fields['ip'] = { message: 'must match the ip in the path' };
		}
		if (requestBody.port !== port) {
			fields['port'] = { message: 'must match the port in the path' };
		}
		if (Object.keys(fields).length > 0) {
			throw new ValidateError(fields, 'game server in body and path differ');
		}
		return ManagedGameServers.update(requestBody);
	}

	/**
	 * Delete an existing managed game server.
	 */
	@Delete('{ip}/{port}')
	deleteGameServer(ip: string, port: number): void {
		ManagedGameServers.remove({
			ip: ip,
			port: port,
		});
	}

	/**
	 * Execute a rcon command on the game server.
	 */
	@Post('{ip}/{port}')
	@OperationId('GameServerRcon')
	async rcon(
		ip: string,
		port: number,
		@Body() requestBody: string[]
	): Promise<string[] | undefined> {
		const managedGameServers = ManagedGameServers.get(ip, port);
		if (!managedGameServers) {
			this.setStatus(404);
			return;
		}
		return await ManagedGameServers.execManyRcon(managedGameServers, requestBody);
	}
}
