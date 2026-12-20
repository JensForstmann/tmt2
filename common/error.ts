/**
 * Returns a human readable message of anything which can be thrown.
 */
export const getErrorMessage = (err: unknown): string =>
	err instanceof Error ? err.message || err.name : String(err);
