import {
	getOtherTeamAB,
	IElection,
	IElectionStep,
	IElectionStepAdd,
	IElectionStepSkip,
	isElectionStepAdd,
	isElectionStepSkip,
	TMapMode,
	TSideMode,
	TTeamAB,
	TWho,
} from '../../common';
import * as commands from './commands';
import * as Events from './events';
import { colors, formatMapName, formatNegative, formatSide, formatTeamName } from './gameServer';
import { getDefined } from './getDefined';
import { HttpError } from './httpError';
import * as Match from './match';
import * as MatchMap from './matchMap';
import * as MatchService from './matchService';

/**
 * @throws if configuration is invalid
 */
export const create = (
	mapPool: string[],
	steps: (IElectionStepAdd | IElectionStepSkip)[]
): IElection => {
	checkValidConfiguration(mapPool, steps);
	return createWithoutCheck(mapPool);
};

/**
 * Only for matches from the database: they must be loadable even if their configuration is invalid.
 */
export const createWithoutCheck = (mapPool: string[]): IElection => {
	return {
		state: 'NOT_STARTED',
		currentStep: 0,
		currentSubStep: 'MAP',
		teamX: null,
		teamY: null,
		remainingMaps: mapPool.map((map) => map.toLowerCase()),
		currentStepMap: null,
		currentAgree: {
			teamA: null,
			teamB: null,
		},
		currentRestart: {
			teamA: false,
			teamB: false,
		},
		history: [],
	};
};

/**
 * @throws if configuration is invalid
 */
export const checkValidConfiguration = (
	mapPool: string[],
	steps: (IElectionStepAdd | IElectionStepSkip)[]
) => {
	const stepsWhichRemovesAMapFromMapPool = steps.filter((step): boolean => {
		switch (step.map.mode) {
			case 'PICK':
			case 'RANDOM_PICK':
			case 'AGREE':
			case 'BAN':
			case 'RANDOM_BAN':
				return true;
			case 'FIXED':
				return false;
		}
	});
	if (stepsWhichRemovesAMapFromMapPool.length > mapPool.length) {
		throw new HttpError(
			400,
			'Combination of map pool and election steps is invalid (too few maps in map pool for these election steps).'
		);
	}

	const addingSteps = steps.filter((step) => isElectionStepAdd(step));
	if (addingSteps.length === 0) {
		throw new HttpError(
			400,
			'Election steps are invalid (no step available which results in a map).'
		);
	}

	if (isSideFixedToUnknownTeam(steps)) {
		throw new HttpError(
			400,
			'Election steps are invalid (a side is fixed to TEAM_X or TEAM_Y, but there is no pick or ban by TEAM_X or TEAM_Y before).'
		);
	}
};

/**
 * The first pick or ban by TEAM_X or TEAM_Y determines which teams they are (see ensureTeamXY).
 * Without it the election would get stuck at a side which is fixed to one of them.
 */
const isSideFixedToUnknownTeam = (steps: (IElectionStepAdd | IElectionStepSkip)[]) => {
	for (const step of steps) {
		if ((step.map.mode === 'PICK' || step.map.mode === 'BAN') && isTeamXY(step.map.who)) {
			return false;
		}
		if (isElectionStepAdd(step)) {
			if (step.side.mode === 'PICK' && isTeamXY(step.side.who)) {
				return false;
			}
			if (step.side.mode === 'FIXED' && /^TEAM_[XY]_/.test(step.side.fixed)) {
				return true;
			}
		}
	}
	return false;
};

const isTeamXY = (who: TWho) => who === 'TEAM_X' || who === 'TEAM_Y';

