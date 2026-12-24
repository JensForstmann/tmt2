import { getToken, setIsLoggedIn } from './auth';
import { BASE_PATH } from './basePath';
import { t } from './locale';

export const API_HOST = import.meta.env.DEV
	? `${window.location.protocol}//${window.location.hostname}:8080`
	: '';

/** JSON body of an error response, the properties are only set for validation errors. */
interface IErrorResponse {
	name?: string;
	fields?: Record<string, { message: string }>;
}

type HttpMethods = 'GET' | 'PATCH' | 'POST' | 'DELETE' | 'PUT';
export const createFetcher = (token?: () => string | undefined) => {
	return async <T>(method: HttpMethods, path: string, body?: unknown): Promise<T | undefined> => {
		const tkn = getToken() ?? token?.();
		const response = await fetch(`${API_HOST}${path}`, {
			method: method,
			headers: {
				'Content-Type': 'application/json; charset=UTF-8',
				...(tkn ? { Authorization: tkn } : {}),
			},
			body: body ? JSON.stringify(body) : undefined,
		});

		if (response.status === 401) {
			// must be read first: pages which need a login leave as soon as the user is logged out
			const { pathname, search, hash } = window.location;
			const encodedPath = encodeURIComponent(
				pathname.slice(BASE_PATH.length) + search + hash
			);
			setIsLoggedIn(false);
			window.location.assign(`${BASE_PATH}/login?path=${encodedPath}`);
			return undefined;
		} else if (
			response.status >= 400 &&
			response.headers.get('Content-Type')?.startsWith('application/json')
		) {
			const errRespObj = (await response.json()) as IErrorResponse;
			if (errRespObj.name === 'ValidateError' && errRespObj.fields) {
				const errorStrings = [] as string[];
				Object.entries(errRespObj.fields).forEach(([key, { message }]) =>
					errorStrings.push(key + ': ' + message)
				);
				const errorString = errorStrings.join(', ');
				console.error('Fetcher error:', errorString);
				throw new Error(
					(errorStrings.length === 1 ? t('Error') : t('Errors')) + ': ' + errorString
				);
			} else {
				throw new Error(JSON.stringify(errRespObj));
			}
		} else if (response.status >= 400) {
			const text = await response.text();
			if (text) {
				throw new Error(text);
			} else {
				throw new Error(response.status.toLocaleString());
			}
		} else if (response.headers.get('Content-Type')?.startsWith('application/json')) {
			return response.json() as Promise<T>;
		} else {
			return undefined;
		}
	};
};
