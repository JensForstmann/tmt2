import { SetStoreFunction } from 'solid-js/store';
import {
	IElectionStep,
	IMatch,
	IMatchCreateDto,
	IMatchUpdateDto,
	TTeamAB,
	getOtherTeamAB,
} from '../../../../common';
import { t } from '../../utils/locale';

export type MatchFormDto = IMatchUpdateDto & IMatchCreateDto;

/** The match the form starts with: the defaults (create) or the existing match (update). */
export type InitialMatch = (IMatchCreateDto & { isStopped?: boolean }) | IMatch;

/** What every section of the form gets. */
export interface SectionProps {
	mode: 'CREATE' | 'UPDATE';
	initial: InitialMatch;
	dto: MatchFormDto;
	setDto: SetStoreFunction<MatchFormDto>;
	/** Returns `className` if a value was changed (only when updating a match), to highlight the input. */
	changed: <T>(pre: T, post: T, className: string) => string;
}

/** Marks a changed text field or select (a frame in the accent color). */
export const CHANGED_INPUT = 'input-accent border-2';

/**
 * Marks a changed checkbox: a ring around it. `CHANGED_INPUT` would fill a checked checkbox with the
 * accent color, so it would look different than an unchanged one.
 */
export const CHANGED_CHECKBOX = 'outline-2 outline-offset-2 outline-accent';

/**
 * Converts the value of a text area to one entry per line, but an empty text area to no entry at all
 * (instead of `[""]`). Other empty lines are kept: the value is joined again to show it, so the line
 * which is just added by pressing enter would disappear otherwise.
 */
export const splitLines = (value: string) => (value === '' ? [] : value.split('\n'));

/** Removes surrounding whitespace and empty entries, e.g. from empty lines of a text area. */
export const minifyLines = (lines: string[]) => {
	return lines.map((line) => line.trim()).filter((line) => line.length > 0);
};

/**
 * Minifies the lists which are edited in text areas (map pool, rcon commands and player steam ids),
 * see `splitLines`. Must be done before the dto is sent, e.g. empty map names are not allowed.
 * Changes the given dto, so it must be a copy (not the store of the form).
 */
export const minifyDto = <T extends Partial<IMatchCreateDto>>(dto: T): T => {
	if (dto.mapPool) {
		dto.mapPool = minifyLines(dto.mapPool);
	}
	const rconCommands = dto.rconCommands;
	if (rconCommands) {
		(['init', 'knife', 'match', 'end'] as const).forEach((key) => {
			const commands = rconCommands[key];
			if (commands) {
				rconCommands[key] = minifyLines(commands);
			}
		});
	}
	[dto.teamA, dto.teamB].forEach((team) => {
		if (team?.playerSteamIds64) {
			team.playerSteamIds64 = minifyLines(team.playerSteamIds64);
		}
	});
	return dto;
};

export const getSimpleElectionSteps = (mode: 'BO1' | 'BO3', mapPool: string[]): IElectionStep[] => {
	const electionSteps: IElectionStep[] = [];
	const mapPoolCount = mapPool.length;
	let currentTeam: TTeamAB = 'TEAM_A';
	const mapCount = mode === 'BO1' ? 1 : 3;
	const banCount = mapPoolCount - mapCount;

	if (banCount < 0) {
		throw new Error(t('The map pool has too few maps.'));
	}
	for (let i = 0; i < banCount; i++) {
		electionSteps.push({
			map: {
				mode: 'BAN',
				who: currentTeam,
			},
		});
		currentTeam = getOtherTeamAB(currentTeam);
	}
	for (let i = 0; i < mapCount; i++) {
		electionSteps.push({
			map: {
				mode: 'RANDOM_PICK',
			},
			side: {
				mode: 'KNIFE',
			},
		});
	}

	return electionSteps;
};
