import autoAnimate from '@formkit/auto-animate';
import {
	Component,
	For,
	Match,
	Show,
	Switch,
	createEffect,
	createSignal,
	onMount,
	untrack,
} from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import {
	IConfig,
	IElectionStep,
	IMatch,
	IMatchCreateDto,
	IMatchUpdateDto,
	IPreset,
	IPresetCreateDto,
	TMatchEndAction,
	TMatchMode,
	TTeamAB,
	getOtherTeamAB,
	getErrorMessage,
} from '../../../common';
import {
	SvgAdd,
	SvgDelete,
	SvgKeyboardArrowDown,
	SvgKeyboardArrowUp,
	SvgSave,
	SvgVisiblity,
	SvgVisiblityOff,
} from '../assets/Icons';
import { copyObject } from '../utils/copyObject';
import { createFetcher } from '../utils/fetcher';
import { t } from '../utils/locale';
import { AddElectionStep, getElectionStepString } from './ElectionStep';
import { ErrorComponent } from './ErrorComponent';
import { SelectInput, TextArea, TextInput, CheckboxInput } from './Inputs';
import { Modal } from './Modal';
import { isAnonymousAllowed, isLoggedIn } from '../utils/auth';
import { setGlobalErrorMessage } from '../App';

/**
 * Converts the value of a text area to one entry per line, but an empty text area to no entry at all
 * (instead of `[""]`). Other empty lines are kept: the value is joined again to show it, so the line
 * which is just added by pressing enter would disappear otherwise.
 */
const splitLines = (value: string) => (value === '' ? [] : value.split('\n'));

