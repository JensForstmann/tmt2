import { Event } from './events';
import { WebSocketEvent } from './liveEvents';
import { IMatch } from './match';

export interface Message<T = Payload> {
	type: 'REQUEST' | 'RESPONSE' | 'EVENT';
	/**
	 * Set by requester, response will have the same message id.
	 */
	msgId?: number;
	error?: string;
	payload?: T;
}

export type Payload =
	| AuthRequest
	| AckResponse
	| GetMatchesRequest
	| GetMatchesResponse
	| GetEventsRequest
	| GetEventsResponse
	| PingRequest
	| PingResponse
	| WebSocketEvent;

export interface AuthRequest {
	request: 'AUTH';
	token: string;
}

// export type SubRequest = {
//     request: "SUB";
//     matchId: string;
//     secret: string;
// };

export interface AckResponse {
	type: 'ACK';
}

export interface GetMatchesRequest {
	request: 'GET_MATCHES';
	matches?: {
		id: string;
		secret?: string;
	}[];
}

export interface GetMatchesResponse {
	/** Current time of the server (ISO). */
	timestamp: string;
	matches: IMatch[];
}

export interface GetEventsRequest {
	request: 'GET_EVENTS';
	matchId: string;
	eventTypes: Event['type'][];
}

export interface GetEventsResponse {
	events: Event[];
}

/**
 * Answered right away. Lets a client notice a connection which is still open, but no longer delivers
 * anything (e.g. after the network changed), and keeps proxies from closing idle connections.
 */
export interface PingRequest {
	request: 'PING';
}

export interface PingResponse {
	/** Current time of the server (ISO). */
	timestamp: string;
}
