import { useNavigate } from '@solidjs/router';
import { createSignal } from 'solid-js';
import { IConfig, getErrorMessage } from '../../../common';
import { API_HOST } from './fetcher';
import { t } from './locale';
import { getItem, removeItem, setItem } from './storage';

export const [isLoggedIn, setIsLoggedIn] = createSignal<boolean>();

export const getToken = () => (isLoggedIn() ? getItem('token') : null);

/** The backend did not answer (not reachable, or e.g. a proxy reports it as down). */
class BackendUnreachableError extends Error {}

const assertReachable = (res: Response) => {
	if (res.status >= 500) {
		throw new BackendUnreachableError(`${t('Cannot connect to TMT.')} (HTTP ${res.status})`);
	}
};

const fetchOrThrowUnreachable = async (...args: Parameters<typeof fetch>) => {
	try {
		const res = await fetch(...args);
		assertReachable(res);
		return res;
	} catch (err) {
		if (err instanceof BackendUnreachableError) {
			throw err;
		}
		throw new BackendUnreachableError(t('Cannot connect to TMT.'), { cause: err });
	}
};

/** @throws BackendUnreachableError, so that a token is not taken as wrong only because the backend is down */
const isTokenOk = async (token: string | null): Promise<boolean> => {
	if (token === null) {
		return false;
	}
	const res = await fetchOrThrowUnreachable(`${API_HOST}/api/login`, {
		method: 'POST',
		headers: {
			Authorization: token,
		},
	});
	return res.ok;
};

const fetchAllowAnonymous = async (): Promise<boolean> => {
	const res = await fetchOrThrowUnreachable(`${API_HOST}/api/config`);
	return res.ok && ((await res.json()) as IConfig).allowAnonymous;
};

const [allowAnonymous, setAllowAnonymous] = createSignal(false);

/** Whether matches can be created without a login, does not change while the backend is running. */
export const isAnonymousAllowed = allowAnonymous;

export const canCreateMatches = () => isLoggedIn() === true || isAnonymousAllowed();

const loadAuthState = async () => {
	const [tokenOk, anonymousAllowed] = await Promise.all([
		isTokenOk(getItem('token')),
		fetchAllowAnonymous(),
	]);
	setAllowAnonymous(anonymousAllowed);
	setIsLoggedIn(tokenOk);
};

/** Delays between attempts while the backend cannot be reached, the last one is repeated. */
const RETRY_DELAYS_MS = [1_000, 2_000, 5_000];

const retryLoadAuthState = (attempt: number) => {
	const delay = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];
	setTimeout(() => {
		loadAuthState().catch((err: unknown) => {
			console.warn(`Cannot load the login state: ${getErrorMessage(err)}`);
			retryLoadAuthState(attempt + 1);
		});
	}, delay);
};

// Usually the state is known before the app is shown (no flickering of logged out content).
// If the backend cannot be reached, the app is shown anyway (it shows that there is no connection)
// and the state stays unknown (isLoggedIn() === undefined) until the backend answers.
await loadAuthState().catch((err: unknown) => {
	console.warn(`Cannot load the login state: ${getErrorMessage(err)}`);
	retryLoadAuthState(0);
});

export const login = async (token: string): Promise<boolean> => {
	if (await isTokenOk(token)) {
		setItem('token', token);
		setIsLoggedIn(true);
		return true;
	}
	return false;
};

export const logout = () => {
	removeItem('token');
	setIsLoggedIn(false);
	useNavigate()('/');
};
