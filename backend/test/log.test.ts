import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { IMatchCreateDto } from '../../common';
import { colors } from '../src/gameServer';
import { TestMatch } from './testMatch';

const ALICE_ID = '76561197960278073';
const alice = (team = 'CT') => `"Alice<2><[U:1:12345]><${team}>"`;

describe('log', () => {
	let match: TestMatch;

	/** Alice is always in team A, the election waits for a ban of team A. */
	const startElection = async () => {
		match = await TestMatch.create({
			mapPool: ['de_dust2', 'de_nuke'],
			electionSteps: [
				{ map: { mode: 'BAN', who: 'TEAM_A' } },
				{ map: { mode: 'PICK', who: 'TEAM_B' }, side: { mode: 'KNIFE' } },
			],
			teamA: { name: 'Alpha', playerSteamIds64: [ALICE_ID] },
		});
	};

	const startLive = async (dto?: Partial<IMatchCreateDto>) => {
		match = await TestMatch.createLive(dto);
	};

	const getChatEvents = () =>
		match.events.flatMap((event) =>
			event.type === 'CHAT'
				? {
						player: event.player?.name ?? null,
						message: event.message,
						isTeamChat: event.isTeamChat,
					}
				: []
		);

	afterEach(async () => {
		await match.stop();
	});

	describe('chat', () => {
		it('creates events for messages of players', async () => {
			await startElection();
			await match.log(
				`${alice()} say " Hello "World" "`,
				`${alice()} say_team "only for my team"`,
				`${alice()} say ""`
			);
			assert.deepEqual(getChatEvents(), [
				{ player: 'Alice', message: 'Hello "World"', isTeamChat: false },
				{ player: 'Alice', message: 'only for my team', isTeamChat: true },
				{ player: 'Alice', message: '', isTeamChat: false },
			]);
		});

		it('creates events for messages of the server, but not for own messages', async () => {
			await startElection();
			await match.log(
				'"Console<0>" say "Hello"',
				`"Console<0>" say "${colors.green}[TMT] ${colors.white}TMT IS ONLINE"`
			);
			assert.deepEqual(getChatEvents(), [
				{ player: null, message: 'Hello', isTeamChat: false },
			]);
		});

		it('does not mix up messages with other log lines', async () => {
			await startLive();
			await match.log(
				`${alice()} say "Team "CT" triggered "SFUI_Notice_CTs_Win" (CT "9") (T "0")"`,
				`${alice()} say ""Console<0>" say "fake""`
			);
			assert.deepEqual(match.matchMap.score, { teamA: 0, teamB: 0 });
			assert.deepEqual(
				getChatEvents().map((event) => event.player),
				['Alice', 'Alice']
			);
		});
	});

	describe('ingame commands', () => {
		['.ban de_nuke', '!ban de_nuke', '  .BAN   DE_NUKE  '].forEach((message) => {
			it(`executes "${message}"`, async () => {
				await startElection();
				await match.log(`${alice()} say "${message}"`);
				assert.deepEqual(match.data.election.remainingMaps, ['de_dust2']);
			});
		});

		it('executes commands from the team chat', async () => {
			await startElection();
			await match.log(`${alice()} say_team ".ban de_nuke"`);
			assert.deepEqual(match.data.election.remainingMaps, ['de_dust2']);
		});

		it('ignores messages without a prefix', async () => {
			await startElection();
			const chatLength = match.chat.length;
			await match.log(`${alice()} say "ban de_nuke"`, `${alice()} say "."`);
			assert.equal(match.data.election.remainingMaps.length, 2);
			assert.equal(match.chat.length, chatLength);
		});

		it('answers unknown commands', async () => {
			await startElection();
			await match.log(`${alice()} say ".unknown"`);
			assert.equal(match.chat.at(-1), 'COMMAND UNKNOWN');
		});

		it('sets the team of a player with ".team"', async () => {
			await startElection();
			const bob = '"Bob<3><[U:1:12346]><TERRORIST>"';
			const getTeam = () => match.data.players[0]?.team;
			await match.log(`${bob} say ".team b"`);
			assert.equal(getTeam(), 'TEAM_B');
			await match.log(`${bob} say ".team a"`);
			assert.equal(getTeam(), 'TEAM_A');
		});

		it('does not change the team of a player who is assigned to a team', async () => {
			await startElection();
			await match.log(`${alice()} say ".team b"`);
			assert.equal(match.data.players[0]?.team, 'TEAM_A');
			assert.ok(match.chat.includes('PLAYER Alice CANNOT CHANGE THEIR TEAM'));
		});
	});

	describe('players', () => {
		it('creates players and bots', async () => {
			await startElection();
			await match.log(
				`${alice('')} connected, address "127.0.0.1:56202"`,
				'"Bob<3><[U:1:12346]><TERRORIST>" say "hi"',
				'"Rex<4><BOT><CT>" say "hi"'
			);
			assert.deepEqual(match.data.players, [
				{
					steamId64: ALICE_ID,
					name: 'Alice',
					team: 'TEAM_A',
					side: null,
					online: true,
					isBot: false,
				},
				{
					steamId64: '76561197960278074',
					name: 'Bob',
					team: null,
					side: 'T',
					online: true,
					isBot: false,
				},
				{
					steamId64: 'BOT_Rex',
					name: 'Rex',
					team: null,
					side: 'CT',
					online: true,
					isBot: true,
				},
			]);
		});

		it('renames players', async () => {
			await startElection();
			await match.log(`${alice()} say "hi"`, '"New <3> "Name"<2><[U:1:12345]><CT>" say "hi"');
			assert.deepEqual(
				match.data.players.map((player) => player.name),
				['New <3> "Name"']
			);
		});

		it('knows on which side a player is', async () => {
			await startElection();
			const getSide = () => match.data.players[0]?.side;

			await match.log(
				'"Alice<2><[U:1:12345]>" switched from team <Unassigned> to <TERRORIST>'
			);
			assert.equal(getSide(), 'T');
			await match.log(`${alice('CT')} say "hi"`);
			assert.equal(getSide(), 'CT');
			// some lines have no side although the player has one
			await match.log(`${alice('')} say "hi"`);
			assert.equal(getSide(), 'CT');
			await match.log('"Alice<2><[U:1:12345]>" switched from team <CT> to <Spectator>');
			assert.equal(getSide(), null);
		});

		it('tells players if they are on the wrong side', async () => {
			await startElection();
			await match.log('"Alice<2><[U:1:12345]>" switched from team <Unassigned> to <CT>');
			assert.ok(!match.chat.some((message) => message.includes('IS REGISTERED FOR')));
			await match.log('"Alice<2><[U:1:12345]>" switched from team <CT> to <TERRORIST>');
			assert.ok(
				match.chat.includes(
					'PLAYER Alice IS REGISTERED FOR Alpha BUT CURRENTLY IN TERRORIST (Beta)'
				)
			);
		});

		it('knows if a player is online', async () => {
			await startLive();
			const isOnline = () => match.data.players[0]?.online;

			await match.log(`${alice()} disconnected (reason "Disconnect")`);
			assert.equal(isOnline(), false);
			// the server logs this after the player has disconnected
			await match.log(`${alice()} [1 -2 3] committed suicide with "world"`);
			assert.equal(isOnline(), false);
			await match.log(`${alice('')} connected, address "127.0.0.1:56202"`);
			assert.equal(isOnline(), true);
		});
	});

	describe('rounds', () => {
		it('updates the score', async () => {
			await startLive();
			await match.endRound('CT', 1, 0);
			assert.deepEqual(match.matchMap.score, { teamA: 1, teamB: 0 });
			await match.startRound(1, 0);
			await match.endRound('TERRORIST', 1, 1);
			assert.deepEqual(match.matchMap.score, { teamA: 1, teamB: 1 });
			assert.deepEqual(match.chat.slice(-2), ['Beta SCORED (1)', 'Alpha (1)']);
		});

		it('knows that the teams switch sides at half-time', async () => {
			await startLive();
			match.matchMap.maxRounds = 24;
			match.matchMap.score = { teamA: 7, teamB: 4 };
			// CT = Alpha: last round of the first half
			await match.endRound('CT', 8, 4);
			assert.deepEqual(match.matchMap.score, { teamA: 8, teamB: 4 });
			assert.equal(match.chat.at(-1), 'SWITCHING SIDES');
			// CT = Beta
			await match.endRound('CT', 5, 8);
			assert.deepEqual(match.matchMap.score, { teamA: 8, teamB: 5 });

			const roundEnds = match.events.filter((event) => event.type === 'ROUND_END');
			assert.deepEqual(
				roundEnds.map((event) => [
					event.winnerTeam.name,
					event.scoreTeamA,
					event.scoreTeamB,
				]),
				[
					['Alpha', 8, 4],
					['Beta', 8, 5],
				]
			);
		});

		it('restores the score after a loaded round backup', async () => {
			await startLive();
			await match.endRound('CT', 1, 0);
			await match.startRound(1, 0);
			await match.endRound('TERRORIST', 1, 1);
			await match.startRound(1, 1);
			await match.loadRoundBackup(1, 0);
			assert.deepEqual(match.matchMap.score, { teamA: 1, teamB: 0 });
			await match.loadRoundBackup(0, 0);
			assert.deepEqual(match.matchMap.score, { teamA: 0, teamB: 0 });
		});

		it('knows the sides after a loaded round backup of the other half', async () => {
			await startLive();
			match.matchMap.maxRounds = 24;
			match.matchMap.score = { teamA: 8, teamB: 6 };
			// first half: CT = Alpha
			await match.loadRoundBackup(3, 1);
			assert.deepEqual(match.matchMap.score, { teamA: 3, teamB: 1 });
			await match.endRound('TERRORIST', 3, 2);
			assert.deepEqual(match.matchMap.score, { teamA: 3, teamB: 2 });
			assert.deepEqual(match.chat.slice(-2), ['Beta SCORED (2)', 'Alpha (3)']);

			// second half: CT = Beta
			await match.loadRoundBackup(5, 8);
			assert.deepEqual(match.matchMap.score, { teamA: 8, teamB: 5 });
			await match.endRound('CT', 6, 8);
			assert.deepEqual(match.matchMap.score, { teamA: 8, teamB: 6 });
		});

		it('restores the score even if the match was not live before', async () => {
			await startLive();
			match.matchMap.state = 'WARMUP';
			await match.loadRoundBackup(2, 1);
			assert.deepEqual(match.matchMap.score, { teamA: 2, teamB: 1 });
		});

		it('ignores rounds during the warmup', async () => {
			await startLive();
			match.matchMap.state = 'WARMUP';
			await match.endRound('CT', 1, 0);
			assert.deepEqual(match.matchMap.score, { teamA: 0, teamB: 0 });
		});

		it('updates the round number only at the beginning of a round', async () => {
			await startLive();
			assert.equal(match.matchMap.currentRoundNumber, 0);
			await match.endRound('CT', 1, 0);
			assert.equal(match.matchMap.currentRoundNumber, 0);
			await match.startRound(1, 0);
			assert.equal(match.matchMap.currentRoundNumber, 1);
			// logged before the match starts
			await match.log(
				'Starting Freeze period',
				'MatchStatus: Score: 0:0 on map "de_dust2" RoundsPlayed: -1'
			);
			assert.equal(match.matchMap.currentRoundNumber, 1);
		});

		it('continues a paused match if the game server does', async () => {
			await startLive();
			match.matchMap.state = 'PAUSED';
			match.matchMap.readyTeams = { teamA: true, teamB: false };
			await match.log('Match pause is disabled - TimeOutCTs');
			assert.equal(match.matchMap.state, 'IN_PROGRESS');
			assert.deepEqual(match.matchMap.readyTeams, { teamA: false, teamB: false });
		});
	});

	describe('processing', () => {
		it('keeps the order even if new lines arrive while waiting for the game server', async () => {
			await startElection();
			await Promise.all([
				match.log(`${alice()} say ".version"`, `${alice()} say "second"`),
				match.log(`${alice()} say "third"`),
			]);
			assert.deepEqual(
				getChatEvents().map((event) => event.message),
				['.version', 'second', 'third']
			);
		});

		it('continues after a line which cannot be processed', async () => {
			await startElection();
			await match.sendLog('"Bob<3><invalid><CT>" say "first"', `${alice()} say "second"`);
			assert.equal(match.logErrors.length, 1);
			assert.deepEqual(
				getChatEvents().map((event) => event.message),
				['second']
			);
		});

		it('ignores unknown lines and lines without a date', async () => {
			await startLive();
			await match.log(
				'',
				'World triggered "Match_Start" on "de_dust2"',
				'rcon from "127.0.0.1:1234": command "say "hi""',
				'something new'
			);
			assert.deepEqual(match.data.players, []);
			assert.deepEqual(getChatEvents(), []);
		});

		it('ignores all lines until TMT is ready', async () => {
			await startElection();
			match.data.parseIncomingLogs = false;
			await match.log(`${alice()} say "hi"`);
			assert.deepEqual(getChatEvents(), []);
		});
	});
});
