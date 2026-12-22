import { ConfirmOptions, confirmAction } from '../components/ConfirmDialog';

/**
 * Wraps an action, so that it only runs after the user confirmed it in a dialog.
 * The options are read when the action is triggered, so they can contain current values (e.g. a map name).
 */
export const mustConfirm =
	(fn: () => void, options: ConfirmOptions | (() => ConfirmOptions)) => () => {
		void confirmAction(typeof options === 'function' ? options() : options).then(
			(confirmed) => {
				if (confirmed) {
					fn();
				}
			}
		);
	};
