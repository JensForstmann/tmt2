/** Replaces the parts of the Node.js module `path` used by the database migrations. */
export const extname = (path: string) => /\.[^./]*$/.exec(path)?.[0] ?? '';
export const basename = (path: string, suffix = '') => {
	const base = path.split('/').at(-1) ?? '';
	return base.endsWith(suffix) ? base.slice(0, base.length - suffix.length) : base;
};
export const join = (...parts: string[]) => parts.join('/');
export default { basename, extname, join };