const Presets: Component<{
	onSelect: (preset: IMatchCreateDto) => void;
	matchCreateDto: IMatchCreateDto;
}> = (props) => {
	const fetcher = createFetcher();
	const [presets, setPresets] = createSignal<IPreset[]>([]);
	const [presetName, setPresetName] = createSignal('');
	const [presetIsPublic, setPresetIsPublic] = createSignal(true);
	const [selectedPresetId, setSelectedPresetId] = createSignal('');

	onMount(() => refreshPresets());

	const refreshPresets = () => {
		fetcher<IPreset[]>('GET', `/api/presets`)
			.then((presets) => {
				if (presets) {
					setPresets(presets);
				}
			})
			.catch((err: unknown) => setGlobalErrorMessage(getErrorMessage(err)));
	};
	const addPreset = () => {
		if (!presetName() || !isLoggedIn()) {
			return;
		}
		const presetCreateDto: IPresetCreateDto = {
			name: presetName(),
			// not public if the user cannot see (and change) it
			isPublic: isAnonymousAllowed && presetIsPublic(),
			data: minifyDto(copyObject(props.matchCreateDto)),
		};
		fetcher<IPreset>('POST', `/api/presets`, presetCreateDto)
			.then((preset) => {
				if (preset) {
					setPresets((presets) => [...presets, preset]);
					setSelectedPresetId(preset.id);
					setPresetName(preset.name);
					setPresetIsPublic(preset.isPublic ?? false);
				}
			})
			.catch((err: unknown) => setGlobalErrorMessage(getErrorMessage(err)));
	};
	const updatePreset = () => {
		if (!selectedPresetId() || !presetName() || !isLoggedIn()) {
			return;
		}
		const updatePresetDto: IPreset = {
			id: selectedPresetId(),
			name: presetName(),
			isPublic: presetIsPublic(),
			data: minifyDto(copyObject(props.matchCreateDto)),
		};
		fetcher('PUT', `/api/presets`, updatePresetDto)
			.then(() => {
				setPresets((presets) =>
					presets.map((preset) =>
						preset.id === updatePresetDto.id ? updatePresetDto : preset
					)
				);
			})
			.catch((err: unknown) => setGlobalErrorMessage(getErrorMessage(err)));
	};
	const deletePreset = () => {
		const presetIdToDelete = selectedPresetId();
		if (!presetIdToDelete || !isLoggedIn()) {
			return;
		}
		fetcher('DELETE', `/api/presets/${presetIdToDelete}`)
			.then(() => {
				setPresets((presets) => presets.filter((preset) => preset.id !== presetIdToDelete));
				setSelectedPresetId('');
				setPresetIsPublic(true);
				setPresetName('');
			})
			.catch((err: unknown) => setGlobalErrorMessage(getErrorMessage(err)));
	};

	const setMatchDataFromPreset = (presetId: string) => {
		const preset = getPresetById(presetId);
		if (preset) {
			props.onSelect(copyObject(preset.data));
		}
	};

	const getPresetById = (presetId: string) => {
		return presets().find((preset) => preset.id === presetId);
	};

	return (
		<>
			<div class="flex items-end space-x-2">
				<div class="flex-grow">
					<SelectInput
						label={t('Select Preset')}
						onInput={(e) => {
							setSelectedPresetId(e.currentTarget.value);
							const preset = getPresetById(e.currentTarget.value);
							setPresetName(preset?.name ?? '');
							setPresetIsPublic(preset?.isPublic ?? false);
							setMatchDataFromPreset(e.currentTarget.value);
						}}
						disabled={presets().length === 0}
					>
						<option value="" />
						<For each={presets()}>
							{(preset) => (
								<option
									value={preset.id}
									selected={selectedPresetId() === preset.id}
								>
									{preset.name}
								</option>
							)}
						</For>
					</SelectInput>
				</div>
				<Show when={isLoggedIn()}>
					<button
						class="btn"
						onClick={() => deletePreset()}
						disabled={selectedPresetId() === ''}
					>
						<SvgDelete />
						{t('Delete preset')}
					</button>
				</Show>
			</div>
			<Show when={isLoggedIn()}>
				<div class="flex items-end space-x-2">
					<div class="flex-grow">
						<TextInput
							label={t('Preset Name')}
							value={presetName()}
							onInput={(e) => setPresetName(e.currentTarget.value)}
						/>
					</div>
					<Show when={isAnonymousAllowed}>
						<SelectInput
							label={t('Can be used by')}
							onInput={(e) => setPresetIsPublic(e.currentTarget.value === 'true')}
						>
							<option value="true" selected={presetIsPublic()}>
								{t('Everybody')}
							</option>
							<option value="false" selected={!presetIsPublic()}>
								{t('Only logged in users')}
							</option>
						</SelectInput>
					</Show>
					<button
						class="btn"
						onClick={() => addPreset()}
						disabled={presetName().trim() === ''}
					>
						<SvgAdd />
						{t('Add new preset')}
					</button>
					<button
						class="btn"
						onClick={() => updatePreset()}
						disabled={presetName().trim() === '' || selectedPresetId() === ''}
					>
						<SvgSave />
						{t('Update preset')}
					</button>
				</div>
			</Show>
		</>
	);
};

export const getSimpleElectionSteps = (mode: 'BO1' | 'BO3', mapPool: string[]): IElectionStep[] => {
	const electionSteps: IElectionStep[] = [];
	const mapPoolCount = mapPool.length;
	let currentTeam: TTeamAB = 'TEAM_A';
	const mapCount = mode === 'BO1' ? 1 : 3;
	const banCount = mapPoolCount - mapCount;

	if (banCount < 0) {
		throw new Error(t('The map pool has too few maps.'));
	}
	for (let i = 0; i < banCount; i++) {
		electionSteps.push({
			map: {
				mode: 'BAN',
				who: currentTeam,
			},
		});
		currentTeam = getOtherTeamAB(currentTeam);
	}
	for (let i = 0; i < mapCount; i++) {
		electionSteps.push({
			map: {
				mode: 'RANDOM_PICK',
			},
			side: {
				mode: 'KNIFE',
			},
		});
	}

	return electionSteps;
};

