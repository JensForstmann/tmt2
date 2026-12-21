import { useNavigate } from '@solidjs/router';
import { createSignal } from 'solid-js';
import { IConfig } from '../../../common';
import { API_HOST } from './fetcher';

export const [isLoggedIn, setIsLoggedIn] = createSignal<boolean>();

export const getToken = () => (isLoggedIn() ? localStorage.getItem('token') : null);

const isTokenOk = async (token: string | null): Promise<boolean> => {
	if (token === null) {
		return false;
	}
	const res = await fetch(`${API_HOST}/api/login`, {
		method: 'POST',
		headers: {
			Authorization: token,
		},
	});
	return res.status >= 200 && res.status <= 299;
};

const fetchAllowAnonymous = async (): Promise<boolean> => {
	try {
		const res = await fetch(`${API_HOST}/api/config`);
		return res.ok && ((await res.json()) as IConfig).allowAnonymous;
	} catch (err) {
		console.error(`Cannot get config: ${String(err)}`);
		return false;
	}
};

const [tokenOk, allowAnonymous] = await Promise.all([
	isTokenOk(localStorage.getItem('token')),
	fetchAllowAnonymous(),
]);
setIsLoggedIn(tokenOk);

/** Whether matches can be created without a login, does not change while the backend is running. */
export const isAnonymousAllowed = allowAnonymous;

export const canCreateMatches = () => isLoggedIn() === true || isAnonymousAllowed;

export const login = async (token: string): Promise<boolean> => {
	if (await isTokenOk(token)) {
		localStorage.setItem('token', token);
		setIsLoggedIn(true);
		return true;
	}
	return false;
};

export const logout = () => {
	localStorage.removeItem('token');
	setIsLoggedIn(false);
	useNavigate()('/');
};
