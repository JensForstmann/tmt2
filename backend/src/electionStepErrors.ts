import { FieldErrors, ValidateError } from '@tsoa/runtime';
import { MapModes, MapModesAdd, SideFixeds, SideModes, Whos } from '../../common';

/** Same as the pattern of `TMapName`, which tsoa needs as text (a test checks that both are equal). */
export const MAP_NAME_PATTERN = /^[A-Za-z0-9_.-]+(\/[^/";\s]+)?$/;
export const MAP_NAME_ERROR =
	'invalid map name (allowed: letters, digits, "_", "." and "-", optionally followed by "/" and a friendly name without spaces, "/", ";" and quotes)';

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const isOneOf = (list: readonly string[], value: unknown) =>
	typeof value === 'string' && list.includes(value);

/** Error for a property which must have one of the values of the list. */
const getOneOfError = (
	path: string,
	list: readonly string[],
	value: unknown,
	requiredFor: string
) =>
	value === undefined
		? `"${path}" is required for ${requiredFor} (one of ${list.join(', ')})`
		: `"${path}" must be one of ${list.join(', ')}, not ${JSON.stringify(value)}`;

/**
 * Returns the first problem of an election step in plain words, or null if none is found.
 *
 * tsoa can only say that the step matches none of the possible types of a step (with all the
 * reasons for every type), because the election step types are unions.
 */
export const getElectionStepError = (step: unknown): string | null => {
	if (!isObject(step)) {
		return 'an election step must be an object with "map" (and "side" if the map is played)';
	}
	const { map, side } = step;
	if (!isObject(map)) {
		return '"map" is required, e.g. { "mode": "BAN", "who": "TEAM_A" }';
	}
	if (!isOneOf(MapModes, map['mode'])) {
		return getOneOfError('map.mode', MapModes, map['mode'], 'every election step');
	}
	const mapMode = map['mode'] as string;
	if (mapMode === 'FIXED') {
		if (typeof map['fixed'] !== 'string') {
			return '"map.fixed" (the name of the map) is required for map mode FIXED';
		}
		if (!MAP_NAME_PATTERN.test(map['fixed'])) {
			return `"map.fixed": ${MAP_NAME_ERROR}`;
		}
	}
	if ((mapMode === 'PICK' || mapMode === 'BAN') && !isOneOf(Whos, map['who'])) {
		return getOneOfError('map.who', Whos, map['who'], `map mode ${mapMode}`);
	}
	if (!isOneOf(MapModesAdd, mapMode)) {
		// the map is removed from the map pool, so no side is needed
		return null;
	}
	if (!isObject(side)) {
		return `"side" is required for map mode ${mapMode}, because the map is played (e.g. { "mode": "KNIFE" })`;
	}
	if (!isOneOf(SideModes, side['mode'])) {
		return getOneOfError('side.mode', SideModes, side['mode'], `map mode ${mapMode}`);
	}
	if (side['mode'] === 'FIXED' && !isOneOf(SideFixeds, side['fixed'])) {
		return getOneOfError('side.fixed', SideFixeds, side['fixed'], 'side mode FIXED');
	}
	if (side['mode'] === 'PICK' && !isOneOf(Whos, side['who'])) {
		return getOneOfError('side.who', Whos, side['who'], 'side mode PICK');
	}
	return null;
};

/**
 * Replaces the hard to read messages of tsoa for invalid election steps
 * (match, match update and presets). Other messages stay as they are.
 */
export const improveElectionStepErrors = (err: ValidateError) => {
	err.fields = Object.fromEntries(
		Object.entries(err.fields).flatMap(([key, field]): [string, FieldErrors[string]][] => {
			// a single step, e.g. "electionSteps.$0"
			if (/(^|\.)electionSteps\.\$\d+$/.test(key)) {
				const message = getElectionStepError(field.value);
				return [[key, message ? { ...field, message } : field]];
			}
			// all steps if they are optional (match update), e.g. "requestBody.electionSteps":
			// split into one field for each invalid step, like above
			if (/(^|\.)electionSteps$/.test(key) && Array.isArray(field.value)) {
				const stepFields = field.value.flatMap(
					(step: unknown, index): [string, FieldErrors[string]][] => {
						const message = getElectionStepError(step);
						return message ? [[`${key}.$${index}`, { message, value: step }]] : [];
					}
				);
				if (stepFields.length > 0) {
					return stepFields;
				}
			}
			return [[key, field]];
		})
	);
};
