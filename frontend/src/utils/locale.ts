import { createSignal } from 'solid-js';
import de from '../locales/de.json';
import fr from '../locales/fr.json';
import { getItem, setItem } from './storage';

/** The key is the English text, so there is no translation file for English. */
export const t = (key: string) => {
	const locale = currentLocale();
	if (locale === 'en') {
		return key;
	}
	const value = TEXTS[locale][key];
	if (!value) {
		console.debug(`No entry for "${key}" in locale "${locale}"`);
	}
	return value ?? key;
};

type Locale = 'en' | 'de' | 'fr';

const TEXTS: Record<Exclude<Locale, 'en'>, Record<string, string | undefined>> = { de, fr };

/** Not translated, so that everybody finds the own language. */
export const localeOptions: { value: Locale; label: string }[] = [
	{ value: 'en', label: 'English' },
	{ value: 'de', label: 'Deutsch' },
	{ value: 'fr', label: 'Français' },
];

const isLocale = (value: string | null): value is Locale =>
	localeOptions.some((option) => option.value === value);

const getBrowserLocale = (): Locale => {
	const language = navigator.language.substring(0, 2);
	return isLocale(language) ? language : 'en';
};

const getSavedLocale = () => {
	const saved = getItem('locale');
	return isLocale(saved) ? saved : 'system';
};

/** system: the language of the browser */
const [localeSetting, setLocaleSetting] = createSignal<Locale | 'system'>(getSavedLocale());
export { localeSetting };

export const setLocale = (locale: Locale | 'system') => {
	setLocaleSetting(locale);
	setItem('locale', locale);
};

export const currentLocale = (): Locale => {
	const setting = localeSetting();
	return setting === 'system' ? getBrowserLocale() : setting;
};
