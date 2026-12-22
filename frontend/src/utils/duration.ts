import { createSignal, onCleanup } from 'solid-js';
import { getServerTime } from './serverTime';

/** Readable duration: "< 1 min", "12 min", "3 h 7 min", "2 d 5 h". */
export const formatDuration = (ms: number) => {
	const minutes = Math.floor(Math.max(0, ms) / 60_000);
	if (minutes < 1) {
		return '< 1 min';
	}
	if (minutes < 60) {
		return `${minutes} min`;
	}
	const hours = Math.floor(minutes / 60);
	if (hours < 24) {
		return `${hours} h ${minutes % 60} min`;
	}
	return `${Math.floor(hours / 24)} d ${hours % 24} h`;
};

/**
 * The server's current time, updated every `intervalMs`, for durations which must stay up to date.
 * Timestamps of the server (e.g. `createdAt`) must be compared with the server's clock, not the browser's.
 */
export const createServerClock = (intervalMs: number) => {
	const [now, setNow] = createSignal(getServerTime());
	const interval = setInterval(() => setNow(getServerTime()), intervalMs);
	onCleanup(() => clearInterval(interval));
	return now;
};