const getAvailableCommandsEnums = (
	match: Match.Match,
	currentElectionStep: IElectionStep
): commands.TCommand[] => {
	if (match.data.election.state === 'FINISHED') {
		return [];
	}
	if (match.data.election.currentSubStep === 'MAP') {
		switch (currentElectionStep.map.mode) {
			case 'AGREE':
				return ['AGREE', 'PICK', 'RESTART'];
			case 'BAN':
				return ['BAN', 'RESTART'];
			case 'PICK':
				return ['PICK', 'RESTART'];
			case 'FIXED':
			case 'RANDOM_BAN':
			case 'RANDOM_PICK':
				return [];
		}
	} else {
		if (isElectionStepSkip(currentElectionStep)) {
			return [];
		}
		switch (currentElectionStep.side.mode) {
			case 'PICK':
				return ['T', 'CT', 'RESTART'];
			case 'FIXED':
			case 'KNIFE':
			case 'RANDOM':
				return [];
		}
	}
};

const getAvailableCommands = (match: Match.Match, currentElectionStep: IElectionStep): string[] => {
	return getAvailableCommandsEnums(match, currentElectionStep).reduce(
		(pv: string[], cv: commands.TCommand) => [
			...pv,
			...commands.getUserCommandsByInternalCommand(cv),
		],
		[]
	);
};

const sayAvailableCommands = async (match: Match.Match, currentElectionStep: IElectionStep) => {
	const cmds = getAvailableCommands(match, currentElectionStep);
	if (cmds.length > 0) {
		await Match.say(
			match,
			`COMMANDS: ${cmds.map((cmd) => commands.formatIngameCommand(cmd)).join(', ')}`
		);
	}
};

const getCurrentElectionStep = (match: Match.Match): IElectionStep | undefined => {
	return match.data.electionSteps[match.data.election.currentStep];
};

export const periodicJob = async (match: Match.Match) => {
	await Match.execRcon(match, 'mp_warmuptime 600');
	await Match.execRcon(match, 'mp_warmup_pausetimer 1');
	await Match.execRcon(match, 'mp_autokick 0');

	if (
		match.data.election.state === 'IN_PROGRESS' ||
		match.data.election.state === 'NOT_STARTED'
	) {
		const currentElectionStep = getCurrentElectionStep(match);
		if (!currentElectionStep) {
			await Match.say(match, `${colors.red}ELECTION PROCESS BROKEN?${colors.white}`);
			match.log(`Error: No currentElectionStep, election process broken?`);
		} else {
			const mod2 = match.periodicJobCounter % 2;
			if (mod2 === 0) {
				await sayWhatIsUp(match);
			} else {
				await Match.sayWhatTeamToJoin(match);
			}
		}
	}
};

const sayWhatIsUp = async (match: Match.Match) => {
	const currentElectionStep = getCurrentElectionStep(match);
	if (!currentElectionStep) return;

	Match.resetPeriodicJobTimer(match);

	if (match.data.election.currentSubStep === 'MAP') {
		if (currentElectionStep.map.mode === 'AGREE') {
			await Match.say(
				match,
				`BOTH TEAMS MUST ${commands.formatFirstIngameCommand('AGREE')} ON THE SAME MAP`
			);
			if (match.data.election.currentAgree.teamA)
				await Match.say(
					match,
					`TEAM ${formatTeamName(match, 'TEAM_A')} WANTS TO PLAY ${formatMapName(
						match.data.election.currentAgree.teamA
					)}`
				);
			if (match.data.election.currentAgree.teamB)
				await Match.say(
					match,
					`TEAM ${formatTeamName(match, 'TEAM_B')} WANTS TO PLAY ${formatMapName(
						match.data.election.currentAgree.teamB
					)}`
				);
			await sayAvailableMaps(match);
		} else if (currentElectionStep.map.mode === 'BAN') {
			const validTeam = getValidTeamAB(match, currentElectionStep.map.who);
			if (validTeam)
				await Match.say(
					match,
					`TEAM ${formatTeamName(match, validTeam)} MUST ${commands.formatFirstIngameCommand('BAN')} A MAP`
				);
			if (!validTeam)
				await Match.say(
					match,
					`BOTH TEAMS CAN START TO ${commands.formatFirstIngameCommand('BAN')} A MAP`
				);
			await sayAvailableMaps(match);
		} else if (currentElectionStep.map.mode === 'PICK') {
			const validTeam = getValidTeamAB(match, currentElectionStep.map.who);
			if (validTeam)
				await Match.say(
					match,
					`TEAM ${formatTeamName(match, validTeam)} MUST ${commands.formatFirstIngameCommand('PICK')} A MAP`
				);
			if (!validTeam)
				await Match.say(
					match,
					`BOTH TEAMS CAN START TO ${commands.formatFirstIngameCommand('PICK')} A MAP`
				);
			await sayAvailableMaps(match);
		}
	} else {
		if (isElectionStepAdd(currentElectionStep) && currentElectionStep.side.mode === 'PICK') {
			const validTeam = getValidTeamAB(match, currentElectionStep.side.who);
			if (validTeam)
				await Match.say(
					match,
					`TEAM ${formatTeamName(match, validTeam)} MUST CHOOSE A SIDE FOR MAP ${formatMapName(
						match.data.election.currentStepMap
					)} (${commands.formatFirstIngameCommand(
						'CT'
					)}, ${commands.formatFirstIngameCommand('T')})`
				);
			if (!validTeam)
				await Match.say(
					match,
					`BOTH TEAMS CAN START TO CHOOSE A SIDE FOR MAP ${formatMapName(
						match.data.election.currentStepMap
					)} (${commands.formatFirstIngameCommand(
						'CT'
					)}, ${commands.formatFirstIngameCommand('T')})`
				);
		}
	}
};

