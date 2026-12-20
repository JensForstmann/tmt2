import { t } from './locale';

export const mustConfirm =
	(fn: () => void, msg = t('caution, please confirm')) =>
	() => {
		if (confirm(msg)) {
			fn();
		}
	};
