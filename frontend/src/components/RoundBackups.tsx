import { Component, createSignal, For, Show } from 'solid-js';
import { IMatch, getErrorMessage } from '../../../common';
import { setGlobalErrorMessage } from '../App';
import { createFetcher } from '../utils/fetcher';
import { t } from '../utils/locale';
import { mustConfirm } from '../utils/mustConfirm';
import { Loader } from './Loader';
import { SelectInput } from './Inputs';

export const RoundBackups: Component<{
	match: IMatch;
	roundBackupFiles?: string[];
	onClose?: () => void;
}> = (props) => {
	const fetcher = createFetcher(() => props.match.tmtSecret);
	const [selectedFile, setSelectedFile] = createSignal<string>();

	const loadBackup = async (file: string) => {
		const success = await fetcher<boolean>(
			'POST',
			`/api/matches/${props.match.id}/server/round_backups/${file}`
		);
		if (success) {
			props.onClose?.();
		}
	};

	return (
		<Show when={props.roundBackupFiles} fallback={<Loader />}>
			<SelectInput onInput={(e) => setSelectedFile(e.currentTarget.value)}>
				<option value="">{t('Select Round Backup File...')}</option>
				<For each={props.roundBackupFiles}>
					{(file) => (
						<option value={file}>
							{file.replace(`round_backup_${props.match.id}_`, '')}
						</option>
					)}
				</For>
			</SelectInput>
			<div class="text-center">
				<button
					class="btn btn-primary"
					onClick={() => {
						const file = selectedFile();
						if (file) {
							mustConfirm(() => {
								loadBackup(file).catch((err: unknown) =>
									setGlobalErrorMessage(getErrorMessage(err))
								);
							})();
						}
					}}
				>
					{t('Load Round Backup')}
				</button>
			</div>
		</Show>
	);
};
