import { Component, Show } from 'solid-js';
import { t } from '../../utils/locale';
import { Card } from '../Card';
import { CheckboxInput, TextInput } from '../Inputs';
import { SectionProps } from './utils';

export const GameServerSection: Component<SectionProps> = (props) => (
	<Card title={t('Game Server')} class="grid gap-4">
		<Show when={props.mode === 'CREATE'}>
			<CheckboxInput
				label={t('Use Own Game Server')}
				checked={props.dto.gameServer !== null}
				onInput={(e) =>
					e.currentTarget.checked
						? props.setDto('gameServer', {
								ip: '',
								port: 27015,
								rconPassword: '',
							})
						: props.setDto('gameServer', null)
				}
			/>
		</Show>
		<div class="grid grid-cols-[1fr_8rem] gap-4">
			<TextInput
				label={t('Game Server IP')}
				value={props.dto.gameServer?.ip ?? ''}
				disabled={props.dto.gameServer === null}
				class={props.changed(
					props.initial.gameServer?.ip,
					props.dto.gameServer?.ip,
					'input-accent border-2'
				)}
				onInput={(e) => props.setDto('gameServer', 'ip', e.currentTarget.value)}
			/>
			<TextInput
				label={t('Game Server Port')}
				type="number"
				value={props.dto.gameServer?.port ?? 27015}
				disabled={props.dto.gameServer === null}
				class={props.changed(
					props.initial.gameServer?.port,
					props.dto.gameServer?.port,
					'input-accent border-2'
				)}
				onInput={(e) => props.setDto('gameServer', 'port', parseInt(e.currentTarget.value))}
			/>
		</div>
		<TextInput
			label={t('Game Server RCON Password')}
			value={props.dto.gameServer?.rconPassword ?? ''}
			disabled={props.dto.gameServer === null}
			class={props.changed(
				props.initial.gameServer?.rconPassword,
				props.dto.gameServer?.rconPassword,
				'input-accent border-2'
			)}
			onInput={(e) => props.setDto('gameServer', 'rconPassword', e.currentTarget.value)}
		/>
	</Card>
);