const sayAvailableMaps = async (match: Match.Match) => {
	await Match.say(
		match,
		`AVAILABLE MAPS: ${match.data.election.remainingMaps
			.map((map) => formatMapName(map))
			.join(', ')}`
	);
};

export const registerCommandHandlers = () => {
	commands.registerHandler('AGREE', onAgreeCommand);
	commands.registerHandler('BAN', onBanCommand);
	commands.registerHandler('PICK', onPickCommand);
	commands.registerHandler('CT', onCtCommand);
	commands.registerHandler('T', onTCommand);
	commands.registerHandler('RESTART', onRestartCommand);
	commands.registerHandler('HELP', onHelpCommand);
};

const enrichEvent = async (e: commands.CommandEvent) => {
	const currentElectionStep = getCurrentElectionStep(e.match);
	if (
		!currentElectionStep ||
		e.match.data.state !== 'ELECTION' ||
		e.match.data.election.state === 'FINISHED'
	) {
		return;
	}
	if (!e.player.team) {
		await Match.sayNotAssigned(e.match, e.player);
		return;
	}
	return {
		...e,
		currentElectionStep: currentElectionStep,
		teamAB: e.player.team,
	};
};

const onHelpCommand: commands.CommandHandler = async (e) => {
	const enrichedEvent = await enrichEvent(e);
	if (!enrichedEvent) {
		return;
	}
	await sayAvailableCommands(e.match, enrichedEvent.currentElectionStep);
	await sayWhatIsUp(e.match);
};

const ensureTeamXY = (match: Match.Match, who: TWho, teamAB: TTeamAB) => {
	if (!match.data.election.teamX && !match.data.election.teamY) {
		if (who === 'TEAM_X') {
			match.data.election.teamX = teamAB;
			match.data.election.teamY = getOtherTeamAB(teamAB);
		}
		if (who === 'TEAM_Y') {
			match.data.election.teamX = getOtherTeamAB(teamAB);
			match.data.election.teamY = teamAB;
		}
	}
};

/**
 * returns null if both teams are valid
 */
const getValidTeamAB = (match: Match.Match, who: TWho): TTeamAB | null => {
	switch (who) {
		case 'TEAM_A':
			return 'TEAM_A';
		case 'TEAM_B':
			return 'TEAM_B';
		case 'TEAM_X':
			return match.data.election.teamX;
		case 'TEAM_Y':
			return match.data.election.teamY;
	}
};

