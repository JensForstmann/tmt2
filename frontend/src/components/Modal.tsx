import { Component, ComponentProps, JSX, splitProps } from 'solid-js';
import { t } from '../utils/locale';

export const Modal: Component<
	ComponentProps<'dialog'> & {
		children: JSX.Element;
	}
> = (props) => {
	const [local, others] = splitProps(props, ['children', 'class']);
	return (
		<dialog class="modal" {...others}>
			<div class={(local.class ?? '') + ' modal-box'}>
				<button
					class="btn btn-sm btn-circle btn-ghost absolute right-2 top-2"
					title={t('Close')}
					aria-label={t('Close')}
					onClick={(e) => e.currentTarget.closest('dialog')?.close()}
				>
					✕
				</button>
				{local.children}
			</div>
			<form method="dialog" class="modal-backdrop">
				<button>{t('close')}</button>
			</form>
		</dialog>
	);
};
