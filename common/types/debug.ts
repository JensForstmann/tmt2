/** A browser (or other client) which is connected via WebSocket to receive live updates. */
export interface IWebSocketClient {
	/** Address of the client, from the point of view of TMT (e.g. the reverse proxy). */
	ip: string | null;
	port: number | null;
	/** Value of the X-Forwarded-For header, if TMT is behind a reverse proxy. */
	forwardedFor: string | null;
	userAgent: string | null;
	/** Unix timestamp (ms) of the connection. */
	connectedAt: number;
	/** Logged in with a global access token. */
	isGlobalAdmin: boolean;
	/** Matches the client gets updates for with their secret (not needed by a global admin). */
	matchIds: string[];
	/** Bytes which are waiting to be sent: a high value means a slow connection. */
	bufferedAmount: number;
}

/** Only for global admins. Version and log address are part of the config (see `IConfig`). */
export interface IDebugResponse {
	tmtStorageFolder: string;
	tmtPort: string | number;
	tmtSayPrefix: string;
	webSockets: IWebSocketClient[];
}