/** Removes surrounding whitespace and empty entries, e.g. from empty lines of a text area. */
const minifyLines = (lines: string[]) => {
	return lines.map((line) => line.trim()).filter((line) => line.length > 0);
};

/**
 * Minifies the lists which are edited in text areas (map pool, rcon commands and player steam ids),
 * see `splitLines`. Must be done before the dto is sent, e.g. empty map names are not allowed.
 * Changes the given dto, so it must be a copy (not the store of the form).
 */
const minifyDto = <T extends Partial<IMatchCreateDto>>(dto: T): T => {
	if (dto.mapPool) {
		dto.mapPool = minifyLines(dto.mapPool);
	}
	const rconCommands = dto.rconCommands;
	if (rconCommands) {
		(['init', 'knife', 'match', 'end'] as const).forEach((key) => {
			const commands = rconCommands[key];
			if (commands) {
				rconCommands[key] = minifyLines(commands);
			}
		});
	}
	[dto.teamA, dto.teamB].forEach((team) => {
		if (team?.playerSteamIds64) {
			team.playerSteamIds64 = minifyLines(team.playerSteamIds64);
		}
	});
	return dto;
};

export const CreateUpdateMatch: Component<
	(
		| {
				mode: 'CREATE';
				match: IMatchCreateDto & { isStopped?: boolean };
		  }
		| {
				mode: 'UPDATE';
				match: IMatch;
		  }
	) & {
		callback: (data: IMatchUpdateDto) => Promise<void>;
		getFinalDto?: (data: IMatchUpdateDto & IMatchCreateDto) => string;
	}