const isValidTeam = (match: Match.Match, who: TWho, teamAB: TTeamAB) => {
	const validTeam = getValidTeamAB(match, who);
	return validTeam === teamAB || validTeam === null;
};

/**
 * Adds the map step to the election history and sends the ELECTION_MAP_STEP event.
 * @param teamAB team which picked or banned the map, null for all other modes
 */
const recordMapStep = (match: Match.Match, mode: TMapMode, map: string, teamAB: TTeamAB | null) => {
	match.data.election.history.push({
		step: match.data.election.currentStep,
		mapMode: mode,
		map: map,
		mapTeam: teamAB,
		sideMode: null,
		sideTeam: null,
		startAsCtTeam: null,
		matchMapIndex: null,
	});
	Events.onElectionMapStep(match, mode, map, teamAB && Match.getTeamByAB(match, teamAB));
};

/**
 * Adds the elected map to the match maps, completes the entry of the current step in the
 * election history and sends the ELECTION_SIDE_STEP event.
 * @param startAsCtTeam null for KNIFE
 * @param sideTeam team which chose the side (only for PICK)
 */
const recordSideStep = (
	match: Match.Match,
	mode: TSideMode,
	startAsCtTeam: TTeamAB | null,
	sideTeam: TTeamAB | null
) => {
	Events.onElectionSideStep(
		match,
		mode,
		startAsCtTeam
			? {
					pickerTeam: sideTeam && Match.getTeamByAB(match, sideTeam),
					pickerSide: sideTeam && (sideTeam === startAsCtTeam ? 'CT' : 'T'),
					ctTeam: Match.getTeamByAB(match, startAsCtTeam),
					tTeam: Match.getTeamByAB(match, getOtherTeamAB(startAsCtTeam)),
				}
			: null
	);
	match.data.matchMaps.push(
		MatchMap.create(
			match.data.election.currentStepMap ?? '',
			mode === 'KNIFE',
			startAsCtTeam ?? undefined
		)
	);

	const history = match.data.election.history;
	const index = history.length - 1;
	const entry = history[index];
	// the entry is missing if the election was saved before the history was added
	if (entry?.step === match.data.election.currentStep) {
		// replace the whole entry: results in only one MATCH_UPDATE event
		history[index] = {
			...entry,
			sideMode: mode,
			sideTeam: sideTeam,
			startAsCtTeam: startAsCtTeam,
			matchMapIndex: match.data.matchMaps.length - 1,
		};
	}
};

const onAgreeCommand: commands.CommandHandler = async (e) => {
	const enrichedEvent = await enrichEvent(e);
	if (!enrichedEvent) {
		return;
	}
	const { match, parameters, player, teamAB, currentElectionStep } = enrichedEvent;
	const map = (parameters[0] ?? '').toLowerCase();
	if (match.data.election.currentSubStep === 'MAP' && currentElectionStep.map.mode === 'AGREE') {
		const matchMap = match.data.election.remainingMaps.findIndex(
			(mapName) => MatchMap.parseMapParts(mapName).external === map
		);
		const foundMap = match.data.election.remainingMaps[matchMap];
		if (foundMap !== undefined) {
			match.data.election.state = 'IN_PROGRESS';
			const team = Match.getTeamByAB(match, teamAB);
			if (teamAB === 'TEAM_A') {
				match.data.election.currentAgree.teamA = map;
			} else {
				match.data.election.currentAgree.teamB = map;
			}
			if (
				match.data.election.currentAgree.teamA !== null &&
				match.data.election.currentAgree.teamB !== null &&
				match.data.election.currentAgree.teamA === match.data.election.currentAgree.teamB
			) {
				match.data.election.currentStepMap = foundMap;
				match.data.election.currentAgree.teamA = null;
				match.data.election.currentAgree.teamB = null;
				match.data.election.remainingMaps.splice(matchMap, 1);
				// both teams agreed, so the team which agreed last is not of interest
				recordMapStep(match, 'AGREE', match.data.election.currentStepMap, null);
				advance(match);
				match.log(`${teamAB} (${team.name} - ${player.name}) accepts map ${map}`);
				await auto(match);
				await sayWhatIsUp(match);
			} else {
				await Match.say(
					match,
					`MAP ${formatMapName(map)} SUGGESTED BY ${formatTeamName(match, teamAB)}`
				);
				await Match.say(
					match,
					`AGREE WITH ${commands.formatFirstIngameCommand('AGREE', map)}`
				);
				match.log(`${teamAB} (${team.name} - ${player.name}) suggests map ${map}`);
			}
		} else {
			await Match.say(match, `${formatNegative('INVALID MAP')}: ${map}`);
			await sayAvailableMaps(match);
		}
	}
};

