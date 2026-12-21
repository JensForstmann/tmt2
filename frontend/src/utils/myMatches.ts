import { createSignal } from 'solid-js';
import { isLoggedIn } from './auth';

/**
 * Matches which were created or opened in this browser without a login, so that logged-out users
 * can find them again in the match list. The most recent one comes first.
 */
interface IMyMatch {
	id: string;
	secret: string;
}

const STORAGE_KEY = 'myMatches';
const MAX_MATCHES = 100;

const read = (): IMyMatch[] => {
	try {
		const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
		return Array.isArray(value)
			? value.filter(
					(entry): entry is IMyMatch =>
						typeof (entry as Partial<IMyMatch>).id === 'string' &&
						typeof (entry as Partial<IMyMatch>).secret === 'string'
				)
			: [];
	} catch {
		return [];
	}
};

const [myMatches, setMyMatches] = createSignal<IMyMatch[]>(read());
export { myMatches };

const write = (entries: IMyMatch[]) => {
	const limited = entries.slice(0, MAX_MATCHES);
	localStorage.setItem(STORAGE_KEY, JSON.stringify(limited));
	setMyMatches(limited);
};

/** Logged-in users see all matches anyway, so their browser does not store any secrets. */
export const rememberMatch = (id: string, secret: string) => {
	if (isLoggedIn() !== true) {
		write([{ id, secret }, ...myMatches().filter((entry) => entry.id !== id)]);
	}
};

export const forgetMatch = (id: string) => {
	write(myMatches().filter((entry) => entry.id !== id));
};

/** Removes all matches which are not in the given list, e.g. because they were deleted. */
export const keepOnlyMatches = (ids: string[]) => {
	write(myMatches().filter((entry) => ids.includes(entry.id)));
};

export const isMyMatch = (id: string) => myMatches().some((entry) => entry.id === id);

export const getMySecret = (id: string) => myMatches().find((entry) => entry.id === id)?.secret;
