/** The in-game view of the simulated game servers: the visitor can write as one of the players. */
import {
	Component,
	createEffect,
	createMemo,
	createSignal,
	For,
	Match,
	on,
	onCleanup,
	Show,
	Switch,
} from 'solid-js';
import { colors } from '../../backend/src/gameServer';
import { SvgKeyboardArrowDown } from '../src/assets/Icons';
import { SideBadge } from '../src/components/SideBadge';
import { resetDemo, skipTime } from './backend';
import { createDraggable } from './draggable';
import { DEMO_TOKEN } from './shims/storage';
import { getMatch } from './sim/ai';
import { getPlayer } from './sim/server';
import { FeedEntry, SimServer } from './sim/types';
import * as World from './sim/world';

const REFRESH_INTERVAL_MS = 400;

/** see the comments in backend/src/gameServer.ts */
const COLOR_VALUES: Record<string, string> = {
	[colors.white]: 'inherit',
	[colors.red]: '#ff0000',
	[colors.purple]: '#bb82f0',
	[colors.green]: '#41ff41',
	[colors.lightGreen]: '#c0ff91',
	[colors.lime]: '#a3ff48',
	[colors.lightRed]: '#ff4141',
	[colors.grey]: '#c6cbd0',
	[colors.lightOrange]: '#ede47b',
	[colors.blue]: '#5f99d9',
	[colors.darkBlue]: '#4c6aff',
	[colors.violet]: '#8948ff',
	[colors.magenta]: '#d32de6',
	[colors.softRed]: '#eb4c4c',
	[colors.orange]: '#e4af3a',
};

/** Splits a text at the color codes of the game. */
const parseColors = (text: string) => {
	const parts: { color: string; text: string }[] = [];
	let color = 'inherit';
	for (const char of text) {
		const nextColor = COLOR_VALUES[char];
		const last = parts.at(-1);
		if (nextColor) {
			color = nextColor;
		} else if (last?.color === color) {
			last.text += char;
		} else {
			parts.push({ color, text: char });
		}
	}
	return parts;
};

const Feed: Component<{ entry: FeedEntry }> = (props) => (
	<div class="wrap-anywhere">
		<Switch>
			<Match when={props.entry.kind === 'INFO'}>
				<span class="opacity-60">* {props.entry.text}</span>
			</Match>
			<Match when={props.entry.kind === 'KILL'}>
				<span class="opacity-60">{props.entry.text}</span>
			</Match>
			<Match when={props.entry.kind === 'CONSOLE'}>
				<For each={parseColors(props.entry.text)}>
					{(part) => <span style={{ color: part.color }}>{part.text}</span>}
				</For>
			</Match>
			<Match when={props.entry.kind === 'PLAYER'}>
				<span style={{ color: props.entry.side === 'CT' ? '#b6d4ee' : '#ead28b' }}>
					{props.entry.isTeamChat ? '(TEAM) ' : ''}
					{props.entry.name}
				</span>
				: {props.entry.text}
			</Match>
		</Switch>
	</div>
);

/** Distance to the bottom (px) which still counts as "at the bottom". */
const BOTTOM_TOLERANCE = 32;

/**
 * Stays at the bottom, unless the visitor scrolls up to read older lines. Like the ScrollArea of the
 * frontend, but that one doesn't support that old lines are removed.
 */
