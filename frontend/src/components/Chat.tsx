import { Component, createSignal, Show } from 'solid-js';
import { ChatEvent, escapeRconSayString, getErrorMessage } from '../../../common';
import { SvgSend } from '../assets/Icons';
import { createFetcher } from '../utils/fetcher';
import { t } from '../utils/locale';
import { onEnter } from '../utils/onEnter';
import { Card } from './Card';
import { SideBadge } from './SideBadge';
import { ErrorComponent } from './ErrorComponent';
import { TextInput } from './Inputs';
import { ScrollArea } from './ScrollArea';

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
			})
			.catch((err: unknown) => setErrorMessage(getErrorMessage(err)));
	};

	return (
		<Card title={t('Chat')} class="text-center">
			<ScrollArea
				items={props.messages}
				label={t('Chat')}
				emptyText={t('No chat messages yet.')}
			>
				{formatChatEvent}
			</ScrollArea>
			<div class="h-4" />
			<Show
				when={props.canSend}
				fallback={
					<p class="text-base-content/60 text-sm">
						{t('Messages can only be sent while the match is supervised.')}
					</p>
				}
			>
				<div class="flex">
					<TextInput
						type="text"
						containerClass="grow"
						value={chatMessage()}
						onInput={(e) => setChatMessage(e.currentTarget.value)}
						onKeyDown={onEnter(() => sendChatMessage())}
						placeholder={t('Send chat message...')}
					/>
					<button class="ml-2 btn" onClick={() => sendChatMessage()}>
						<SvgSend />
						{t('Send')}
					</button>
				</div>
				<ErrorComponent errorMessage={errorMessage()} />
			</Show>
		</Card>
	);
};

const formatChatEvent = (e: ChatEvent) => {
	const d = new Date(e.timestamp);
	const teamChat = e.isTeamChat ? '(TEAM)' : '(ALL)';
	const teamName = e.playerTeam ? ` [${e.playerTeam.name}]` : '';
	const teamSide = e.player?.side ?? e.teamString;
	const playerName = e.player?.name ?? 'Console';
	return (
		<>
			<span title={d.toLocaleString()}>{d.toLocaleTimeString()}</span>
			{`: ${teamChat}${teamName} `}
			{teamSide && <SideBadge side={teamSide} />}
			{` ${playerName}: ${e.message}`}
		</>
	);
};
