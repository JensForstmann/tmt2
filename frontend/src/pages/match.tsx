import { A, useParams, useSearchParams } from '@solidjs/router';
import { Component, createEffect, createSignal, For, Show } from 'solid-js';
import { getErrorMessage } from '../../../common';
import { connectionState, fetchMatch, fetchMatchEvents, globalStore } from '../App';
import { Chat } from '../components/Chat';
import { ElectionSummaryCard } from '../components/ElectionSummaryCard';
import { ErrorComponent } from '../components/ErrorComponent';
import { MatchGameServerCard } from '../components/GameServerCard';
import { Loader } from '../components/Loader';
import { LogViewer } from '../components/LogViewer';
import { MatchHeader } from '../components/MatchHeader';
import { MatchMapCard } from '../components/MatchMapCard';
import { NeedsAttentionCard } from '../components/NeedsAttentionCard';
import { NotLiveCard } from '../components/NotLiveCard';
import { PlayerListCard } from '../components/PlayerListCard';
import { Rcon } from '../components/Rcon';
import { isLoggedIn } from '../utils/auth';
import { t } from '../utils/locale';
import { getMySecret, rememberMatch } from '../utils/myMatches';

export const MatchPage: Component = () => {
	const params = useParams();
	// going directly to another match starts with a new page, otherwise e.g. the RCON output of the old one stays
	return (
		<Show when={params.id} keyed>
			<MatchPageContent />
		</Show>
	);
};

const MatchPageContent: Component = () => {
	const params = useParams();
	const [searchParams, setSearchParams] = useSearchParams();
	const secret = () =>
		typeof searchParams.secret === 'string' ? searchParams.secret : undefined;
	const match = () => globalStore.matches?.find((m) => m.data.id === params.id)?.data;
	const logEvents = () => globalStore.matches?.find((m) => m.data.id === params.id)?.logEvents;
	const chatEvents = () => globalStore.matches?.find((m) => m.data.id === params.id)?.chatEvents;
	const [errorMessage, setErrorMessage] = createSignal('');
	const [notFound, setNotFound] = createSignal(false);

	// a match of this browser can be opened without the secret in the link,
	// it's added to the link because the other pages (e.g. edit) need it too
	createEffect(() => {
		const storedSecret = isLoggedIn() !== true ? getMySecret(params.id ?? '') : undefined;
		if (!secret() && storedSecret) {
			setSearchParams({ secret: storedSecret }, { replace: true });
		}
	});

	/** Without a login a match can only be loaded with its secret. */
	const isSecretMissing = () => connectionState() === 'ANONYMOUS' && !secret();

	/**
	 * Every response changes the store, which runs the effect below again: without this a match which
	 * is not found (e.g. wrong secret) would be requested again and again.
	 */
	let lastRequest: string | undefined;

	createEffect(() => {
		const state = connectionState();
		const m = match();
		const l = logEvents();
		const s = secret();
		const canFetch = state === 'AUTHED' || (state === 'ANONYMOUS' && s);
		if ((m && l) || !canFetch) {
			return;
		}
		if (!m && params.id) {
			const id = params.id;
			const request = `${state} ${id} ${s ?? ''}`;
			if (request === lastRequest) {
				return;
			}
			lastRequest = request;
			setErrorMessage('');
			setNotFound(false);
			fetchMatch(id, s)
				.then((fetched) => {
					if (!fetched) {
						setNotFound(true);
					} else if (s) {
						rememberMatch(id, s);
					}
				})
				.catch((err: unknown) => setErrorMessage(getErrorMessage(err)));
			return;
		}
		if (!l && params.id) {
			setErrorMessage('');
			fetchMatchEvents(params.id).catch((err: unknown) =>
				setErrorMessage(getErrorMessage(err))
			);
		}
	});

	return (
		<>
			<ErrorComponent errorMessage={errorMessage()} />
			<Show
				when={match()}
				fallback={
					<Show when={notFound() || isSecretMissing()} fallback={<Loader />}>
						<ErrorComponent
							errorMessage={t('The match was not found or the link is incomplete.')}
						/>
						<Show when={isLoggedIn() !== true}>
							<div class="pt-4 text-center">
								<A
									href={`/login?path=${encodeURIComponent(`/matches/${params.id ?? ''}`)}`}
									class="btn btn-primary"
								>
									{t('Login')}
								</A>
							</div>
						</Show>
					</Show>
				}
			>
				{(match) => (
					<div class="space-y-5">
						{/* the page background behind the header hides the content scrolling below the nav bar */}
						<div class="bg-base-200 lg:sticky lg:top-(--header-height) lg:z-5 lg:pt-3 lg:pb-1">
							<MatchHeader match={match()} />
						</div>
						<Show when={!match().isLive}>
							<NotLiveCard match={match()} />
						</Show>
						<Show when={match().isLive && match().needsAttentionSince !== null}>
							<NeedsAttentionCard match={match()} />
						</Show>
						{/* main column grows to fit the scoreboard; on narrow screens (one column) the scoreboard scrolls instead */}
						<div class="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(min-content,2fr)_minmax(20rem,1fr)] xl:items-start">
							<div class="space-y-5">
								<For each={match().matchMaps}>
									{(map, i) => (
										<MatchMapCard match={match()} map={map} mapIndex={i()} />
									)}
								</For>
								{/* during the election it is the only card in this column and shows what the election waits for */}
								<Show
									when={
										match().state === 'ELECTION' ||
										match().election.history.length > 0
									}
								>
									<ElectionSummaryCard match={match()} />
								</Show>
							</div>
							<div class="space-y-5">
								<MatchGameServerCard match={match()} />
								<PlayerListCard match={match()} />
								<Show when={chatEvents()}>
									{(messages) => (
										<Chat
											matchId={match().id}
											messages={messages()}
											secret={secret()}
											canSend={match().isLive}
										/>
									)}
								</Show>
							</div>
						</div>
						{/* RCON only works while TMT supervises the match, without it the logs take the full width */}
						<div
							class="grid grid-cols-1 gap-5 xl:items-start"
							classList={{ 'xl:grid-cols-2': match().isLive }}
						>
							<Show when={logEvents()}>{(logs) => <LogViewer logs={logs()} />}</Show>
							<Show when={match().isLive}>
								<Rcon match={match()} />
							</Show>
						</div>
					</div>
				)}
			</Show>
		</>
	);
};
