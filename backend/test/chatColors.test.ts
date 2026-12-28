import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { IMatchCreateDto } from '../../common';
import { colors } from '../src/gameServer';
import { createPlayer, TestMatch } from './testMatch';

const alice = createPlayer('Alice', 'TEAM_A');
const bob = createPlayer('Bob', 'TEAM_B');

describe('colors of the chat messages', () => {
	let match: TestMatch;

	afterEach(async () => {
		await match.stop();
	});

	const startWarmup = async (dto: Partial<IMatchCreateDto> = {}) => {
		match = await TestMatch.createWarmup(dto);
		match.clearCommands();
	};

	const startLive = async () => {
		match = await TestMatch.createLive();
		match.matchMap.maxRounds = 24;
		match.clearCommands();
	};

	/** All chat messages since the last call without prefix, with readable colors, e.g. `<red>`. */
	const getChat = () => {
		const prefix = `say ${colors.green}[TMT] ${colors.white}`;
		const messages = match.rconCommands
			.filter((command) => command.startsWith(prefix))
			.map((command) =>
				Object.entries(colors).reduce(
					(message, [name, code]) => message.replaceAll(code, `<${name}>`),
					command.slice(prefix.length)
				)
			);
		match.clearCommands();
		return messages;
	};

	it('shows teams in the color of their side and if they are ready', async () => {
		await startWarmup();
		await match.command(alice, 'READY');
		await match.command(bob, 'UNREADY');
		assert.deepEqual(getChat(), [
			'<blue>Alpha<white> IS <lime>READY<white>',
			'<orange>Beta<white> IS <lightRed>NOT READY<white>',
		]);
	});

	it('uses the sides of the finished round for the score and switches them afterwards', async () => {
		await startLive();
		match.matchMap.score = { teamA: 6, teamB: 5 };
		await match.endRound('CT', 7, 5);
		assert.deepEqual(getChat(), [
			'<blue>Alpha<white> SCORED (7)',
			'<orange>Beta<white> (5)',
			'SWITCHING SIDES',
		]);

		await match.command(alice, 'PAUSE');
		assert.deepEqual(getChat(), ['<orange>Alpha<white> <lightRed>PAUSED<white> THE MAP']);

		match.matchMap.state = 'IN_PROGRESS';
		await match.endRound('CT', 6, 7);
		assert.deepEqual(getChat(), ['<blue>Beta<white> SCORED (6)', '<orange>Alpha<white> (7)']);
	});

	it('uses the side of the announced map during the election', async () => {
		match = await TestMatch.create({
			mapPool: ['de_dust2', 'de_nuke'],
			electionSteps: [
				{
					map: { mode: 'FIXED', fixed: 'de_dust2' },
					side: { mode: 'FIXED', fixed: 'TEAM_B_CT' },
				},
				{ map: { mode: 'PICK', who: 'TEAM_B' }, side: { mode: 'PICK', who: 'TEAM_A' } },
			],
		});
		assert.ok(
			getChat().includes(
				'1. MAP: <grey>de_dust2<white> (<blue>CT<white>-SIDE: <blue>Beta<white>)'
			)
		);

		await match.command(alice, 'PICK', 'de_nuke');
		await match.command(bob, 'PICK', 'de_train');
		assert.deepEqual(getChat(), [
			'<lightRed>NOT YOUR TURN!<white>',
			'<lightRed>INVALID MAP<white>: de_train',
			'AVAILABLE MAPS: <grey>de_dust2<white>, <grey>de_nuke<white>',
		]);

		// during the election Alpha is CT and Beta is T, no matter which sides they get later
		await match.command(bob, 'PICK', 'de_nuke');
		assert.deepEqual(getChat(), [
			'2. MAP: <grey>de_nuke<white>',
			'TEAM <blue>Alpha<white> MUST CHOOSE A SIDE FOR MAP <grey>de_nuke<white> (<lightOrange>.ct<white>, <lightOrange>.t<white>)',
		]);
		await match.command(alice, 'T');
		assert.equal(
			getChat()[0],
			'2. MAP: <grey>de_nuke<white> (<orange>T<white>-SIDE: <orange>Alpha<white>)'
		);
	});

	it('shows the different sides if a player is in the wrong team', async () => {
		await startWarmup();
		await match.log('"Carol<4><[U:1:12347]><TERRORIST>" say ".team a"');
		assert.deepEqual(getChat().slice(0, 2), [
			'PLAYER <lightGreen>Carol<white> JOINED TEAM <blue>Alpha<white>',
			'PLAYER <lightGreen>Carol<white> IS REGISTERED FOR <blue>Alpha<white> BUT CURRENTLY IN <orange>TERRORIST<white> (<orange>Beta<white>)',
		]);
	});

	it('escapes the names of teams and players', async () => {
		await startWarmup({ teamA: { name: 'Al"p;h\r\na' } });
		await match.command(createPlayer('Ca"r;o\r\nl', null), 'READY');
		assert.deepEqual(getChat(), [
			'PLAYER <lightGreen>Carol<white> <lightRed>NOT ASSIGNED!<white>',
			'TYPE <lightOrange>.team a<white> TO JOIN <blue>Alpha<white>',
			'TYPE <lightOrange>.team b<white> TO JOIN <orange>Beta<white>',
		]);
	});
});