const onBanCommand: commands.CommandHandler = async (e) => {
	const enrichedEvent = await enrichEvent(e);
	if (!enrichedEvent) {
		return;
	}
	const { match, parameters, player, teamAB, currentElectionStep } = enrichedEvent;
	const map = (parameters[0] ?? '').toLowerCase();
	if (match.data.election.currentSubStep === 'MAP' && currentElectionStep.map.mode === 'BAN') {
		if (isValidTeam(match, currentElectionStep.map.who, teamAB)) {
			const matchMap = match.data.election.remainingMaps.findIndex(
				(mapName) => MatchMap.parseMapParts(mapName).external === map
			);
			const foundMap = match.data.election.remainingMaps[matchMap];
			if (foundMap !== undefined) {
				ensureTeamXY(match, currentElectionStep.map.who, teamAB);
				match.data.election.state = 'IN_PROGRESS';
				const team = Match.getTeamByAB(match, teamAB);
				recordMapStep(match, 'BAN', foundMap, teamAB);
				match.data.election.remainingMaps.splice(matchMap, 1);
				advance(match);
				await Match.say(match, `MAP ${formatMapName(foundMap)} BANNED`);
				match.log(`${teamAB} (${team.name} - ${player.name}) bans map ${foundMap}`);
				await auto(match);
				await sayWhatIsUp(match);
			} else {
				await Match.say(match, `${formatNegative('INVALID MAP')}: ${map}`);
				await sayAvailableMaps(match);
			}
		} else {
			await Match.say(match, formatNegative('NOT YOUR TURN!'));
		}
	}
};

const onPickCommand: commands.CommandHandler = async (e) => {
	// .pick is offered in AGREE steps, too: there it suggests a map like .agree
	// (handed over before enrichEvent(), otherwise players without a team would be told twice)
	if (getCurrentElectionStep(e.match)?.map.mode === 'AGREE') {
		await onAgreeCommand(e);
		return;
	}
	const enrichedEvent = await enrichEvent(e);
	if (!enrichedEvent) {
		return;
	}
	const { match, parameters, player, teamAB, currentElectionStep } = enrichedEvent;
	const map = (parameters[0] ?? '').toLowerCase();
	if (match.data.election.currentSubStep === 'MAP' && currentElectionStep.map.mode === 'PICK') {
		if (isValidTeam(match, currentElectionStep.map.who, teamAB)) {
			const matchMap = match.data.election.remainingMaps.findIndex(
				(mapName) => MatchMap.parseMapParts(mapName).external === map
			);
			const foundMap = match.data.election.remainingMaps[matchMap];
			if (foundMap !== undefined) {
				ensureTeamXY(match, currentElectionStep.map.who, teamAB);
				match.data.election.state = 'IN_PROGRESS';
				const team = Match.getTeamByAB(match, teamAB);
				match.data.election.currentStepMap = foundMap;
				recordMapStep(match, 'PICK', match.data.election.currentStepMap, teamAB);
				match.data.election.remainingMaps.splice(matchMap, 1);
				advance(match);
				await Match.say(
					match,
					`${match.data.matchMaps.length + 1}. MAP: ${formatMapName(
						match.data.election.currentStepMap
					)}`
				);
				match.log(
					`${teamAB} (${team.name} - ${player.name}) picks map ${match.data.election.currentStepMap}`
				);
				await auto(match);
				await sayWhatIsUp(match);
			} else {
				await Match.say(match, `${formatNegative('INVALID MAP')}: ${map}`);
				await sayAvailableMaps(match);
			}
		} else {
			await Match.say(match, formatNegative('NOT YOUR TURN!'));
		}
	}
};

