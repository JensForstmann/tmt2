import { useParams, useSearchParams } from '@solidjs/router';
import { Component, createEffect, createSignal, For, Show } from 'solid-js';
import { getErrorMessage } from '../../../common';
import { connectionState, fetchMatch, fetchMatchEvents, globalStore } from '../App';
import { Chat } from '../components/Chat';
import { ElectionSummaryCard } from '../components/ElectionSummaryCard';
import { ErrorComponent } from '../components/ErrorComponent';
import { MatchGameServerCard } from '../components/GameServerCard';
import { Loader } from '../components/Loader';
import { LogViewer } from '../components/LogViewer';
import { MatchCard } from '../components/MatchCard';
import { MatchMapCard } from '../components/MatchMapCard';
import { NeedsAttentionCard } from '../components/NeedsAttentionCard';
import { NotLiveCard } from '../components/NotLiveCard';
import { PlayerListCard } from '../components/PlayerListCard';
import { Rcon } from '../components/Rcon';

export const MatchPage: Component = () => {
	const params = useParams();
	const [searchParams] = useSearchParams();
	const secret = () =>
		typeof searchParams.secret === 'string' ? searchParams.secret : undefined;
	const match = () => globalStore.matches?.find((m) => m.data.id === params.id)?.data;
	const logEvents = () => globalStore.matches?.find((m) => m.data.id === params.id)?.logEvents;
	const chatEvents = () => globalStore.matches?.find((m) => m.data.id === params.id)?.chatEvents;
	const [errorMessage, setErrorMessage] = createSignal('');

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
			setErrorMessage('');
			fetchMatch(params.id, s).catch((err: unknown) => setErrorMessage(getErrorMessage(err)));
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
			<Show when={match()} fallback={<Loader />}>
				{(match) => (
					<div class="space-y-5">
						<Show when={!match().isLive}>
							<NotLiveCard match={match()} />
						</Show>
						<Show when={match().isLive && match().needsAttentionSince !== null}>
							<NeedsAttentionCard match={match()} />
						</Show>
						<MatchCard match={match()} />
						<Show when={match().election.history.length > 0}>
							<ElectionSummaryCard match={match()} />
						</Show>
						<For each={match().matchMaps}>
							{(map, i) => <MatchMapCard match={match()} map={map} mapIndex={i()} />}
						</For>
						<MatchGameServerCard match={match()} />
						<PlayerListCard match={match()} />
						<Show when={chatEvents()}>
							{(messages) => (
								<Chat
									matchId={match().id}
									messages={messages()}
									secret={secret()}
								/>
							)}
						</Show>
						<Show when={logEvents()}>{(logs) => <LogViewer logs={logs()} />}</Show>
						<Rcon match={match()} />
					</div>
				)}
			</Show>
		</>
	);
};
