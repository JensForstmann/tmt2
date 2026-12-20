/**
 * Returns the value of an environment variable or undefined if it is not set or empty.
 * (The Dockerfile sets some variables to an empty string if the build argument is missing.)
 */
export const getEnv = (name: string): string | undefined => {
	const value = process.env[name];
	return value === '' ? undefined : value;
};
