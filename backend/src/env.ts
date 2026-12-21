/**
 * Returns the value of an environment variable or undefined if it is not set or empty.
 * (The Dockerfile sets some variables to an empty string if the build argument is missing.)
 */
export const getEnv = (name: string): string | undefined => {
	const value = process.env[name];
	return value === '' ? undefined : value;
};

/**
 * Returns the value of a boolean environment variable or undefined if it is not set or empty.
 * Throws if it is neither `true` nor `false`.
 */
export const getBooleanEnv = (name: string): boolean | undefined => {
	const value = getEnv(name);
	if (value === undefined) {
		return undefined;
	}
	if (value !== 'true' && value !== 'false') {
		throw new Error(`invalid environment variable: ${name} (must be true or false)`);
	}
	return value === 'true';
};
