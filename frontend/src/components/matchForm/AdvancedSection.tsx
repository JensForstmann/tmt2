import { Component, Show, createSignal } from 'solid-js';
import { reconcile } from 'solid-js/store';
import { IMatchCreateDto, TMatchEndAction, TMatchMode, TMatchState } from '../../../../common';
import { t } from '../../utils/locale';
import { matchStateLabel } from '../../utils/stateLabels';
import { ErrorComponent } from '../ErrorComponent';
import { CheckboxInput, SelectInput, TextArea, TextInput } from '../Inputs';
import { SectionProps, splitLines, CHANGED_CHECKBOX } from './utils';

/** Collapsed by default: general settings, team details and the JSON payload which is sent. */
export const AdvancedSection: Component<
	SectionProps & {
		json: string;
		setJson: (json: string) => void;
	}
> = (props) => {
	const [webhookHeadersErrorMessage, setWebhookHeadersErrorMessage] = createSignal('');

	return (
		<details class="collapse-arrow bg-base-100 border-base-content/10 rounded-box collapse border shadow-sm">
			<summary class="collapse-title font-semibold">{t('Advanced Settings')}</summary>
			<div class="collapse-content grid gap-4">
				<Show when={props.initial.isStopped !== true}>
					<div class="grid gap-4 lg:grid-cols-2">
						<SelectInput
							label={t('Mode')}
							class={props.changed(
								props.initial.mode,
								props.dto.mode,
								'input-accent border-2'
							)}
							onInput={(e) =>
								props.setDto('mode', e.currentTarget.value as TMatchMode)
							}
						>
							<option value="SINGLE" selected={props.dto.mode === 'SINGLE'}>
								{t('Single match (stops when match is finished)')}
							</option>
							<option value="LOOP" selected={props.dto.mode === 'LOOP'}>
								{t('Loop mode (starts again after match is finished)')}
							</option>
						</SelectInput>
						<SelectInput
							label={t('Match End Action')}
							class={props.changed(
								props.initial.matchEndAction,
								props.dto.matchEndAction,
								'input-accent border-2'
							)}
							onInput={(e) =>
								props.setDto(
									'matchEndAction',
									e.currentTarget.value as TMatchEndAction
								)
							}
						>
							<option value="NONE" selected={props.dto.matchEndAction === 'NONE'}>
								{t('None')}
							</option>
							<option
								value="KICK_ALL"
								selected={props.dto.matchEndAction === 'KICK_ALL'}
							>
								{t('Kick all players after match end')}
							</option>
							<option
								value="QUIT_SERVER"
								selected={props.dto.matchEndAction === 'QUIT_SERVER'}
							>
								{t('Quit server via RCON after match end')}
							</option>
						</SelectInput>
						<TextInput
							label={t('TMT Log Address')}
							labelTopRight={t(
								'HTTP log receiver from the perspective of the game server'
							)}
							value={props.dto.tmtLogAddress ?? ''}
							class={props.changed(
								props.initial.tmtLogAddress,
								props.dto.tmtLogAddress,
								'input-accent border-2'
							)}
							onInput={(e) => props.setDto('tmtLogAddress', e.currentTarget.value)}
						/>
						<TextInput
							label={t('Webhook URL')}
							labelTopRight={t("HTTP address to receive TMT's webhooks")}
							value={props.dto.webhookUrl ?? ''}
							class={props.changed(
								props.initial.webhookUrl,
								props.dto.webhookUrl,
								'input-accent border-2'
							)}
							onInput={(e) =>
								props.setDto('webhookUrl', e.currentTarget.value || null)
							}
						/>
						<TextArea
							label={t('Webhook Headers')}
							labelTopRight={t(
								'Additional headers that will be added to each webhook request'
							)}
							rows="4"
							value={Object.entries(props.dto.webhookHeaders ?? {})
								.map((entry) => entry.join(': '))
								.join('\n')}
							class={
								'font-mono border-2 ' +
								props.changed(
									JSON.stringify(props.initial.webhookHeaders ?? {}),
									JSON.stringify(props.dto.webhookHeaders ?? {}),
									'input-accent'
								)
							}
							onInput={(e) => {
								const newWebhookHeaders: IMatchCreateDto['webhookHeaders'] = {};
								const lines = e.currentTarget.value
									.split('\n')
									.map((line) => line.trim());
								for (const line of lines) {
									if (line === '') {
										continue;
									}
									const colonIndex = line.indexOf(':');
									if (colonIndex === -1) {
										setWebhookHeadersErrorMessage(
											t('Headers must be in the format of "key: value"')
										);
										return;
									}
									const key = line.substring(0, colonIndex).trim();
									const value = line.substring(colonIndex + 1).trimStart();
									if (Object.hasOwn(newWebhookHeaders, key)) {
										setWebhookHeadersErrorMessage(
											t(
												'Multiple headers with the same key are not possible.'
											)
										);
										return;
									}
									newWebhookHeaders[key] = value;
								}
								setWebhookHeadersErrorMessage('');
								// reconcile also removes headers which do not exist any more
								props.setDto('webhookHeaders', reconcile(newWebhookHeaders));
							}}
						/>
						<ErrorComponent errorMessage={webhookHeadersErrorMessage()} />
						<TextInput
							label={t('Match Passthrough')}
							labelTopRight={t(
								'Custom value to identify the match in 3rd party tools'
							)}
							min={0}
							value={props.dto.passthrough ?? ''}
							class={props.changed(
								props.initial.passthrough,
								props.dto.passthrough,
								'input-accent border-2'
							)}
							onInput={(e) =>
								props.setDto('passthrough', e.currentTarget.value || null)
							}
						/>
						<CheckboxInput
							label={t('Can Clinch')}
							labelTopRight={t(
								'Ends match series after a map if a winner is determined'
							)}
							checked={props.dto.canClinch ?? undefined}
							class={props.changed(
								props.initial.canClinch,
								props.dto.canClinch,
								CHANGED_CHECKBOX
							)}
							onInput={(e) => props.setDto('canClinch', e.currentTarget.checked)}
						/>
						<Show when={props.mode === 'UPDATE'}>
							<SelectInput
								label={t('Match State')}
								labelTopRight={t(
									'Overrides the match state (does not execute anything)'
								)}
								class={props.changed(
									'state' in props.initial && props.initial.state,
									props.dto.state,
									'input-accent border-2'
								)}
								onInput={(e) =>
									props.setDto('state', e.currentTarget.value as TMatchState)
								}
							>
								<option value="ELECTION" selected={props.dto.state === 'ELECTION'}>
									{matchStateLabel('ELECTION')}
								</option>
								<option
									value="MATCH_MAP"
									selected={props.dto.state === 'MATCH_MAP'}
								>
									{matchStateLabel('MATCH_MAP')}
								</option>
								<option value="FINISHED" selected={props.dto.state === 'FINISHED'}>
									{matchStateLabel('FINISHED')}
								</option>
							</SelectInput>
						</Show>
					</div>
					<div class="grid gap-4 lg:grid-cols-2">
						<div class="grid content-start gap-4">
							<TextInput
								label={t('Team A Advantage')}
								type="number"
								min={0}
								value={props.dto.teamA.advantage ?? 0}
								class={props.changed(
									props.initial.teamA.advantage,
									props.dto.teamA.advantage,
									'input-accent border-2'
								)}
								onInput={(e) =>
									props.setDto(
										'teamA',
										'advantage',
										parseInt(e.currentTarget.value)
									)
								}
							/>
							<TextInput
								label={t('Team A Passthrough')}
								labelTopRight={t(
									'Custom value to identify this team in 3rd party tools'
								)}
								min={0}
								value={props.dto.teamA.passthrough ?? ''}
								class={props.changed(
									props.initial.teamA.passthrough,
									props.dto.teamA.passthrough,
									'input-accent border-2'
								)}
								onInput={(e) =>
									props.setDto(
										'teamA',
										'passthrough',
										e.currentTarget.value || null
									)
								}
							/>
							<TextArea
								label={t('Team A Player Steam IDs 64')}
								labelTopRight={t('Force players by their steam id 64 into team A')}
								value={props.dto.teamA.playerSteamIds64?.join('\n')}
								class={
									'border-2 ' +
									props.changed(
										props.initial.teamA.playerSteamIds64?.join('\n'),
										props.dto.teamA.playerSteamIds64?.join('\n'),
										'input-accent'
									)
								}
								onInput={(e) =>
									props.setDto(
										'teamA',
										'playerSteamIds64',
										splitLines(e.currentTarget.value)
									)
								}
								rows="5"
							/>
						</div>
						<div class="grid content-start gap-4">
							<TextInput
								label={t('Team B Advantage')}
								type="number"
								min={0}
								value={props.dto.teamB.advantage ?? 0}
								class={props.changed(
									props.initial.teamB.advantage,
									props.dto.teamB.advantage,
									'input-accent border-2'
								)}
								onInput={(e) =>
									props.setDto(
										'teamB',
										'advantage',
										parseInt(e.currentTarget.value)
									)
								}
							/>
							<TextInput
								label={t('Team B Passthrough')}
								labelTopRight={t(
									'Custom value to identify this team in 3rd party tools'
								)}
								min={0}
								value={props.dto.teamB.passthrough ?? ''}
								class={props.changed(
									props.initial.teamB.passthrough,
									props.dto.teamB.passthrough,
									'input-accent border-2'
								)}
								onInput={(e) =>
									props.setDto(
										'teamB',
										'passthrough',
										e.currentTarget.value || null
									)
								}
							/>
							<TextArea
								label={t('Team B Player Steam IDs 64')}
								labelTopRight={t('Force players by their steam id 64 into team B')}
								value={props.dto.teamB.playerSteamIds64?.join('\n')}
								class={
									'border-2 ' +
									props.changed(
										props.initial.teamB.playerSteamIds64?.join('\n'),
										props.dto.teamB.playerSteamIds64?.join('\n'),
										'input-accent'
									)
								}
								onInput={(e) =>
									props.setDto(
										'teamB',
										'playerSteamIds64',
										splitLines(e.currentTarget.value)
									)
								}
								rows="5"
							/>
						</div>
					</div>
				</Show>
				<TextArea
					label={t('JSON Payload')}
					labelTopRight={
						props.mode === 'CREATE'
							? t('This will be used to create the match')
							: t('This will be used to update the match')
					}
					rows="25"
					value={props.json}
					onInput={(e) => props.setJson(e.currentTarget.value)}
					class="font-mono"
				/>
			</div>
		</details>
	);
};
