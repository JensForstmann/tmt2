/** Replaces the parts of `fs` used by the first migration: there are no files of an old version. */
export default {
	mkdirSync: () => undefined,
	readdirSync: (): string[] => [],
	existsSync: () => false,
};
