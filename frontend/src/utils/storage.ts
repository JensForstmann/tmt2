/**
 * The local storage of the browser. It is shared by all pages of the same domain, so everything of
 * TMT has a prefix. Always use these functions instead of `localStorage`.
 */
const PREFIX = 'TMT_';

export const getItem = (key: string) => localStorage.getItem(PREFIX + key);

export const setItem = (key: string, value: string) => {
	localStorage.setItem(PREFIX + key, value);
};

export const removeItem = (key: string) => {
	localStorage.removeItem(PREFIX + key);
};

/** Removes everything of TMT, but nothing of other pages. */
export const removeAllItems = () => {
	Object.keys(localStorage)
		.filter((key) => key.startsWith(PREFIX))
		.forEach((key) => {
			localStorage.removeItem(key);
		});
};