const onTCommand: commands.CommandHandler = async (e) => {
	const enrichedEvent = await enrichEvent(e);
	if (!enrichedEvent) {
		return;
	}
	const { match, player, teamAB, currentElectionStep } = enrichedEvent;
	if (
		match.data.election.currentSubStep === 'SIDE' &&
		isElectionStepAdd(currentElectionStep) &&
		currentElectionStep.side.mode === 'PICK'
	) {
		if (isValidTeam(match, currentElectionStep.side.who, teamAB)) {
			ensureTeamXY(match, currentElectionStep.side.who, teamAB);
			match.data.election.state = 'IN_PROGRESS';
			const team = Match.getTeamByAB(match, teamAB);
			recordSideStep(match, 'PICK', getOtherTeamAB(teamAB), teamAB);
			advance(match);
			await Match.say(
				match,
				`${match.data.matchMaps.length}. MAP: ${formatMapName(
					match.data.election.currentStepMap
				)} (${formatSide('T')}-SIDE: ${formatTeamName(match, teamAB, 'T')})`
			);
			match.log(`${teamAB} (${team.name} - ${player.name}) picks t side`);
			await auto(match);
			await sayWhatIsUp(match);
		} else {
			await Match.say(match, formatNegative('NOT YOUR TURN!'));
		}
	}
};

const onCtCommand: commands.CommandHandler = async (e) => {
	const enrichedEvent = await enrichEvent(e);
	if (!enrichedEvent) {
		return;
	}
	const { match, player, teamAB, currentElectionStep } = enrichedEvent;
	if (
		match.data.election.currentSubStep === 'SIDE' &&
		isElectionStepAdd(currentElectionStep) &&
		currentElectionStep.side.mode === 'PICK'
	) {
		if (isValidTeam(match, currentElectionStep.side.who, teamAB)) {
			ensureTeamXY(match, currentElectionStep.side.who, teamAB);
			match.data.election.state = 'IN_PROGRESS';
			const team = Match.getTeamByAB(match, teamAB);
			recordSideStep(match, 'PICK', teamAB, teamAB);
			advance(match);
			await Match.say(
				match,
				`${match.data.matchMaps.length}. MAP: ${formatMapName(
					match.data.election.currentStepMap
				)} (${formatSide('CT')}-SIDE: ${formatTeamName(match, teamAB, 'CT')})`
			);
			match.log(`${teamAB} (${team.name} - ${player.name}) picks ct side`);
			await auto(match);
			await sayWhatIsUp(match);
		} else {
			await Match.say(match, formatNegative('NOT YOUR TURN!'));
		}
	}
};

const onRestartCommand: commands.CommandHandler = async (e) => {
	const enrichedEvent = await enrichEvent(e);
	if (!enrichedEvent) {
		return;
	}
	const { match, player, teamAB } = enrichedEvent;
	if (teamAB === 'TEAM_A') {
		match.data.election.currentRestart.teamA = true;
	} else {
		match.data.election.currentRestart.teamB = true;
	}

	const team = Match.getTeamByAB(match, teamAB);
	match.log(`${teamAB} (${team.name} - ${player.name}) wants to restart the election process`);

	if (match.data.election.currentRestart.teamA && match.data.election.currentRestart.teamB) {
		match.data.election.currentRestart.teamA = false;
		match.data.election.currentRestart.teamB = false;

		try {
			await restart(match);
		} catch (err) {
			match.log(`Error restarting the election process: ${String(err)}`);
			await Match.say(match, `${colors.red}ERROR RESTARTING THE ELECTION${colors.white}`);
		}
	} else {
		await Match.say(
			match,
			`${formatTeamName(match, teamAB)} WANTS TO RESTART THE ELECTION PROCESS`
		);

		await Match.say(
			match,
			`TYPE ${commands.formatFirstIngameCommand('RESTART')} TO CONFIRM AND RESTART`
		);
	}
};

