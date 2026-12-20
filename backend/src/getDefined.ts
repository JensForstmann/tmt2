/**
 * Returns the given value or throws if it is missing.
 * Only for values which must exist, but TypeScript cannot know it (e.g. mandatory groups of a regular expression).
 */
export const getDefined = <T>(value: T | null | undefined): T => {
	if (value === null || value === undefined) {
		throw new Error(`Value is unexpectedly ${String(value)}`);
	}
	return value;
};
