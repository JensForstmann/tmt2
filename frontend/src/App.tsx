import { RouteSectionProps } from '@solidjs/router';
import { Component, createEffect, createSignal, on, onCleanup, onMount, untrack } from 'solid-js';
import { createStore } from 'solid-js/store';
import {
	AuthRequest,
	ChatEvent,
	WebSocketEvent,
	GetEventsRequest,
	GetEventsResponse,
	GetMatchesRequest,
	GetMatchesResponse,
	IMatch,
	LogEvent,
	getErrorMessage,
} from '../../common';
import { AttentionToasts } from './components/AttentionToasts';
import { ConfirmDialog } from './components/ConfirmDialog';
import { ConnectionBanner } from './components/ConnectionBanner';
import { ErrorToast } from './components/ErrorToast';
import { NavBar } from './components/NavBar';
import { Toasts } from './components/Toasts';
import { startAttentionAlerts } from './utils/attentionAlert';
import { getToken, isLoggedIn } from './utils/auth';
import { onKillFeedEvent } from './utils/killFeed';
import { currentLocale } from './utils/locale';
import { forgetMatchesNotFound, isMyMatch, myMatches } from './utils/myMatches';
import { syncServerTime } from './utils/serverTime';
import { updateDarkClasses } from './utils/theme';
import { createWebSocket } from './utils/webSocket';

interface GlobalStoreMatch {
	data: IMatch;
	/** undefined until explicitly requested */
	chatEvents?: ChatEvent[];
	/** undefined until explicitly requested */
	logEvents?: LogEvent[];
}
const [globalStore, setGlobalStore] = createStore<{
	matches?: GlobalStoreMatch[];
}>();
export { globalStore };

/**
 * Matches to show in lists: all for logged-in users, otherwise only those created or opened in this browser
 * (the store might still contain all matches after a logout).
 */
export const getVisibleMatches = () =>
	globalStore.matches?.filter((m) => isLoggedIn() === true || isMyMatch(m.data.id));

export const fetchMatch = async (matchId: string, secret?: string) => {
	const matches = await fetchMatches([{ id: matchId, secret: secret }]);
	if (matches[0]) {
		return matches[0];
	}
};

export const fetchMatches = async (matches: GetMatchesRequest['matches']) => {
	const res = await sendRequest<GetMatchesResponse>({
		request: 'GET_MATCHES',
		matches: matches,
	} satisfies GetMatchesRequest);
	syncServerTime(res.timestamp);
	setGlobalStore('matches', (existing): GlobalStoreMatch[] => {
		const existingWithoutNew =
			existing?.filter((e) => res.matches.find((m) => m.id === e.data.id) === undefined) ??
			[];
		return [
			...existingWithoutNew,
			...res.matches.map((r): GlobalStoreMatch => ({
				data: r,
			})),
		];
	});
	return res.matches;
};

export const fetchMatchEvents = async (id: string) => {
	const existing = globalStore.matches?.findIndex((m) => m.data.id === id) ?? -1;
	if (existing < 0) {
		throw new Error('Match is unknown, cannot get events');
	}
	const res = await sendRequest<GetEventsResponse>({
		request: 'GET_EVENTS',
		matchId: id,
		eventTypes: ['CHAT', 'LOG'],
	} satisfies GetEventsRequest);
	const chatEvents = res.events.filter((e) => e.type === 'CHAT');
	const logEvents = res.events.filter((e) => e.type === 'LOG');
	setGlobalStore('matches', existing, 'chatEvents', chatEvents);
	setGlobalStore('matches', existing, 'logEvents', logEvents);
};

const [connectionState, setConnectionState] = createSignal<'CLOSED' | 'AUTHED' | 'ANONYMOUS'>(
	'CLOSED'
);
export { connectionState };

const onEvent = (event: WebSocketEvent) => {
	syncServerTime(event.timestamp);

	if (event.type === 'MATCH_CREATE') {
		setGlobalStore('matches', (existing) => [...(existing ?? []), { data: event.match }]);
		return;
	}

	if (event.type === 'KILL' || event.type === 'KILL_ASSIST') {
		onKillFeedEvent(event);
		return;
	}

	if (!globalStore.matches) {
		return;
	}
	const matchIndex = globalStore.matches.findIndex((m) => m.data.id === event.matchId);
	if (matchIndex < 0) {
		return;
	}
	const match = globalStore.matches[matchIndex];
	if (event.type === 'CHAT' && match.chatEvents) {
		setGlobalStore('matches', matchIndex, 'chatEvents', (existing) => [
			...(existing ?? []),
			event,
		]);
	} else if (event.type === 'LOG' && match.logEvents) {
		setGlobalStore('matches', matchIndex, 'logEvents', (existing) => [
			...(existing ?? []),
			event,
		]);
	} else if (event.type === 'MATCH_UPDATE') {
		// the path is only known at runtime, so it cannot be checked by the types of the store setter
		(setGlobalStore as (...pathAndValue: unknown[]) => void)(
			'matches',
			matchIndex,
			'data',
			...event.path,
			event.value
		);
	}
};

