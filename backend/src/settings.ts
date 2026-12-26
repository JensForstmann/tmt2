import { EventType } from '../../common';

export const Settings = {
	COMMAND_PREFIXES: ['.', '!'] satisfies [string, ...string[]],
	/**
	 * Unit: ms
	 */
	PERIODIC_JOB_FREQUENCY: 30000,
	SAY_PREFIX: process.env['TMT_SAY_PREFIX'] ?? '[TMT] ',
	/**
	 * Unit: ms
	 */
	MATCH_END_ACTION_DELAY: 60000,
	/**
	 * Unit: ms
	 */
	WEBHOOK_TIMEOUT: 10000,
	WEBHOOK_EVENTS: [
		'CHAT',
		'KNIFE_END',
		'KNIFE_SIDE_CHOSEN',
		'MAP_ELECTION_END',
		'MAP_END',
		'MAP_START',
		'MATCH_END',
		'MATCH_STOP',
		'NEEDS_ATTENTION',
		'ROUND_END',
	] satisfies EventType[] as EventType[],
};
