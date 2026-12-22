import { Component, JSX, Show, createSignal } from 'solid-js';
import { t } from '../utils/locale';

export interface ConfirmOptions {
	/** The question, e.g. "Restart the whole match?" */
	title: string;
	/** What it is about, e.g. the map name or the game server. */
	subject?: string;
	/** What will happen and what cannot be undone: the reason why it must be confirmed. */
	description: JSX.Element;
	/** Label of the confirm button: the action itself (e.g. "Restart Match"), not just "OK". */
	confirmLabel: string;
	/** Red confirm button for actions which destroy something (default: true). */
	danger?: boolean;
}

interface Request extends ConfirmOptions {
	resolve: (confirmed: boolean) => void;
}

const [request, setRequest] = createSignal<Request>();
let dialog: HTMLDialogElement | undefined;

/** Asks the user to confirm an action. Resolves `false` if it was cancelled (also with Escape). */
export const confirmAction = (options: ConfirmOptions): Promise<boolean> => {
	// a request which is still open counts as cancelled
	request()?.resolve(false);
	return new Promise((resolve) => {
		setRequest({ ...options, resolve });
		dialog?.showModal();
	});
};

const finish = (confirmed: boolean) => {
	const r = request();
	setRequest(undefined);
	dialog?.close();
	r?.resolve(confirmed);
};

/** Shown by `confirmAction`. Must be rendered once (in the App). */
export const ConfirmDialog: Component = () => (
	<dialog
		ref={dialog}
		class="modal"
		aria-labelledby="confirm-dialog-title"
		// Escape, or closed in any other way
		onClose={() => {
			if (request()) {
				finish(false);
			}
		}}
	>
		<Show when={request()}>
			{(r) => (
				<div class="modal-box max-w-lg">
					<h3 id="confirm-dialog-title" class="text-lg font-semibold">
						{r().title}
					</h3>
					<Show when={r().subject}>
						<p class="badge badge-ghost mt-2 font-mono">{r().subject}</p>
					</Show>
					<div class="text-base-content/80 mt-3 space-y-2 text-sm">{r().description}</div>
					<div class="modal-action">
						{/* the safe choice has the focus: Enter does not confirm by accident */}
						<button class="btn" autofocus onClick={() => finish(false)}>
							{t('Cancel')}
						</button>
						<button
							class="btn"
							classList={{
								'btn-error': r().danger !== false,
								'btn-primary': r().danger === false,
							}}
							onClick={() => finish(true)}
						>
							{r().confirmLabel}
						</button>
					</div>
				</div>
			)}
		</Show>
		<form method="dialog" class="modal-backdrop">
			<button>{t('close')}</button>
		</form>
	</dialog>
);
