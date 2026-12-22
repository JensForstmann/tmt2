import { RouteSectionProps } from '@solidjs/router';
import { Component, createEffect, createSignal, onMount } from 'solid-js';
import { createStore } from 'solid-js/store';
import {
	AuthRequest,
	ChatEvent,
	Event,
	GetEventsRequest,
	GetEventsResponse,
	GetMatchesRequest,
	GetMatchesResponse,
	IMatch,
	LogEvent,
	getErrorMessage,
} from '../../common';
import { ErrorComponent } from './components/ErrorComponent';
import { NavBar } from './components/NavBar';
import { getToken, isLoggedIn } from './utils/auth';
import { isMyMatch } from './utils/myMatches';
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

const onEvent = (event: Event) => {
	syncServerTime(event.timestamp);

	if (event.type === 'MATCH_CREATE') {
		setGlobalStore('matches', (existing) => [...(existing ?? []), { data: event.match }]);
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

const [errorMessage, setErrorMessage] = createSignal('');
export { setErrorMessage as setGlobalErrorMessage };

const onConnect = () => {
	if (!globalStore.matches || globalStore.matches.length === 0) {
		return;
	}

	// refetch all matches from global store to receive events again
	fetchMatches(
		globalStore.matches.map((m) => ({ id: m.data.id, secret: m.data.tmtSecret }))
	).catch((err: unknown) => setErrorMessage(getErrorMessage(err)));
};

const WebSocket = createWebSocket({
	onEvent: onEvent,
	afterConnect: onConnect,
	connect: true,
	autoReconnect: true,
});
export const sendRequest = WebSocket.sendRequest;

export const App: Component<RouteSectionProps> = (props) => {
	onMount(updateDarkClasses);

	createEffect(() => {
		const state = WebSocket.state();
		const token = getToken();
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
				.catch((err: unknown) => setErrorMessage(getErrorMessage(err)));
			return;
		}
		if (state !== 'OPEN') {
			setConnectionState('CLOSED');
			return;
		}
	});

	return (
		<>
			<header class="sticky top-0 z-10">
				<NavBar />
			</header>
			<main class="container mx-auto px-4 pt-8">
				<ErrorComponent errorMessage={errorMessage()} />
				{props.children}
			</main>
			<footer class="pt-8" />
		</>
	);
};
