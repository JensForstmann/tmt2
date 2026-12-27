import { Component, createSignal, Show } from 'solid-js';
import { ChatEvent, escapeRconSayString, getErrorMessage } from '../../../common';
import { SvgSend } from '../assets/Icons';
import { createFetcher } from '../utils/fetcher';
import { t } from '../utils/locale';
import { onEnter } from '../utils/onEnter';
import { Card } from './Card';
import { ErrorComponent } from './ErrorComponent';
import { TextInput } from './Inputs';
import { ScrollArea, ScrollAreaRef } from './ScrollArea';

export const Chat: Component<{
	messages: ChatEvent[];
	matchId: string;
	secret?: string;
	/** Messages can only be sent while TMT supervises the match (the RCON connection exists). */
	canSend: boolean;
}> = (props) => {
	const [chatMessage, setChatMessage] = createSignal('');
	const [errorMessage, setErrorMessage] = createSignal('');
	const fetcher = createFetcher(() => props.secret);
	let scrollArea: ScrollAreaRef | undefined;
	const sendChatMessage = () => {
		if (chatMessage().trim() === '') {
			return;
		}
		fetcher('POST', `/api/matches/${props.matchId}/server/rcon`, [
			`say ${escapeRconSayString(chatMessage().trim())}`,
		])
			.then(() => {
				setChatMessage('');
				setErrorMessage('');
				scrollArea?.scrollToBottom();
			})
			.catch((err: unknown) => setErrorMessage(getErrorMessage(err)));
	};

	return (
		<Card
			title={t('Chat')}
			flush
			footer={
				<Show
					when={props.canSend}
					fallback={
						<p class="text-base-content/60 text-center text-sm">
							{t('Messages can only be sent while the match is supervised.')}
						</p>
					}
				>
					<div class="flex gap-2">
						<TextInput
							type="text"
							containerClass="grow"
							value={chatMessage()}
							onInput={(e) => setChatMessage(e.currentTarget.value)}
							onKeyDown={onEnter(() => sendChatMessage())}
							placeholder={t('Send chat message...')}
							aria-label={t('Send chat message...')}
						/>
						<button class="btn" onClick={() => sendChatMessage()}>
							<SvgSend />
							{t('Send')}
						</button>
					</div>
					<ErrorComponent errorMessage={errorMessage()} />
				</Show>
			}
		>
			<ScrollArea
				items={props.messages}
				label={t('Chat')}
				emptyText={t('No chat messages yet.')}
				class="px-5 pt-1 pb-4"
				ref={(area) => (scrollArea = area)}
			>
				{(message, index) => (
					<ChatMessage message={message} previous={props.messages[index() - 1]} />
				)}
			</ScrollArea>
		</Card>
	);
};

/** Messages of the same sender share one header if there is less time (ms) between them. */
const GROUP_TIME = 2 * 60 * 1000;

/** Chat commands of TMT, e.g. "!ready" or ".pick de_dust2", but not "..." */
const isCommand = (e: ChatEvent) => !!e.player && /^[.!][a-z]/i.test(e.message);

const getSide = (e: ChatEvent) => e.player?.side ?? e.teamString;

const getSideClass = (e: ChatEvent) => {
	switch (getSide(e)) {
		case 'CT':
			return 'text-ct-fg';
		case 'T':
		case 'TERRORIST':
			return 'text-t-fg';
		case 'Spectator':
			return 'text-spec-fg';
		default:
			return '';
	}
};

const isSameGroup = (a: ChatEvent, b: ChatEvent) =>
	a.player?.steamId64 === b.player?.steamId64 &&
	getSide(a) === getSide(b) &&
	a.isTeamChat === b.isTeamChat &&
	Date.parse(b.timestamp) - Date.parse(a.timestamp) < GROUP_TIME;

const Time: Component<{ timestamp: string }> = (props) => {
	const date = () => new Date(props.timestamp);
	return (
		<time
			class="text-base-content/60 ml-auto shrink-0 text-xs tabular-nums"
			dateTime={props.timestamp}
			title={date().toLocaleString()}
		>
			{date().toLocaleTimeString(undefined, { timeStyle: 'short' })}
		</time>
	);
};

const ChatMessage: Component<{
	message: ChatEvent;
	/** The message above. */
	previous?: ChatEvent;
}> = (props) => {
	const isGrouped = () => !!props.previous && isSameGroup(props.previous, props.message);
	return (
		<>
			<Show when={!isGrouped()}>
				<div class="flex items-baseline gap-2 pt-3 text-sm">
					<span
						class={`truncate font-semibold ${getSideClass(props.message)}`}
						title={[props.message.playerTeam?.name, getSide(props.message)]
							.filter(Boolean)
							.join(' - ')}
					>
						{props.message.player?.name ?? 'Console'}
					</span>
					<Show when={props.message.isTeamChat}>
						<span class="badge badge-sm badge-ghost">{t('Team')}</span>
					</Show>
					<Time timestamp={props.message.timestamp} />
				</div>
			</Show>
			<p
				classList={{ 'font-mono text-sm leading-6': isCommand(props.message) }}
				title={new Date(props.message.timestamp).toLocaleString()}
			>
				{props.message.message}
			</p>
		</>
	);
};
