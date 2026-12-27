import { Component, For } from 'solid-js';
import { t } from '../../utils/locale';
import { Card } from '../Card';
import { TextArea } from '../Inputs';
import { SectionProps, splitLines } from './utils';

const PLACEHOLDERS = [
	'%TMT_TEAM_A_NAME%',
	'%TMT_TEAM_B_NAME%',
	'%TMT_MAP_NAME%',
	'%TMT_MAP_NUMBER%',
];

const COMMAND_LISTS = [
	{ key: 'init', label: 'Init', hint: 'Executed only once: when the match is created' },
	{ key: 'knife', label: 'Knife', hint: 'Executed at the start of a knife round' },
	{ key: 'match', label: 'Match', hint: 'Executed at the start of each match map' },
	{ key: 'end', label: 'End', hint: 'Executed only once: after the end of the last map' },
] as const;

export const RconSection: Component<SectionProps> = (props) => (
	<Card title={t('RCON Commands')} class="grid gap-4">
		<p class="text-base-content/70 flex flex-wrap items-center gap-1 text-sm">
			{t('Available placeholders:')}
			<For each={PLACEHOLDERS}>
				{(placeholder) => <code class="badge badge-ghost font-mono">{placeholder}</code>}
			</For>
		</p>
		<div class="grid gap-4 lg:grid-cols-2">
			<For each={COMMAND_LISTS}>
				{(list) => (
					<TextArea
						label={t(list.label)}
						labelTopRight={t(list.hint)}
						rows="4"
						value={props.dto.rconCommands?.[list.key]?.join('\n') ?? ''}
						class={
							'font-mono border-2 ' +
							props.changed(
								props.initial.rconCommands?.[list.key]?.join('\n'),
								props.dto.rconCommands?.[list.key]?.join('\n'),
								'input-accent'
							)
						}
						onInput={(e) =>
							props.setDto(
								'rconCommands',
								list.key,
								splitLines(e.currentTarget.value)
							)
						}
					/>
				)}
			</For>
		</div>
	</Card>
);