/**
 * Moves on to the next (sub) step. Must be called right after the current one was recorded, without
 * an `await` in between: the match is saved as soon as TMT waits for something, and a step which is
 * only half done would be repeated after a restart. auto() must be called afterwards.
 */
const advance = (match: Match.Match) => {
	match.data.election.currentRestart.teamA = false;
	match.data.election.currentRestart.teamB = false;

	const currentElectionStep = getCurrentElectionStep(match);

	if (
		match.data.election.currentSubStep === 'MAP' &&
		(currentElectionStep?.map.mode === 'AGREE' ||
			currentElectionStep?.map.mode === 'FIXED' ||
			currentElectionStep?.map.mode === 'PICK' ||
			currentElectionStep?.map.mode === 'RANDOM_PICK')
	) {
		match.data.election.currentSubStep = 'SIDE';
	} else {
		match.data.election.currentSubStep = 'MAP';
		match.data.election.currentStep++;
	}
};

/**
 * Restart the election process from scratch: drops all elected maps (also from the database),
 * sets the match back to the ELECTION state and executes automatic steps.
 * Used when both teams agree via chat command and when triggered via the HTTP API.
 * @throws if the election configuration (map pool & election steps) is invalid
 */
export const restart = async (match: Match.Match) => {
	// create first: throws on an invalid configuration before anything is changed
	const election = create(match.data.mapPool, match.data.electionSteps);

	match.log('Restart election');
	// drops a pending map change or match end (see Match.runDelayed)
	match.mapRevision++;
	match.data.state = 'ELECTION';
	match.data.election = election;
	match.data.matchMaps = [];
	match.data.currentMap = 0;
	MatchMap.deleteMatchMapsFromDb(match.data.id, 0);
	// save right away, so the stored election state matches the deleted maps
	MatchService.save(match.data);

	await Match.say(match, `ELECTION PROCESS RESTARTED`);
	await auto(match);
	if (match.data.election.state !== 'FINISHED') {
		await sayWhatIsUp(match);
	}
};

/**
 * Executes the current step if it needs no player (and all following ones like that).
 * Finishes the election if there are no more steps.
 */
export const auto = async (match: Match.Match) => {
	if (match.data.election.state === 'FINISHED') {
		return;
	}
	if (match.data.election.currentStep >= match.data.electionSteps.length) {
		match.data.election.state = 'FINISHED';
		await Match.onElectionFinished(match);
		return;
	}
	const currentElectionStep = getCurrentElectionStep(match);
	if (!currentElectionStep) {
		return;
	}
	if (match.data.election.currentSubStep === 'MAP') {
		await autoMap(match, currentElectionStep);
	} else {
		await autoSide(match, currentElectionStep);
	}
};

const autoMap = async (match: Match.Match, currentElectionStep: IElectionStep) => {
	if (currentElectionStep.map.mode === 'FIXED') {
		match.data.election.currentStepMap = currentElectionStep.map.fixed;
		recordMapStep(match, 'FIXED', match.data.election.currentStepMap, null);
		advance(match);
		await Match.say(
			match,
			`${match.data.matchMaps.length + 1}. MAP: ${formatMapName(
				match.data.election.currentStepMap
			)}`
		);
		await auto(match);
		return;
	}
	if (
		currentElectionStep.map.mode === 'RANDOM_BAN' ||
		currentElectionStep.map.mode === 'RANDOM_PICK'
	) {
		const numberOfMaps = match.data.election.remainingMaps.length;
		const matchMap = Math.floor(Math.random() * numberOfMaps);
		const randomMap = getDefined(match.data.election.remainingMaps[matchMap]);
		match.data.election.remainingMaps.splice(matchMap, 1);
		if (currentElectionStep.map.mode === 'RANDOM_PICK') {
			match.data.election.currentStepMap = randomMap;
			recordMapStep(match, 'RANDOM_PICK', randomMap, null);
			advance(match);
			await Match.say(
				match,
				`${numberOfMaps > 1 ? 'RANDOM ' : ''}${
					match.data.matchMaps.length + 1
				}. MAP: ${formatMapName(match.data.election.currentStepMap)}`
			);
		} else {
			recordMapStep(match, 'RANDOM_BAN', randomMap, null);
			advance(match);
			await Match.say(match, `MAP ${formatMapName(randomMap)} BANNED`);
		}
		await auto(match);
		return;
	}
};