const FeedArea: Component<{
	feed: FeedEntry[];
	/** another one: starts at the bottom again */
	serverKey: string;
	ref: (area: { scrollToBottom: () => void }) => void;
}> = (props) => {
	let element!: HTMLDivElement;
	let isFollowing = true;
	let lastScrollTop = 0;
	/** New lines arrived while the visitor was reading older ones. */
	const [hasNewLines, setHasNewLines] = createSignal(false);

	const scrollToBottom = () => {
		isFollowing = true;
		setHasNewLines(false);
		element.scrollTop = element.scrollHeight;
		lastScrollTop = element.scrollTop;
	};
	// eslint-disable-next-line solid/reactivity
	props.ref({ scrollToBottom });

	const onScroll = () => {
		const { scrollTop, scrollHeight, clientHeight } = element;
		if (scrollHeight - scrollTop - clientHeight < BOTTOM_TOLERANCE) {
			isFollowing = true;
			setHasNewLines(false);
		} else if (scrollTop < lastScrollTop) {
			// only scrolling up stops it: new lines can be added before the event of the last scroll arrives
			isFollowing = false;
		}
		lastScrollTop = scrollTop;
	};

	// memos, because the props are set again with each tick, even if nothing has changed
	const serverKey = createMemo(() => props.serverKey);
	const lastId = createMemo(() => props.feed.at(-1)?.id);
	createEffect(
		on([serverKey, lastId], ([key], previous) => {
			if (isFollowing || key !== previous?.[0]) {
				scrollToBottom();
			} else {
				setHasNewLines(true);
			}
		})
	);

	return (
		<div class="relative">
			{/* can be focused to scroll with the keyboard */}
			<div
				ref={element}
				class="rounded-field h-56 overflow-y-auto bg-neutral-900 p-2 font-mono text-xs leading-5 text-neutral-100"
				role="log"
				aria-label="Game chat"
				tabindex="0"
				onScroll={onScroll}
			>
				<For each={props.feed}>{(entry) => <Feed entry={entry} />}</For>
			</div>
			<Show when={hasNewLines()}>
				<button
					class="btn btn-primary btn-sm absolute bottom-3 left-1/2 -translate-x-1/2 shadow-md"
					onClick={scrollToBottom}
				>
					<SvgKeyboardArrowDown class="h-5" />
					New messages
				</button>
			</Show>
		</div>
	);
};

/** The commands which are useful in the current state of the match. */
const getCommands = (server: SimServer): string[] => {
	const match = getMatch(server);
	if (match?.state === 'ELECTION') {
		const step = match.electionSteps[match.election.currentStep];
		if (match.election.currentSubStep === 'SIDE') {
			return ['.ct', '.t', '.restart'];
		}
		const mode = step?.map.mode;
		const command = mode === 'BAN' ? '.ban' : mode === 'PICK' ? '.pick' : '.agree';
		return [
			...match.election.remainingMaps.map(
				(map) => `${command} ${map.split('/').at(-1) ?? ''}`
			),
			'.help',
			'.restart',
		];
	}
	switch (match?.state === 'MATCH_MAP' ? match.matchMaps[match.currentMap]?.state : undefined) {
		case 'WARMUP':
			return ['.ready', '.unready', '.team', '.admin'];
		case 'KNIFE':
			return ['.restart', '.admin'];
		case 'AFTER_KNIFE':
			return ['.stay', '.switch', '.ct', '.t', '.restart'];
		case 'IN_PROGRESS':
			return ['.pause', '.tac', '.admin', '.help'];
		case 'PAUSED':
			return ['.ready', '.unready', '.admin'];
		default:
			return [];
	}
};

const getLabel = (server: SimServer) => {
	const match = getMatch(server);
	return match
		? `${match.teamA.name} – ${match.teamB.name}`
		: `${server.ip}:${server.port} (no match)`;
};
const getKey = (server: SimServer) => `${server.ip}:${server.port}`;

