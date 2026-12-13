export const escapeRconString = (str: string) => {
	return str.replace(/[";]/g, '');
};

export const escapeRconSayString = (str: string) => {
	return str.replace(/;/g, '');
};

/**
 * Extracts the value of a config var from the rcon response (`name = value`).
 *
 * @returns empty string if the value is empty, null if the response does not contain the config var
 */
export const parseConfigVar = (configVar: string, response: string): string | null => {
	const configVarMatch = response.match(new RegExp(`^${configVar} = (.*)`));
	return configVarMatch?.[1] ?? null;
};

/**
 * Converts the value of a config var to an integer (decimal places are cut off).
 *
 * @returns null if the value is empty or not a number
 */
export const configVarToInteger = (value: string): number | null => {
	const number = parseInt(value, 10);
	return isNaN(number) ? null : number;
};

/**
 * Converts the value of a config var to a float.
 *
 * @returns null if the value is empty or not a number
 */
export const configVarToFloat = (value: string): number | null => {
	const number = parseFloat(value);
	return isNaN(number) ? null : number;
};

/**
 * Converts the value of a config var to a boolean.
 *
 * @returns null if the value is neither `true` nor `false`
 */
export const configVarToBoolean = (value: string): boolean | null => {
	return value === 'true' ? true : value === 'false' ? false : null;
};