const autoSide = async (match: Match.Match, currentElectionStep: IElectionStep) => {
	if (isElectionStepSkip(currentElectionStep)) {
		return;
	}

	if (currentElectionStep.side.mode === 'FIXED') {
		if (['TEAM_A_CT', 'TEAM_B_T'].includes(currentElectionStep.side.fixed)) {
			recordSideStep(match, 'FIXED', 'TEAM_A', null);
			advance(match);
			await Match.say(
				match,
				`${match.data.matchMaps.length}. MAP: ${formatMapName(
					match.data.election.currentStepMap
				)} (${formatSide('CT')}-SIDE: ${formatTeamName(match, 'TEAM_A', 'CT')})`
			);
			await auto(match);
			return;
		}

		if (['TEAM_A_T', 'TEAM_B_CT'].includes(currentElectionStep.side.fixed)) {
			recordSideStep(match, 'FIXED', 'TEAM_B', null);
			advance(match);
			await Match.say(
				match,
				`${match.data.matchMaps.length}. MAP: ${formatMapName(
					match.data.election.currentStepMap
				)} (${formatSide('CT')}-SIDE: ${formatTeamName(match, 'TEAM_B', 'CT')})`
			);
			await auto(match);
			return;
		}

		if (match.data.election.teamX && match.data.election.teamY) {
			if (['TEAM_X_CT', 'TEAM_Y_T'].includes(currentElectionStep.side.fixed)) {
				recordSideStep(match, 'FIXED', match.data.election.teamX, null);
				advance(match);
				await Match.say(
					match,
					`${match.data.matchMaps.length}. MAP: ${formatMapName(
						match.data.election.currentStepMap
					)} (${formatSide('CT')}-SIDE: ${formatTeamName(match, match.data.election.teamX, 'CT')})`
				);
				await auto(match);
				return;
			}

			if (['TEAM_X_T', 'TEAM_Y_CT'].includes(currentElectionStep.side.fixed)) {
				recordSideStep(match, 'FIXED', match.data.election.teamY, null);
				advance(match);
				await Match.say(
					match,
					`${match.data.matchMaps.length}. MAP: ${formatMapName(
						match.data.election.currentStepMap
					)} (${formatSide('CT')}-SIDE: ${formatTeamName(match, match.data.election.teamY, 'CT')})`
				);
				await auto(match);
				return;
			}
		}
	}

	if (currentElectionStep.side.mode === 'KNIFE') {
		recordSideStep(match, 'KNIFE', null, null);
		advance(match);
		await Match.say(
			match,
			`${match.data.matchMaps.length}. MAP: ${formatMapName(
				match.data.election.currentStepMap
			)} (KNIFE FOR SIDE)`
		);
		await auto(match);
		return;
	}

	if (currentElectionStep.side.mode === 'RANDOM') {
		const startAsCtTeam = Math.random() < 0.5 ? 'TEAM_A' : 'TEAM_B';
		recordSideStep(match, 'RANDOM', startAsCtTeam, null);
		advance(match);
		await Match.say(
			match,
			`${match.data.matchMaps.length}. MAP: ${formatMapName(
				match.data.election.currentStepMap
			)} (RANDOM ${formatSide('CT')}-SIDE: ${formatTeamName(match, startAsCtTeam, 'CT')})`
		);
		await auto(match);
		return;
	}
};
