import { createSignal } from 'solid-js';
import { getItem, setItem } from './storage';

export const updateDarkClasses = () => {
	if (currentMode() === 'dark') {
		document.documentElement.dataset.theme = 'tmt-dark';
	} else {
		document.documentElement.dataset.theme = 'tmt-light';
	}
};

type Theme = 'light' | 'dark' | 'system';

const [currentTheme, setCurrentTheme] = createSignal<Theme>(
	(getItem('theme') as Theme | null) ?? 'system'
);
export { currentTheme };

const systemDarkMode = window.matchMedia('(prefers-color-scheme: dark)');
// e.g. if the device switches to dark in the evening
systemDarkMode.addEventListener('change', updateDarkClasses);

export const setTheme = (theme: Theme) => {
	setCurrentTheme(theme);
	setItem('theme', theme);
	updateDarkClasses();
};

const currentMode = () => {
	const ct = currentTheme();
	if (ct === 'system') {
		return systemDarkMode.matches ? 'dark' : 'light';
	}
	return ct;
};
