/**
 * Removes everything which would end a quoted value or the command:
 * quotes, semicolons and line breaks (the game server executes every line as a command).
 */
export const escapeRconString = (str: string) => {
	return str.replace(/[";\r\n]/g, '');
};

/**
 * Removes everything which would end the command: semicolons and line breaks.
 * Quotes are kept, because the message of `say` is not quoted.
 * Carriage returns are kept, because they are a chat color and don't end the command.
 */
export const escapeRconSayString = (str: string) => {
	return str.replace(/[;\n]/g, '');
};

/**
 * Extracts the value of a config var from the rcon response (`name = value`).
 *
 * @returns empty string if the value is empty, null if the response does not contain the config var
 */
export const parseConfigVar = (configVar: string, response: string): string | null => {
	const configVarMatch = new RegExp(`^${configVar} = (.*)`).exec(response);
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
