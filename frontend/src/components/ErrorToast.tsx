import { Component, Show } from 'solid-js';
import { SvgClear, SvgError } from '../assets/Icons';
import { t } from '../utils/locale';

/** Error which does not belong to a certain input, stays until it is closed. */
export const ErrorToast: Component<{ errorMessage: string; onClose: () => void }> = (props) => (
	<Show when={props.errorMessage}>
		<div role="alert" class="alert alert-error flex w-80 max-w-full shadow-lg">
			<SvgError class="h-6 w-6 shrink-0" />
			<span class="min-w-0 grow text-sm wrap-anywhere">{props.errorMessage}</span>
			<button
				class="btn btn-ghost btn-sm btn-circle shrink-0"
				title={t('Close')}
				aria-label={t('Close')}
				onClick={() => props.onClose()}
			>
				<SvgClear />
			</button>
		</div>
	</Show>
);
