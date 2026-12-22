import { Component, createSignal, For, onMount, Show } from 'solid-js';
import { IMatch, getErrorMessage } from '../../../common';
import { SvgInfo } from '../assets/Icons';
import { createFetcher } from '../utils/fetcher';
import { t } from '../utils/locale';
import { ErrorComponent } from './ErrorComponent';
import { SelectInput } from './Inputs';
import { Loader } from './Loader';

/** How many of the latest round backups are listed. */
const COUNT = 15;

/**
 * Lists the round backups of the match and loads one of them. Rendered while its dialog is open: the
 * list is loaded every time it is opened. Errors are shown here, the error bar of the app would be
 * hidden behind the dialog.
 */
export const RoundBackups: Component<{
	match: IMatch;
	onClose?: () => void;
}> = (props) => {
	const fetcher = createFetcher(() => props.match.tmtSecret);
	const [files, setFiles] = createSignal<string[]>();
	const [selectedFile, setSelectedFile] = createSignal('');
	const [isLoading, setIsLoading] = createSignal(false);
	const [errorMessage, setErrorMessage] = createSignal('');

	const fileLabel = (file: string) => file.replace(`round_backup_${props.match.id}_`, '');

	onMount(() => {
		fetcher<{ latestFiles: string[]; total: number }>(
			'GET',
			`/api/matches/${props.match.id}/server/round_backups?count=${COUNT}`
		)
			.then((resp) => setFiles(resp?.latestFiles ?? []))
			.catch((err: unknown) => {
				setFiles([]);
				setErrorMessage(getErrorMessage(err));
			});
	});

	const loadBackup = () => {
		const file = selectedFile();
		if (!file || isLoading()) {
			return;
		}
		setIsLoading(true);
		setErrorMessage('');
		fetcher<boolean>('POST', `/api/matches/${props.match.id}/server/round_backups/${file}`)
			.then((success) => {
				if (success) {
					props.onClose?.();
				} else {
					setErrorMessage(t('The round backup could not be loaded.'));
				}
			})
			.catch((err: unknown) => {
				const message = getErrorMessage(err);
				// the backend answers a failed rcon command with the body "false"
				setErrorMessage(
					message === 'false' ? t('The round backup could not be loaded.') : message
				);
			})
			.finally(() => setIsLoading(false));
	};

	return (
		<Show when={files()} fallback={<Loader />}>
			{(files) => (
				<div class="space-y-4">
					<Show
						when={files().length > 0}
						fallback={
							<Show when={!errorMessage()}>
								<p class="text-base-content/70 py-4 text-center text-sm">
									{t('There are no round backups of this match yet.')}
								</p>
							</Show>
						}
					>
						<SelectInput
							label={t('Round Backup')}
							disabled={isLoading()}
							onInput={(e) => setSelectedFile(e.currentTarget.value)}
						>
							<option value="" selected={!selectedFile()}>
								{t('Select Round Backup File...')}
							</option>
							<For each={files()}>
								{(file) => (
									<option value={file} selected={selectedFile() === file}>
										{fileLabel(file)}
									</option>
								)}
							</For>
						</SelectInput>
						{/* why it must be confirmed: loading it is the confirmation */}
						<div
							role="alert"
							class="alert alert-warning alert-soft items-start text-sm"
						>
							<SvgInfo class="h-5 shrink-0" />
							<div class="space-y-1">
								<p>
									{t(
										'The game running on the server is interrupted and the current round is lost.'
									)}
								</p>
								<p>
									{t(
										'The game goes back to the start of the round in the backup.'
									)}
								</p>
								<p>
									{t(
										'The match is paused afterwards, until both teams are ready.'
									)}
								</p>
							</div>
						</div>
					</Show>
					<ErrorComponent errorMessage={errorMessage()} />
					<div class="modal-action mt-0">
						<button class="btn" onClick={() => props.onClose?.()}>
							{t('Cancel')}
						</button>
						<Show when={files().length > 0}>
							<button
								class="btn btn-error"
								disabled={!selectedFile() || isLoading()}
								onClick={loadBackup}
							>
								<Show when={isLoading()}>
									<span class="loading loading-spinner loading-sm" />
								</Show>
								{t('Load Round Backup')}
							</button>
						</Show>
					</div>
				</div>
			)}
		</Show>
	);
};
