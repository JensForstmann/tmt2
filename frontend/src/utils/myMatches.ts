import { createSignal } from 'solid-js';
import { isLoggedIn } from './auth';
import { getItem, setItem } from './storage';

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
		const value: unknown = JSON.parse(getItem(STORAGE_KEY) ?? '[]');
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
	setItem(STORAGE_KEY, JSON.stringify(limited));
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

/**
 * Removes the requested matches which were not found, e.g. because they were deleted.
 * Matches which were not requested are kept: they might have been added in the meantime.
 */
export const forgetMatchesNotFound = (requestedIds: string[], foundIds: string[]) => {
	write(
		myMatches().filter(
			(entry) => !requestedIds.includes(entry.id) || foundIds.includes(entry.id)
		)
	);
};

export const isMyMatch = (id: string) => myMatches().some((entry) => entry.id === id);

export const getMySecret = (id: string) => myMatches().find((entry) => entry.id === id)?.secret;
