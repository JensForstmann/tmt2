/**
 * The HTTP API without HTTP: calls the generated routes of the backend (including the validation of
 * the requests) with minimal versions of the Express objects.
 */
import { ValidateError } from '@tsoa/runtime';
import { Router } from 'express';
import { getErrorMessage } from '../../common';
import { improveElectionStepErrors } from '../../backend/src/electionStepErrors';
import { RegisterRoutes } from '../../backend/src/routes';

type Next = (err?: unknown) => void;
type Handler = (req: DemoRequest, res: DemoResponse, next: Next) => unknown;

interface Route {
	method: string;
	pattern: RegExp;
	params: string[];
	handlers: Handler[];
}

interface DemoRequest {
	params: Record<string, string>;
	query: Record<string, string | string[]>;
	body: unknown;
	get: (name: string) => string | undefined;
	header: (name: string) => string | undefined;
}

class DemoResponse {
	statusCode = 200;
	readonly headers: Record<string, string> = {};
	body: string | null = null;
	headersSent = false;
	writableEnded = false;

	constructor(private readonly onEnd: () => void) {}

	status(code: number) {
		this.statusCode = code;
		return this;
	}
	set(name: string, value: string) {
		this.headers[name] = value;
		return this;
	}
	json(data: unknown) {
		this.set('Content-Type', 'application/json; charset=utf-8');
		this.end(JSON.stringify(data));
	}
	text(data: string) {
		this.set('Content-Type', 'text/html; charset=utf-8');
		this.end(data);
	}
	end(data?: string) {
		this.body = data ?? null;
		this.headersSent = true;
		this.writableEnded = true;
		this.onEnd();
	}
}

const routes: Route[] = [];

const addRoute =
	(method: string) =>
	(path: string, ...handlers: Handler[]) => {
		const params: string[] = [];
		const pattern = path.replace(/:(\w+)/g, (_, name: string) => {
			params.push(name);
			return '([^/]+)';
		});
		routes.push({ method, pattern: new RegExp(`^${pattern}/?$`), params, handlers });
	};

export const registerRoutes = () => {
	RegisterRoutes({
		get: addRoute('GET'),
		post: addRoute('POST'),
		put: addRoute('PUT'),
		patch: addRoute('PATCH'),
		delete: addRoute('DELETE'),
	} as unknown as Router);
};

const getQuery = (searchParams: URLSearchParams) =>
	Object.fromEntries(
		[...new Set(searchParams.keys())].map((key) => {
			const values = searchParams.getAll(key);
			return [key, values.length > 1 ? values : (values[0] ?? '')];
		})
	);

/** Same as the error handler in backend/src/index.ts. */
const handleError = (err: unknown, res: DemoResponse) => {
	if (err instanceof ValidateError) {
		improveElectionStepErrors(err);
		res.status(400).json(err);
		return;
	}
	const status =
		typeof err === 'object' && err !== null && 'status' in err ? err.status : undefined;
	res.status(typeof status === 'number' ? status : 500).text(getErrorMessage(err));
};

export const handleRequest = (
	method: string,
	url: URL,
	headers: Headers,
	body: unknown
): Promise<DemoResponse> =>
	new Promise((resolve) => {
		const res = new DemoResponse(() => resolve(res));
		for (const route of routes) {
			const match = route.method === method ? route.pattern.exec(url.pathname) : null;
			if (!match) {
				continue;
			}
			const getHeader = (name: string) => headers.get(name) ?? undefined;
			const req: DemoRequest = {
				params: Object.fromEntries(
					route.params.map((name, i) => [name, decodeURIComponent(match[i + 1] ?? '')])
				),
				query: getQuery(url.searchParams),
				body,
				get: getHeader,
				header: getHeader,
			};
			const run = (index: number) => {
				const next: Next = (err) => {
					if (err !== undefined) {
						handleError(err, res);
					} else {
						run(index + 1);
					}
				};
				Promise.resolve()
					.then(() => route.handlers[index]?.(req, res, next))
					.catch(next);
			};
			run(0);
			return;
		}
		res.status(404).text('Not Found');
	});

const toResponse = (res: DemoResponse) =>
	new Response(res.statusCode === 204 ? null : res.body, {
		status: res.statusCode,
		headers: res.headers,
	});

/** Requests of the frontend to the API are answered by the backend in the browser. */
export const installFetch = () => {
	const realFetch = window.fetch.bind(window);
	window.fetch = async (input, init) => {
		const url = new URL(input instanceof Request ? input.url : input, window.location.href);
		if (url.hostname === window.location.hostname && url.pathname.startsWith('/api/')) {
			const body: unknown =
				typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
			return toResponse(
				await handleRequest(init?.method ?? 'GET', url, new Headers(init?.headers), body)
			);
		}
		if (url.origin === window.location.origin) {
			return realFetch(input, init);
		}
		// the only other requests are webhooks: the demo must not send anything to other servers
		console.info(`[TMT demo] Webhook to ${url.href} (not sent):`, init?.body);
		return new Response(null, { status: 204 });
	};
};
