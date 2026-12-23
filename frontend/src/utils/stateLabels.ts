import { TMatchMapSate, TMatchState } from '../../../common';
import { t } from './locale';

// a Record instead of a switch: a new state in common fails the build until it has a label
const MATCH_STATE_LABELS: Record<TMatchState, string> = {
	ELECTION: 'Election',
	MATCH_MAP: 'Playing Maps',
	FINISHED: 'Finished',
};

const MAP_STATE_LABELS: Record<TMatchMapSate, string> = {
	PENDING: 'Pending',
	MAP_CHANGE: 'Map Change',
	WARMUP: 'Warmup',
	KNIFE: 'Knife Round',
	AFTER_KNIFE: 'Choosing Side',
	IN_PROGRESS: 'In Progress',
	PAUSED: 'Paused',
	FINISHED: 'Finished',
};

/** Readable, translated name of a match state (instead of e.g. MATCH_MAP). */
export const matchStateLabel = (state: TMatchState) => t(MATCH_STATE_LABELS[state]);

/** Readable, translated name of a map state (instead of e.g. IN_PROGRESS). */
export const mapStateLabel = (state: TMatchMapSate) => t(MAP_STATE_LABELS[state]);
