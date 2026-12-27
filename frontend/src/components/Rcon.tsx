import { Component, createSignal } from 'solid-js';
import { IMatch, getErrorMessage } from '../../../common';
import { SvgSend } from '../assets/Icons';
import { createFetcher } from '../utils/fetcher';
import { t } from '../utils/locale';
import { onEnter } from '../utils/onEnter';
import { Card } from './Card';
import { ErrorComponent } from './ErrorComponent';
import { TextInput } from './Inputs';
import { ScrollArea, ScrollAreaRef } from './ScrollArea';
import { getItem, setItem } from '../utils/storage';

interface OutputLine {
	type: 'COMMAND' | 'RESPONSE' | 'ERROR';
	text: string;
}

/** Spaces at the start of the first line are kept, because they can be part of a table. */
const formatRconResponse = (response: string | null): OutputLine[] => {
	if (response === null) {
		return [{ type: 'ERROR', text: 'error' }];
	}
	const text = response.replace(/^[\r\n]+/, '').trimEnd();
	return text === '' ? [] : text.split('\n').map((line) => ({ type: 'RESPONSE', text: line }));
};

const commandHistory = () => {
	/** Do not store more commands than this number: */
	const limit = 100;
	let idx = -1;

	const getAll = (): string[] => {
		try {
			return JSON.parse(getItem('rconHistory') ?? '[]') as string[];
		} catch {
			return [];
		}
	};

	const get = () => {
		const all = getAll();
		if (idx < -1) {
			idx = -1;
		} else if (idx >= all.length) {
			idx = all.length - 1;
		}
		return all[idx] ?? '';
	};

	const prev = () => {
		idx++;
		return get();
	};

	const next = () => {
		idx--;
		return get();
	};

	const add = (cmd: string) => {
		const deduplicated = getAll().filter((c) => c !== cmd);
		deduplicated.unshift(cmd);
		if (deduplicated.length > limit) {
			deduplicated.length = limit;
		}
		setItem('rconHistory', JSON.stringify(deduplicated));
		idx = -1;
	};

	return {
		add,
		prev,
		next,
	};
};

const RconCard: Component<{
	exec: (commands: string[]) => Promise<(string | null)[] | undefined>;
}> = (props) => {
	const hist = commandHistory();

	const execRcon = async () => {
		const cmd = command().trim();
		if (cmd.trim() === '') {
			return;
		}

		setErrorMessage('');
		try {
			const response = await props.exec([cmd]);
			if (response) {
				hist.add(cmd);
				setCommand('');
			}
			setOutput([
				...output(),
				{ type: 'COMMAND', text: cmd },
				...(response ?? [null]).flatMap(formatRconResponse),
			]);
			scrollArea?.scrollToBottom();
		} catch (err) {
			setErrorMessage(getErrorMessage(err));
		}
	};
	let scrollArea: ScrollAreaRef | undefined;
	const [output, setOutput] = createSignal<OutputLine[]>([]);
	const [command, setCommand] = createSignal('');
	const [errorMessage, setErrorMessage] = createSignal('');

	return (
		<Card
			title={t('RCON')}
			flush
			footer={
				<>
					<div class="flex gap-2">
						<TextInput
							containerClass="grow"
							class="font-mono"
							type="text"
							value={command()}
							onInput={(e) => setCommand(e.currentTarget.value)}
							onKeyDown={onEnter(
								() => {
									void execRcon();
								},
								(e) => {
									if (e.key === 'ArrowUp') {
										e.preventDefault();
										setCommand(hist.prev());
									} else if (e.key === 'ArrowDown') {
										e.preventDefault();
										setCommand(hist.next());
									}
								}
							)}
							placeholder={t('Execute RCON command...')}
							aria-label={t('Execute RCON command...')}
						/>
						<button
							class="btn"
							onClick={() => {
								void execRcon();
							}}
						>
							<SvgSend />
							{t('Send')}
						</button>
					</div>
					<ErrorComponent errorMessage={errorMessage()} />
				</>
			}
		>
			{/* like a terminal: tables only line up if spaces are kept and long lines don't wrap */}
			<ScrollArea
				items={output()}
				label={t('RCON')}
				emptyText={t(
					'The responses to your commands appear here. Use ↑ and ↓ to go through earlier commands.'
				)}
				class={
					output().length > 0
						? 'w-max min-w-full px-5 py-4 font-mono text-sm whitespace-pre'
						: 'px-5'
				}
				ref={(area) => (scrollArea = area)}
			>
				{(line, index) => (
					<div
						classList={{
							'font-bold': line.type === 'COMMAND',
							'pt-3': line.type === 'COMMAND' && index() > 0,
							'text-error': line.type === 'ERROR',
						}}
					>
						{line.type === 'COMMAND' ? `> ${line.text}` : line.text}
					</div>
				)}
			</ScrollArea>
		</Card>
	);
};

export const Rcon: Component<{
	match: IMatch;
}> = (props) => {
	const fetcher = createFetcher(() => props.match.tmtSecret);
	return (
		<RconCard
			exec={(commands) =>
				fetcher<(string | null)[]>(
					'POST',
					`/api/matches/${props.match.id}/server/rcon`,
					commands
				)
			}
		/>
	);
};

export const RconServer: Component<{
	ip: string;
	port: number | string;
}> = (props) => {
	const fetcher = createFetcher();
	return (
		<RconCard
			exec={(commands) =>
				fetcher<string[]>('POST', `/api/gameservers/${props.ip}/${props.port}`, commands)
			}
		/>
	);
};
