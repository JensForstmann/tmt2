import { IMatchMap } from '../../../common';

/** Before a map goes live its score is always 0:0, which would look like a map that has just started. */
export const hasMapScore = (map: IMatchMap | undefined) =>
	map?.state === 'IN_PROGRESS' || map?.state === 'PAUSED' || map?.state === 'FINISHED';
