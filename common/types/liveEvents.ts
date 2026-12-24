import { BaseEvent, Event } from './events';
import { TTeamSides } from './team';

/**
 * Events which are only sent live via WebSocket (for the web interface): not saved and no webhook.
 * They are separated from the other events, so they are not part of the API documentation (swagger.json).
 */
export type LiveEvent = MatchUpdateEvent | KillEvent | KillAssistEvent;

/** Everything that is sent via WebSocket. */
export type WebSocketEvent = Event | LiveEvent;

type BaseLiveEvent = Omit<BaseEvent, 'type'>;

export interface MatchUpdateEvent extends BaseLiveEvent {
	type: 'MATCH_UPDATE';
	path: (string | number)[];
	value: unknown;
}

/** Player as they were at the time of the kill. */
export interface KillFeedPlayer {
	steamId64: string;
	name: string;
	side: TTeamSides | null;
}

export interface KillEvent extends BaseLiveEvent {
	type: 'KILL';
	/** `null` if there is no other player, e.g. fall damage, bomb or own grenade */
	killer: KillFeedPlayer | null;
	victim: KillFeedPlayer;
	/** as in the log of the game server, e.g. "ak47", "inferno", "planted_c4" or "world" */
	weapon: string;
	headShot: boolean;
	noScope: boolean;
	penetrated: boolean;
	throughSmoke: boolean;
	attackerInAir: boolean;
	attackerBlind: boolean;
}

/** Comes directly after the `KILL` event of the victim. */
export interface KillAssistEvent extends BaseLiveEvent {
	type: 'KILL_ASSIST';
	assister: KillFeedPlayer;
	victim: KillFeedPlayer;
	/** The victim was blinded by the assister. These don't count as assist in the player stats. */
	isFlashAssist: boolean;
}