> = (props) => {
	const fetcher = createFetcher();
	let addElectionStepIndex = 0;
	let electionStepModalRef: HTMLDialogElement | undefined;
	let electionStepsRef: HTMLDivElement | undefined;
	const [errorMessage, setErrorMessage] = createSignal('');
	const [electionErrorMessage, setElectionErrorMessage] = createSignal('');
	// The form works on a copy of the initial match, later changes of props.match are ignored on purpose.
	const [dto, setDto] = createStore<IMatchUpdateDto & IMatchCreateDto>(
		untrack(() => copyObject(props.match))
	);
	const [showAdvanced, setShowAdvanced] = createSignal(false);
	const [json, setJson] = createSignal('');
	const [webhookHeadersErrorMessage, setWebhookHeadersErrorMessage] = createSignal('');

	createEffect(() => {
		try {
			const tempDto = minifyDto(copyObject(dto));
			setJson(props.getFinalDto?.(tempDto) ?? JSON.stringify(tempDto, undefined, 4));
		} catch (err) {
			setJson('ERROR!\n' + getErrorMessage(err));
		}
	});

	const setTmtLogAddress = () => {
		fetcher<IConfig>('GET', `/api/config`)
			.then((resp) => {
				const tmtLogAddress =
					resp?.tmtLogAddress ?? window.location.protocol + '//' + window.location.host;
				setDto('tmtLogAddress', tmtLogAddress);
			})
			.catch((err: unknown) => console.error(`Cannot get config: ${String(err)}`));
	};

	onMount(() => {
		if (electionStepsRef) {
			autoAnimate(electionStepsRef);
		}
		if (props.mode === 'CREATE') {
			setTmtLogAddress();
		}
	});

	const getChangedClasses = <T,>(pre: T, post: T, className: string) => {
		return props.mode === 'UPDATE' && pre !== post ? className : '';
	};

	return (
		<>
			<Show when={props.match.isStopped !== true}>
				<Show when={props.mode === 'CREATE'}>
					<Presets
						matchCreateDto={dto}
						onSelect={(preset) => {
							setDto(copyObject(preset));
							if (!dto.tmtLogAddress) {
								setTmtLogAddress();
							}
						}}
					/>
				</Show>
				<fieldset class="fieldset">
					<legend class="fieldset-legend">{t('Teams')}</legend>
					<TextInput
						label={t('Team A Name')}
						value={dto.teamA.name}
						class={getChangedClasses(
							props.match.teamA.name,
							dto.teamA.name,
							'input-accent border-2'
						)}
						onInput={(e) => setDto('teamA', 'name', e.currentTarget.value)}
					/>
					<TextInput
						label={t('Team B Name')}
						value={dto.teamB.name}
						class={getChangedClasses(
							props.match.teamB.name,
							dto.teamB.name,
							'input-accent border-2'
						)}
						onInput={(e) => setDto('teamB', 'name', e.currentTarget.value)}
					/>
				</fieldset>
			</Show>

			<fieldset class="fieldset">
				<legend class="fieldset-legend">{t('Game Server')}</legend>
				<Show when={props.mode === 'CREATE'}>
					<CheckboxInput
						label={t('Use Own Game Server')}
						checked={dto.gameServer !== null}
						onInput={(e) =>
							e.currentTarget.checked
								? setDto('gameServer', {
										ip: '',
										port: 27015,
										rconPassword: '',
									})
								: setDto('gameServer', null)
						}
					/>
				</Show>
				<TextInput
					label={t('Game Server IP')}
					value={dto.gameServer?.ip ?? ''}
					disabled={dto.gameServer === null}
					class={getChangedClasses(
						props.match.gameServer?.ip,
						dto.gameServer?.ip,
						'input-accent border-2'
					)}
					onInput={(e) => setDto('gameServer', 'ip', e.currentTarget.value)}
				/>
				<TextInput
					label={t('Game Server Port')}
					type="number"
					value={dto.gameServer?.port ?? 27015}
					disabled={dto.gameServer === null}
					class={getChangedClasses(
						props.match.gameServer?.port,
						dto.gameServer?.port,
						'input-accent border-2'
					)}
					onInput={(e) => setDto('gameServer', 'port', parseInt(e.currentTarget.value))}
				/>
				<TextInput
					label={t('Game Server RCON Password')}
					value={dto.gameServer?.rconPassword ?? ''}
					disabled={dto.gameServer === null}
					class={getChangedClasses(
						props.match.gameServer?.rconPassword,
						dto.gameServer?.rconPassword,
						'input-accent border-2'
					)}
					onInput={(e) => setDto('gameServer', 'rconPassword', e.currentTarget.value)}
				/>
			</fieldset>

			<Show when={props.match.isStopped !== true}>
				<fieldset class="fieldset">
					<legend class="fieldset-legend">{t('Maps')}</legend>
					<TextArea
						value={dto.mapPool.join('\n')}
						label={t('Map Pool')}
						class={
							'border-2 ' +
							getChangedClasses(
								props.match.mapPool.join('\n'),
								dto.mapPool.join('\n'),
								'input-accent'
							)
						}
						onInput={(e) => setDto('mapPool', splitLines(e.currentTarget.value))}
						rows="8"
					/>
					<span class="label">{t('Election Steps')}</span>
					<div class="flex items-baseline">
						<div class="pr-2">{t('Quick Load:')}</div>
						<div class="join">
							<button
								class="btn btn-sm join-item"
								onClick={() => {
									setDto('mapPool', minifyLines(dto.mapPool));
									try {
										setDto(
											'electionSteps',
											getSimpleElectionSteps('BO1', dto.mapPool)
										);
										setElectionErrorMessage('');
									} catch (err) {
										setElectionErrorMessage(getErrorMessage(err));
									}
								}}
							>
								{t('Best of 1')}
							</button>
							<button
								class="btn btn-sm join-item"
								onClick={() => {
									setDto('mapPool', minifyLines(dto.mapPool));
									try {
										setDto(
											'electionSteps',
											getSimpleElectionSteps('BO3', dto.mapPool)
										);
										setElectionErrorMessage('');
									} catch (err) {
										setElectionErrorMessage(getErrorMessage(err));
									}
								}}
							>
								{t('Best of 3')}
							</button>
							<button
								class="btn btn-sm join-item"
								onClick={() => {
									setDto('electionSteps', []);
									setElectionErrorMessage('');
								}}
							>
								{t('Empty')}
							</button>
						</div>
					</div>
					<ErrorComponent errorMessage={electionErrorMessage()} />
					<div
						class={
							'space-y-1 pt-4 ' +
							getChangedClasses(
								JSON.stringify(props.match.electionSteps),
								JSON.stringify(dto.electionSteps),
								'border-2 border-accent'
							)
						}
						ref={electionStepsRef}
					>
						<For each={dto.electionSteps}>
							{(electionStep, index) => (
								<div class="flex items-center">
									<div class="join leading-none">
										<button
											class="btn btn-square btn-xs join-item"
											onClick={() => {
												const newSteps = dto.electionSteps.filter(
													(step, stepIndex) => stepIndex !== index()
												);
												setDto('electionSteps', newSteps);
											}}
										>
											<SvgDelete />
										</button>
										<button
											class="btn btn-square btn-xs join-item"
											disabled={index() === 0}
											onClick={() => {
												const newSteps = [...dto.electionSteps];
												newSteps.splice(index(), 1);
												newSteps.splice(index() - 1, 0, electionStep);
												setDto('electionSteps', newSteps);
											}}
										>
											<SvgKeyboardArrowUp />
										</button>
										<button
											class="btn btn-square btn-xs join-item"
											disabled={index() === dto.electionSteps.length - 1}
											onClick={() => {
												const newSteps = [...dto.electionSteps];
												newSteps.splice(index(), 1);
												newSteps.splice(index() + 1, 0, electionStep);
												setDto('electionSteps', newSteps);
											}}
										>
											<SvgKeyboardArrowDown />
										</button>
										<div class="tooltip" data-tip={t('Add new step')}>
											<button
												class="btn btn-square btn-xs join-item"
												onClick={() => {
													addElectionStepIndex = index() + 1;
													electionStepModalRef?.showModal();
												}}
											>
												<SvgAdd />
											</button>
										</div>
									</div>
									<div class="pl-2 font-light">
										{getElectionStepString(electionStep)}
									</div>
								</div>
							)}
						</For>
					</div>
					<Show when={dto.electionSteps.length === 0}>
						<button
							class="btn btn-square btn-xs join-item"
							onClick={() => {
								addElectionStepIndex = 1;
								electionStepModalRef?.showModal();
							}}
						>
							<SvgAdd />
						</button>
					</Show>
					<Modal ref={electionStepModalRef} class="bg-base-300">
						<AddElectionStep
							index={addElectionStepIndex}
							add={(step) => {
								const newSteps = [...dto.electionSteps];
								newSteps.splice(addElectionStepIndex, 0, step);
								setDto('electionSteps', newSteps);
								electionStepModalRef?.close();
							}}
						/>
					</Modal>
				</fieldset>

				<fieldset class="fieldset">
					<legend class="fieldset-legend">{t('RCON Commands')}</legend>
					<div>
						Available placeholders:
						<ul>
							<li>%TMT_TEAM_A_NAME%</li>
							<li>%TMT_TEAM_B_NAME%</li>
							<li>%TMT_MAP_NAME%</li>
							<li>%TMT_MAP_NUMBER%</li>
						</ul>
					</div>
					<TextArea
						label={t('Init')}
						labelTopRight={t('Executed only once: when the match is created')}
						rows="4"
						value={dto.rconCommands?.init?.join('\n') ?? ''}
						class={
							'font-mono border-2 ' +
							getChangedClasses(
								props.match.rconCommands?.init?.join('\n'),
								dto.rconCommands?.init?.join('\n'),
								'input-accent'
							)
						}
						onInput={(e) =>
							setDto('rconCommands', 'init', splitLines(e.currentTarget.value))
						}
					/>
					<TextArea
						label={t('Knife')}
						labelTopRight={t('Executed at the start of a knife round')}
						rows="4"
						value={dto.rconCommands?.knife?.join('\n') ?? ''}
						class={
							'font-mono border-2 ' +
							getChangedClasses(
								props.match.rconCommands?.knife?.join('\n'),
								dto.rconCommands?.knife?.join('\n'),
								'input-accent'
							)
						}
						onInput={(e) =>
							setDto('rconCommands', 'knife', splitLines(e.currentTarget.value))
						}
					/>
					<TextArea
						label={t('Match')}
						labelTopRight={t('Executed at the start of each match map')}
						rows="4"
						value={dto.rconCommands?.match?.join('\n') ?? ''}
						class={
							'font-mono border-2 ' +
							getChangedClasses(
								props.match.rconCommands?.match?.join('\n'),
								dto.rconCommands?.match?.join('\n'),
								'input-accent'
							)
						}
						onInput={(e) =>
							setDto('rconCommands', 'match', splitLines(e.currentTarget.value))
						}
					/>
					<TextArea
						label={t('End')}
						labelTopRight={t('Executed only once: after the end of the last map')}
						rows="4"
						value={dto.rconCommands?.end?.join('\n') ?? ''}
						class={
							'font-mono border-2 ' +
							getChangedClasses(
								props.match.rconCommands?.end?.join('\n'),
								dto.rconCommands?.end?.join('\n'),
								'input-accent'
							)
						}
						onInput={(e) =>
							setDto('rconCommands', 'end', splitLines(e.currentTarget.value))
						}
					/>
				</fieldset>
			</Show>

			<fieldset class="fieldset">
				<legend class="fieldset-legend">
					{t('Advanced Settings')}
					<Switch>
						<Match when={showAdvanced()}>
							<button
								class="ml-1 btn btn-sm btn-ghost"
								onClick={() => setShowAdvanced(false)}
							>
								<SvgVisiblityOff />
								{t('Hide')}
							</button>
						</Match>
						<Match when={!showAdvanced()}>
							<button
								class="ml-1 btn btn-sm btn-ghost"
								onClick={() => setShowAdvanced(true)}
							>
								<SvgVisiblity />
								{t('Show')}
							</button>
						</Match>
					</Switch>
				</legend>
			</fieldset>
			<div
				class={
					'collapse collapse-arrow ' +
					(showAdvanced() ? 'collapse-open' : 'collapse-close')
				}
			>
				<div
					class={
						'collapse-content px-0 ' +
						(showAdvanced() ? 'collapse-open' : 'collapse-close')
					}
				>
					<fieldset class="fieldset">
						<Show when={props.match.isStopped !== true}>
							<SelectInput
								label={t('Mode')}
								class={getChangedClasses(
									props.match.mode,
									dto.mode,
									'input-accent border-2'
								)}
								onInput={(e) => setDto('mode', e.currentTarget.value as TMatchMode)}
							>
								<option value="SINGLE" selected={dto.mode === 'SINGLE'}>
									{t('Single match (stops when match is finished)')}
								</option>
								<option value="LOOP" selected={dto.mode === 'LOOP'}>
									{t('Loop mode (starts again after match is finished)')}
								</option>
							</SelectInput>
							<SelectInput
								label={t('Match End Action')}
								class={getChangedClasses(
									props.match.matchEndAction,
									dto.matchEndAction,
									'input-accent border-2'
								)}
								onInput={(e) =>
									setDto(
										'matchEndAction',
										e.currentTarget.value as TMatchEndAction
									)
								}
							>
								<option value="NONE" selected={dto.matchEndAction === 'NONE'}>
									{t('None')}
								</option>
								<option
									value="KICK_ALL"
									selected={dto.matchEndAction === 'KICK_ALL'}
								>
									{t('Kick all players after match end')}
								</option>
								<option
									value="QUIT_SERVER"
									selected={dto.matchEndAction === 'QUIT_SERVER'}
								>
									{t('Quit server via RCON after match end')}
								</option>
							</SelectInput>
							<TextInput
								label={t('TMT Log Address')}
								labelTopRight={t(
									'HTTP log receiver from the perspective of the game server'
								)}
								value={dto.tmtLogAddress ?? ''}
								class={getChangedClasses(
									props.match.tmtLogAddress,
									dto.tmtLogAddress,
									'input-accent border-2'
								)}
								onInput={(e) => setDto('tmtLogAddress', e.currentTarget.value)}
							/>
							<TextInput
								label={t('Webhook URL')}
								labelTopRight={t("HTTP address to receive TMT's webhooks")}
								value={dto.webhookUrl ?? ''}
								class={getChangedClasses(
									props.match.webhookUrl,
									dto.webhookUrl,
									'input-accent border-2'
								)}
								onInput={(e) => setDto('webhookUrl', e.currentTarget.value || null)}
							/>
							<TextArea
								label={t('Webhook Headers')}
								labelTopRight={t(
									'Additional headers that will be added to each webhook request'
								)}
								rows="4"
								value={Object.entries(dto.webhookHeaders ?? {})
									.map((entry) => entry.join(': '))
									.join('\n')}
								class={
									'font-mono border-2 ' +
									getChangedClasses(
										JSON.stringify(props.match.webhookHeaders ?? {}),
										JSON.stringify(dto.webhookHeaders ?? {}),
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
												'Headers must be in the format of "key: value"'
											);
											return;
										}
										const key = line.substring(0, colonIndex).trim();
										const value = line.substring(colonIndex + 1).trimStart();
										if (Object.hasOwn(newWebhookHeaders, key)) {
											setWebhookHeadersErrorMessage(
												'Multiple headers with the same key are not possible.'
											);
											return;
										}
										newWebhookHeaders[key] = value;
									}
									setWebhookHeadersErrorMessage('');
									// reconcile also removes headers which do not exist any more
									setDto('webhookHeaders', reconcile(newWebhookHeaders));
								}}
							/>
							<ErrorComponent errorMessage={webhookHeadersErrorMessage()} />
							<TextInput
								label={t('Match Passthrough')}
								labelTopRight={t(
									'Custom value to identify the match in 3rd party tools'
								)}
								min={0}
								value={dto.passthrough ?? ''}
								class={getChangedClasses(
									props.match.passthrough,
									dto.passthrough,
									'input-accent border-2'
								)}
								onInput={(e) =>
									setDto('passthrough', e.currentTarget.value || null)
								}
							/>
							<TextInput
								label={t('Team A Advantage')}
								type="number"
								min={0}
								value={dto.teamA.advantage ?? 0}
								class={getChangedClasses(
									props.match.teamA.advantage,
									dto.teamA.advantage,
									'input-accent border-2'
								)}
								onInput={(e) =>
									setDto('teamA', 'advantage', parseInt(e.currentTarget.value))
								}
							/>
							<TextInput
								label={t('Team A Passthrough')}
								labelTopRight={t(
									'Custom value to identify this team in 3rd party tools'
								)}
								min={0}
								value={dto.teamA.passthrough ?? ''}
								class={getChangedClasses(
									props.match.teamA.passthrough,
									dto.teamA.passthrough,
									'input-accent border-2'
								)}
								onInput={(e) =>
									setDto('teamA', 'passthrough', e.currentTarget.value || null)
								}
							/>
							<TextArea
								label={t('Team A Player Steam IDs 64')}
								labelTopRight={t('Force players by their steam id 64 into team A')}
								value={dto.teamA.playerSteamIds64?.join('\n')}
								class={
									'border-2 ' +
									getChangedClasses(
										props.match.teamA.playerSteamIds64?.join('\n'),
										dto.teamA.playerSteamIds64?.join('\n'),
										'input-accent'
									)
								}
								onInput={(e) =>
									setDto(
										'teamA',
										'playerSteamIds64',
										splitLines(e.currentTarget.value)
									)
								}
								rows="5"
							/>
							<TextInput
								label={t('Team B Advantage')}
								type="number"
								min={0}
								value={dto.teamB.advantage ?? 0}
								class={getChangedClasses(
									props.match.teamB.advantage,
									dto.teamB.advantage,
									'input-accent border-2'
								)}
								onInput={(e) =>
									setDto('teamB', 'advantage', parseInt(e.currentTarget.value))
								}
							/>
							<TextInput
								label={t('Team B Passthrough')}
								labelTopRight={t(
									'Custom value to identify this team in 3rd party tools'
								)}
								min={0}
								value={dto.teamB.passthrough ?? ''}
								class={getChangedClasses(
									props.match.teamB.passthrough,
									dto.teamB.passthrough,
									'input-accent border-2'
								)}
								onInput={(e) =>
									setDto('teamB', 'passthrough', e.currentTarget.value || null)
								}
							/>
							<TextArea
								label={t('Team B Player Steam IDs 64')}
								labelTopRight={t('Force players by their steam id 64 into team B')}
								value={dto.teamB.playerSteamIds64?.join('\n')}
								class={
									'border-2 ' +
									getChangedClasses(
										props.match.teamB.playerSteamIds64?.join('\n'),
										dto.teamB.playerSteamIds64?.join('\n'),
										'input-accent'
									)
								}
								onInput={(e) =>
									setDto(
										'teamB',
										'playerSteamIds64',
										splitLines(e.currentTarget.value)
									)
								}
								rows="5"
							/>
							<CheckboxInput
								label={t('Can Clinch')}
								labelTopRight={t(
									'Ends match series after a map if a winner is determined'
								)}
								checked={dto.canClinch ?? undefined}
								class={getChangedClasses(
									props.match.canClinch,
									dto.canClinch,
									'input-accent border-2'
								)}
								onInput={(e) => setDto('canClinch', e.currentTarget.checked)}
							/>
							<Show when={props.mode === 'UPDATE'}>
								<SelectInput
									label={t('Match State')}
									labelTopRight={t(
										'Overrides the match state (does not execute anything)'
									)}
									class={getChangedClasses(
										props.mode === 'UPDATE' && props.match.state,
										dto.state,
										'input-accent border-2'
									)}
									onInput={(e) =>
										setDto('mode', e.currentTarget.value as TMatchMode)
									}
								>
									<option value="ELECTION" selected={dto.state === 'ELECTION'}>
										{t('Election')}
									</option>
									<option value="MATCH_MAP" selected={dto.state === 'MATCH_MAP'}>
										{t('Match Map')}
									</option>
									<option value="FINISHED" selected={dto.state === 'FINISHED'}>
										{t('Finished')}
									</option>
								</SelectInput>
							</Show>
						</Show>
						<TextArea
							label={t('JSON Payload')}
							labelTopRight={
								props.mode === 'CREATE'
									? t('This will be used to create the match')
									: t('This will be used to update the match')
							}
							rows="25"
							value={json()}
							onInput={(e) => setJson(e.currentTarget.value)}
							class="font-mono"
						/>
					</fieldset>
				</div>
			</div>

			<ErrorComponent errorMessage={errorMessage()} />
			<div class="pt-4 text-center">
				<button
					class="btn btn-primary"
					onClick={() => {
						let dtoFromJson: IMatchUpdateDto;
						try {
							dtoFromJson = JSON.parse(json()) as IMatchUpdateDto;
						} catch {
							setErrorMessage(t('JSON parse error: Invalid JSON'));
							return;
						}
						props
							// again, the JSON payload can be edited by hand
							.callback(minifyDto(dtoFromJson))
							.catch((err: unknown) => setErrorMessage(getErrorMessage(err)));
					}}
				>
					{props.mode === 'CREATE' ? t('Create Match') : t('Update Match')}
				</button>
			</div>
		</>
	);
};