const WebSocket = createWebSocket({
	onEvent: onEvent,
	onPing: (response) => syncServerTime(response.timestamp),
	connect: true,
	autoReconnect: true,
});
export const sendRequest = WebSocket.sendRequest;
export { WebSocket as webSocket };

const [errorMessage, setErrorMessage] = createSignal('');

/**
 * Errors while there is no connection are not shown: the connection banner already explains them
 * (e.g. "WebSocket connection closed" of requests which were still waiting for their response).
 */
const setGlobalErrorMessage = (message: string) => {
	if (message && untrack(WebSocket.state) !== 'OPEN') {
		console.warn(`Not shown while disconnected: ${message}`);
		return;
	}
	setErrorMessage(message);
};
export { setGlobalErrorMessage };

/**
 * For whom the matches were loaded: all matches when logged in, otherwise only the ones of this browser.
 * They are loaded once for the whole app, so that e.g. the notifications in the nav bar are correct on every page.
 */
let loadedFor: 'AUTHED' | 'ANONYMOUS' | undefined;

/** Set when the matches have been received (not when they are requested). */
const [matchesLoadedFor, setMatchesLoadedFor] = createSignal<'AUTHED' | 'ANONYMOUS'>();

/**
 * If the matches for the current connection (logged in or not) have been received.
 * While disconnected the ones received before stay visible.
 */
export const areMatchesLoaded = () =>
	connectionState() === 'CLOSED'
		? matchesLoadedFor() !== undefined
		: matchesLoadedFor() === connectionState();

const loadMatches = (state: 'AUTHED' | 'ANONYMOUS') => {
	if (state === 'AUTHED') {
		fetchMatches(undefined)
			.then(() => setMatchesLoadedFor(state))
			.catch((err: unknown) => setGlobalErrorMessage(getErrorMessage(err)));
		return;
	}
	const mine = untrack(myMatches);
	if (mine.length === 0) {
		setMatchesLoadedFor(state);
		return;
	}
	fetchMatches(mine)
		.then((matches) => {
			forgetMatchesNotFound(
				mine.map((m) => m.id),
				matches.map((m) => m.id)
			);
			setMatchesLoadedFor(state);
		})
		.catch((err: unknown) => setGlobalErrorMessage(getErrorMessage(err)));
};

export const App: Component<RouteSectionProps> = (props) => {
	onMount(updateDarkClasses);
	startAttentionAlerts();

	// e.g. for screen readers and the translation of the browser
	createEffect(() => {
		document.documentElement.lang = currentLocale();
	});

	// the error belongs to the previous page
	createEffect(
		on(
			() => props.location.pathname,
			() => setErrorMessage(''),
			{ defer: true }
		)
	);

	// sticky elements below the header need its height, which changes with the connection banner
	let header!: HTMLElement;
	onMount(() => {
		const observer = new ResizeObserver(() => {
			document.documentElement.style.setProperty(
				'--header-height',
				`${header.offsetHeight}px`
			);
		});
		observer.observe(header);
		onCleanup(() => observer.disconnect());
	});

	createEffect(() => {
		const state = connectionState();
		if (state === 'CLOSED') {
			// after a reconnect everything is loaded again: things might have happened meanwhile
			// (e.g. new matches), and only then the backend sends their events to this connection
			loadedFor = undefined;
			return;
		}
		if (state === loadedFor) {
			return;
		}
		loadedFor = state;
		loadMatches(state);
	});

	createEffect(() => {
		const state = WebSocket.state();
		const token = getToken();
		if (isLoggedIn() === undefined) {
			// not known yet (backend was not reachable at startup): admins must not load as anonymous
			setConnectionState('CLOSED');
			return;
		}
		if (state === 'OPEN' && !token) {
			setConnectionState('ANONYMOUS');
			return;
		}
		if (state === 'OPEN' && token) {
			sendRequest({
				request: 'AUTH',
				token: token,
			} satisfies AuthRequest)
				.then(() => setConnectionState('AUTHED'))
				.catch((err: unknown) => setGlobalErrorMessage(getErrorMessage(err)));
			return;
		}
		if (state !== 'OPEN') {
			setConnectionState('CLOSED');
			return;
		}
	});

	return (
		<>
			<header class="sticky top-0 z-10" ref={header}>
				<NavBar />
				<ConnectionBanner />
			</header>
			<main class="container mx-auto px-4 pt-8">{props.children}</main>
			<Toasts>
				<ErrorToast errorMessage={errorMessage()} onClose={() => setErrorMessage('')} />
				<AttentionToasts />
			</Toasts>
			<ConfirmDialog />
			<footer class="pt-8" />
		</>
	);
};
