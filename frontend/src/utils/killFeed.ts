import { createStore } from 'solid-js/store';
import { KillAssistEvent, KillEvent } from '../../../common';

/** How long (ms) a kill is shown, same as the duration of the animation `kill-feed` in index.css. */
const DURATION = 7000;

interface KillFeedEntry {
	kill: KillEvent;
	assist?: KillAssistEvent;
}

/** Kills of the last seconds of all matches, they are not stored anywhere. */
const [entries, setEntries] = createStore<KillFeedEntry[]>([]);

export const getKillFeed = (matchId: string) => entries.filter((e) => e.kill.matchId === matchId);

export const onKillFeedEvent = (event: KillEvent | KillAssistEvent) => {
	if (event.type === 'KILL') {
		setEntries(entries.length, { kill: event });
		// they all have the same duration, so the first one is always the oldest
		setTimeout(() => {
			setEntries((existing) => existing.slice(1));
		}, DURATION);
		return;
	}
	const index = entries.findLastIndex(
		(e) =>
			e.kill.matchId === event.matchId && e.kill.victim.steamId64 === event.victim.steamId64
	);
	if (index >= 0) {
		setEntries(index, 'assist', event);
	}
};
