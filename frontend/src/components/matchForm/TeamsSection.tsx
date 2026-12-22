import { Component } from 'solid-js';
import { t } from '../../utils/locale';
import { Card } from '../Card';
import { TextInput } from '../Inputs';
import { SectionProps } from './utils';

export const TeamsSection: Component<SectionProps> = (props) => (
	<Card title={t('Teams')} class="grid gap-4">
		<div class="grid gap-4 sm:grid-cols-2">
			<TextInput
				label={t('Team A Name')}
				value={props.dto.teamA.name}
				class={props.changed(
					props.initial.teamA.name,
					props.dto.teamA.name,
					'input-accent border-2'
				)}
				onInput={(e) => props.setDto('teamA', 'name', e.currentTarget.value)}
			/>
			<TextInput
				label={t('Team B Name')}
				value={props.dto.teamB.name}
				class={props.changed(
					props.initial.teamB.name,
					props.dto.teamB.name,
					'input-accent border-2'
				)}
				onInput={(e) => props.setDto('teamB', 'name', e.currentTarget.value)}
			/>
		</div>
	</Card>
);