export const DemoPanel: Component<{ isFirstVisit: boolean }> = (props) => {
	const [isOpen, setIsOpen] = createSignal(false);
	// eslint-disable-next-line solid/reactivity
	const [isIntroShown, setIsIntroShown] = createSignal(props.isFirstVisit);
	const [serverKey, setServerKey] = createSignal('');
	const [playerId, setPlayerId] = createSignal<number>();
	const [message, setMessage] = createSignal('');
	const [isTeamChat, setIsTeamChat] = createSignal(false);
	const [isSkipping, setIsSkipping] = createSignal(false);
	const consoleWindow = createDraggable('demoConsolePosition');
	const openButton = createDraggable('demoButtonPosition');

	// the state of the simulation is plain data: look at it regularly
	const [tick, setTick] = createSignal(0);
	/** Reads something again with each tick, because the servers themselves are not reactive. */
	const live = <T,>(read: () => T) => {
		tick();
		return read();
	};
	const interval = setInterval(() => isOpen() && setTick((n) => n + 1), REFRESH_INTERVAL_MS);
	onCleanup(() => clearInterval(interval));

	const servers = () => {
		tick();
		return World.getServers().filter((s) => getMatch(s) !== undefined || s.players.length > 0);
	};
	const server = () =>
		servers().find((s) => getKey(s) === serverKey()) ??
		servers().find((s) => getMatch(s) !== undefined) ??
		servers()[0];
	const canSkip = () => {
		const current = server();
		return !isSkipping() && current !== undefined && getMatch(current) !== undefined;
	};
	const player = () => {
		const current = server();
		return current && (getPlayer(current, playerId() ?? null) ?? current.players[0]);
	};
	const feed = createMemo<FeedEntry[]>(() => [...(server()?.feed ?? [])]);

	const open = () => {
		// show the server of the match which is currently opened, otherwise stay at the first one
		const matchId = /\/matches\/([^/]+)/.exec(window.location.pathname)?.[1];
		const current = World.getServers().find((s) => getMatch(s)?.id === matchId) ?? server();
		if (current) {
			setServerKey(getKey(current));
		}
		setIsIntroShown(false);
		setIsOpen(true);
	};

	let feedArea: { scrollToBottom: () => void } | undefined;

	const send = (text: string) => {
		const currentServer = server();
		const currentPlayer = player();
		if (currentServer && currentPlayer && text.trim()) {
			World.sayAsPlayer(currentServer, currentPlayer, text, isTeamChat());
			setTick((n) => n + 1);
			feedArea?.scrollToBottom();
		}
	};

	const skip = (isDone: (server: SimServer) => boolean, limitMinutes: number) => {
		const current = server();
		if (!current || !canSkip()) {
			return;
		}
		setServerKey(getKey(current)); // stay at this match
		setIsSkipping(true);
		skipTime(() => isDone(current), limitMinutes)
			.catch((err: unknown) => console.error(err))
			.finally(() => setIsSkipping(false));
	};
	const skipRound = () => {
		const current = server();
		const rounds = current && current.scoreCt + current.scoreT;
		skip((s) => s.scoreCt + s.scoreT !== rounds || s.phase === 'GAME_OVER', 5);
	};
	const skipMap = () => {
		let hasStarted = false;
		skip((s) => {
			hasStarted ||= s.phase !== 'GAME_OVER';
			return (hasStarted && s.phase === 'GAME_OVER') || !getMatch(s);
		}, 90);
	};

	return (
		<>
			<Show when={isIntroShown()}>
				<div class="bg-base-100 border-base-content/10 rounded-box fixed bottom-16 left-4 z-20 w-80 max-w-[calc(100vw-2rem)] border p-4 text-sm shadow-lg">
					<p class="font-semibold">Welcome to the TMT demo</p>
					<p class="pt-1">
						Everything runs in your browser, the matches and players are simulated. Try
						everything: create matches, write in the chat (the players answer), pause,
						load round backups or execute RCON commands.
					</p>
					<p class="pt-1">
						Open the game console to write TMT's chat commands as one of the players.
					</p>
					<div class="flex justify-end gap-2 pt-3">
						<button class="btn btn-sm btn-ghost" onClick={() => setIsIntroShown(false)}>
							Close
						</button>
						<button class="btn btn-sm btn-primary" onClick={open}>
							Open game console
						</button>
					</div>
				</div>
			</Show>
			<Show
				when={isOpen()}
				fallback={
					<button
						ref={openButton.ref}
						class="btn btn-primary fixed bottom-4 left-4 z-20 touch-none shadow-lg"
						style={openButton.style()}
						title="Drag to move"
						onPointerDown={openButton.onPointerDown}
						onClick={(e) => openButton.isClick(e) && open()}
					>
						Demo: game console
					</button>
				}
			>
				<section
					ref={consoleWindow.ref}
					aria-label="Game console of the demo"
					class="bg-base-100 border-base-content/10 rounded-box fixed bottom-4 left-4 z-20 flex max-h-[calc(100dvh-1rem)] w-md max-w-[calc(100vw-1rem)] flex-col gap-2 overflow-y-auto border p-3 text-sm shadow-lg *:shrink-0"
					style={consoleWindow.style()}
				>
					<div
						class="-m-3 mb-0 flex cursor-move touch-none items-center justify-between gap-2 p-3 pb-0 select-none"
						title="Drag to move, double-click to move it back to the corner"
						onPointerDown={consoleWindow.onPointerDown}
						onDblClick={consoleWindow.reset}
					>
						<span class="font-semibold">Game console</span>
						<button
							class="btn btn-sm btn-ghost"
							title=""
							onPointerDown={(e) => e.stopPropagation()}
							onDblClick={(e) => e.stopPropagation()}
							onClick={() => setIsOpen(false)}
						>
							Close
						</button>
					</div>
					<Show when={server()} fallback={<p>No match is running at the moment.</p>}>
						{(server) => (
							<>
								<select
									class="select select-sm w-full"
									aria-label="Match"
									onChange={(e) => setServerKey(e.currentTarget.value)}
								>
									<For each={servers().map(getKey)}>
										{(key) => (
											<option value={key} selected={key === getKey(server())}>
												{getLabel(
													servers().find((s) => getKey(s) === key) ??
														server()
												)}
											</option>
										)}
									</For>
								</select>
								<FeedArea
									feed={feed()}
									serverKey={getKey(server())}
									ref={(area) => (feedArea = area)}
								/>
								<Show
									when={player()}
									fallback={<p>The players are joining the server …</p>}
								>
									{(player) => (
										<>
											<div class="flex items-center gap-2">
												<span class="shrink-0">Write as</span>
												<SideBadge side={live(() => player().side)} />
												<select
													class="select select-sm grow"
													aria-label="Player"
													onChange={(e) =>
														setPlayerId(Number(e.currentTarget.value))
													}
												>
													<For
														each={live(() =>
															server().players.map((p) => p.id)
														)}
													>
														{(id) => (
															<option
																value={id}
																selected={id === player().id}
															>
																{getPlayer(server(), id)?.name}
																{getPlayer(server(), id)?.team ===
																'TEAM_A'
																	? ' (Team A)'
																	: ' (Team B)'}
															</option>
														)}
													</For>
												</select>
												<label class="flex shrink-0 items-center gap-1">
													<input
														type="checkbox"
														class="checkbox checkbox-xs"
														checked={isTeamChat()}
														onChange={(e) =>
															setIsTeamChat(e.currentTarget.checked)
														}
													/>
													Team chat
												</label>
											</div>
											<div class="flex max-h-20 flex-wrap gap-1 overflow-y-auto">
												<For each={live(() => getCommands(server()))}>
													{(command) => (
														<button
															class="btn btn-xs"
															onClick={() => send(command)}
														>
															{command}
														</button>
													)}
												</For>
											</div>
											<form
												class="flex gap-2"
												onSubmit={(e) => {
													e.preventDefault();
													send(message());
													setMessage('');
												}}
											>
												<input
													class="input input-sm grow"
													aria-label="Message"
													placeholder="Message or command, e.g. .help"
													value={message()}
													onInput={(e) =>
														setMessage(e.currentTarget.value)
													}
												/>
												<button class="btn btn-sm">Say</button>
											</form>
										</>
									)}
								</Show>
								<label class="flex items-center gap-2">
									<input
										type="checkbox"
										class="toggle toggle-sm"
										checked={live(() => server().isAutopilot)}
										onChange={(e) => {
											server().isAutopilot = e.currentTarget.checked;
										}}
									/>
									Players use commands on their own (.ready, .ban, …)
								</label>
							</>
						)}
					</Show>
					<div class="border-base-content/10 flex flex-wrap items-center gap-2 border-t-1 pt-2">
						<button class="btn btn-xs" disabled={!canSkip()} onClick={skipRound}>
							Skip round
						</button>
						<button class="btn btn-xs" disabled={!canSkip()} onClick={skipMap}>
							Skip to end of map
						</button>
						<Show when={isSkipping()}>
							<span class="loading loading-spinner loading-xs" />
						</Show>
						<button
							class="btn btn-xs btn-ghost ml-auto"
							onClick={() => {
								void resetDemo();
							}}
						>
							Reset demo
						</button>
					</div>
					<p class="text-base-content/60 text-xs">
						Login token of the demo: <code>{DEMO_TOKEN}</code>
					</p>
				</section>
			</Show>
		</>
	);
};
