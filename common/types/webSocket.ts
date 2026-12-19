import { Event } from './events';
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
	| Event;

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
