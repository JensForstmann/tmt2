import { Component, For, Show, createSignal, onMount } from 'solid-js';
import { IMatchCreateDto, IPreset, IPresetCreateDto, getErrorMessage } from '../../../../common';
import { setGlobalErrorMessage } from '../../App';
import { SvgAdd, SvgDelete, SvgSave } from '../../assets/Icons';
import { isAnonymousAllowed, isLoggedIn } from '../../utils/auth';
import { copyObject } from '../../utils/copyObject';
import { createFetcher } from '../../utils/fetcher';
import { t } from '../../utils/locale';
import { Card } from '../Card';
import { SelectInput, TextInput } from '../Inputs';
import { minifyDto } from './utils';

export const Presets: Component<{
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
			isPublic: isAnonymousAllowed() && presetIsPublic(),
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
		<Card title={t('Presets')}>
			<div class="flex flex-wrap items-end gap-2">
				<div class="min-w-60 grow">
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
				<div class="mt-2 flex flex-wrap items-end gap-2">
					<div class="min-w-60 grow">
						<TextInput
							label={t('Preset Name')}
							value={presetName()}
							onInput={(e) => setPresetName(e.currentTarget.value)}
						/>
					</div>
					<Show when={isAnonymousAllowed()}>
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
		</Card>
	);
};
