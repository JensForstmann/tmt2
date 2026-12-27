import assert from 'node:assert/strict';
import { once } from 'node:events';
import http, { IncomingMessage } from 'node:http';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import {
	Event,
	GetMatchesRequest,
	GetMatchesResponse,
	IDebugResponse,
	IManagedGameServer,
	IMatch,
	IMatchCreateDto,
	IPreset,
	Message,
	Payload,
	PingRequest,
	PingResponse,
} from '../../common';
import { removeColors } from '../src/gameServer';
import { getDefined } from '../src/getDefined';
import { FakeRconServer } from './fakeRconServer';
import { TestBackend, waitFor } from './testBackend';

const RCON_PASSWORD = 'secret';
const GLOBAL = `Bearer ${TestBackend.TOKEN}`;

/** Response body of tsoa for invalid requests. */
interface IValidateErrorBody {
	fields: Record<string, { message: string; value?: unknown }>;
}

describe('HTTP API', () => {
	let backend: TestBackend;
	let gameServer: FakeRconServer;
	let createdMatches: string[];

	before(async () => {
		backend = await TestBackend.start();
	});

	after(async () => {
		await backend.stop();
	});

	beforeEach(async () => {
		gameServer = await FakeRconServer.start(RCON_PASSWORD);
		createdMatches = [];
	});

	afterEach(async () => {
		for (const id of createdMatches) {
			await backend.request('DELETE', `/api/matches/${id}`, { token: GLOBAL });
		}
		await gameServer.stop();
	});

	const getCreateDto = (dto: Partial<IMatchCreateDto> = {}): IMatchCreateDto => ({
		mapPool: ['de_dust2', 'de_nuke'],
		teamA: { name: 'Alpha' },
		teamB: { name: 'Beta' },
		electionSteps: [{ map: { mode: 'AGREE' }, side: { mode: 'KNIFE' } }],
		gameServer: { ip: '127.0.0.1', port: gameServer.port, rconPassword: RCON_PASSWORD },
		...dto,
	});

	const createMatch = async (dto?: Partial<IMatchCreateDto>) => {
		const response = await backend.request('POST', '/api/matches', {
			token: GLOBAL,
			body: getCreateDto(dto),
		});
		assert.equal(response.status, 201);
		const match = response.body as IMatch;
		createdMatches.push(match.id);
		return { ...match, location: response.location };
	};

	const get = async (path: string, token = GLOBAL) =>
		(await backend.request('GET', path, { token })).body;
	const getMatch = async (id: string, token?: string) =>
		(await get(`/api/matches/${id}`, token)) as IMatch;
	const getEvents = async (id: string, token?: string) =>
		(await get(`/api/matches/${id}/events`, token)) as Event[];

	const getStatus = async (method: string, path: string, body?: unknown, token = GLOBAL) =>
		(await backend.request(method, path, { token, body })).status;

	/** Map names which do not match the pattern of TMapName, some could inject rcon commands. */
	const INVALID_MAP_NAMES = [
		'de_dust2; rcon_password hacked',
		'de_dust2\nrcon_password hacked',
		'de_dust2\rquit',
		'de_dust2"',
		'de dust2',
		'de_dust2/dust2; quit',
		'de_dust2/dust2"',
		'de_dust2/dust2\nquit',
		'de_dust2/',
		'de_dust2/a/b',
		'3070923343/fy pool day',
		'3070923343/fy\tpool_day',
		'',
	];
	const VALID_MAP_NAMES = [
		'de_dust2',
		'de_anubis/Anubis',
		'3070923343/fy_pool_day',
		'de_cbble-v2.1',
	];

	/** Log secrets which do not match the pattern of TLogSecret (the secret is part of a URL). */
	const INVALID_LOG_SECRETS = [
		'secret"; quit',
		'secret\nquit',
		'secret;quit',
		'secret quit',
		'secret/quit',
		'',
	];

	/** Election steps with a fixed map. */
	const getFixedMapSteps = (fixed: string): IMatchCreateDto['electionSteps'] => [
		{ map: { mode: 'FIXED', fixed }, side: { mode: 'KNIFE' } },
	];

	describe('login', () => {
		it('accepts only a valid token', async () => {
			const login = (token?: string) => backend.request('POST', '/api/login', { token });
			assert.equal((await login(GLOBAL)).status, 204);
			assert.equal((await login(TestBackend.TOKEN)).status, 204);
			assert.equal((await login('Bearer wrong')).status, 401);
			assert.equal((await login()).status, 401);
		});

		it('is needed for everything', async () => {
			const { id } = await createMatch();
			const requests = [
				['GET', '/api/matches'],
				['POST', '/api/matches'],
				['GET', `/api/matches/${id}`],
				['GET', `/api/matches/${id}/events`],
				['PATCH', `/api/matches/${id}`],
				['DELETE', `/api/matches/${id}`],
				['PATCH', `/api/matches/${id}/revive`],
				['POST', `/api/matches/${id}/server/rcon`],
				['GET', '/api/gameservers'],
				['POST', '/api/gameservers'],
				['GET', '/api/presets'],
				['POST', '/api/presets'],
				['GET', '/api/debug'],
			] as const;
			for (const [method, path] of requests) {
				assert.equal((await backend.request(method, path)).status, 401, path);
			}
			assert.equal((await getMatch(id)).isLive, true);
		});

		it('allows access to a single match with its own token', async () => {
			const match = await createMatch();
			const otherServer = await FakeRconServer.start(RCON_PASSWORD);
			try {
				const other = await createMatch({
					gameServer: {
						ip: '127.0.0.1',
						port: otherServer.port,
						rconPassword: RCON_PASSWORD,
					},
				});
				const token = `Bearer ${match.tmtSecret}`;
				assert.equal((await getMatch(match.id, token)).id, match.id);
				for (const path of ['', `/${other.id}`, `/${other.id}/events`]) {
					assert.equal(
						await getStatus('GET', `/api/matches${path}`, undefined, token),
						401
					);
				}
			} finally {
				await otherServer.stop();
			}
		});

		it('is needed to create a match', async () => {
			const { tmtSecret } = await createMatch();
			gameServer.commands.length = 0;
			for (const token of [undefined, '', 'Bearer wrong', `Bearer ${tmtSecret}`]) {
				const response = await backend.request('POST', '/api/matches', {
					token,
					body: getCreateDto(),
				});
				assert.equal(response.status, 401, token);
			}
			assert.deepEqual(gameServer.commands, []);
		});

		it('is needed for the log address of the config, but not for the rest', async () => {
			for (const token of [undefined, 'Bearer wrong']) {
				const { body } = await backend.request('GET', '/api/config', { token });
				assert.partialDeepStrictEqual(body, { tmtLogAddress: null, allowAnonymous: false });
			}
			assert.partialDeepStrictEqual(await get('/api/config'), {
				tmtLogAddress: backend.url,
				allowAnonymous: false,
			});
		});

		it('is not needed for the version in the config', async () => {
			const { body } = await backend.request('GET', '/api/config');
			assert.deepEqual(Object.keys(body as object).sort(), [
				'allowAnonymous',
				'tmtCommitSha',
				'tmtImageBuildTimestamp',
				'tmtLogAddress',
				'tmtVersion',
			]);
		});
	});

	describe('debug', () => {
		it('lists the WebSocket connections without internals', async () => {
			const ws = new WebSocket(backend.url.replace('http', 'ws') + '/ws');
			await new Promise((resolve, reject) => {
				ws.onopen = resolve;
				ws.onerror = reject;
			});
			try {
				const debug = (await get('/api/debug')) as IDebugResponse;
				// the rest is part of the config
				assert.deepEqual(Object.keys(debug).sort(), [
					'tmtPort',
					'tmtSayPrefix',
					'tmtStorageFolder',
					'webSockets',
				]);
				assert.equal(debug.webSockets.length, 1);
				const client = getDefined(debug.webSockets[0]);
				assert.deepEqual(Object.keys(client).sort(), [
					'bufferedAmount',
					'connectedAt',
					'forwardedFor',
					'ip',
					'isGlobalAdmin',
					'matchIds',
					'port',
					'userAgent',
				]);
				assert.equal(client.isGlobalAdmin, false);
				assert.deepEqual(client.matchIds, []);
				assert.equal(typeof client.port, 'number');
			} finally {
				ws.close();
			}
		});
	});

	describe('WebSocket', () => {
		it('answers PING with the time of the server, also without a login', async () => {
			const ws = new WebSocket(backend.url.replace('http', 'ws') + '/ws');
			await new Promise((resolve, reject) => {
				ws.onopen = resolve;
				ws.onerror = reject;
			});
			try {
				const ping = async (msgId: number) => {
					const response = new Promise<Message<PingResponse>>((resolve) => {
						ws.onmessage = (msg) => {
							resolve(JSON.parse(String(msg.data)) as Message<PingResponse>);
						};
					});
					ws.send(
						JSON.stringify({
							type: 'REQUEST',
							msgId,
							payload: { request: 'PING' },
						} satisfies Message<PingRequest>)
					);
					const msg = await response;
					assert.equal(msg.type, 'RESPONSE');
					assert.equal(msg.msgId, msgId);
					assert.equal(msg.error, undefined);
					return Date.parse(getDefined(msg.payload).timestamp);
				};
				// the time of the server is mocked, so it can't be compared with the real time
				const timestamp = await ping(7);
				await backend.tick(2000);
				assert.equal(await ping(8), timestamp + 2000);
			} finally {
				ws.close();
			}
		});

		it('closes the connection if a message is too large, but keeps running', async () => {
			const ws = new WebSocket(backend.url.replace('http', 'ws') + '/ws');
			await new Promise((resolve, reject) => {
				ws.onopen = resolve;
				ws.onerror = reject;
			});
			const closeCode = new Promise<number>((resolve) => {
				ws.onclose = (ev) => {
					resolve(ev.code);
				};
			});
			ws.send('x'.repeat(100 * 1024 + 1));
			assert.equal(await closeCode, 1009);
			await get('/api/debug');
		});

		it('only returns the requested matches, without a login only with the correct secret', async () => {
			/** @param token log in before the request */
			const requestMatches = async (
				matches: GetMatchesRequest['matches'],
				token?: string
			) => {
				const ws = new WebSocket(backend.url.replace('http', 'ws') + '/ws');
				await new Promise((resolve, reject) => {
					ws.onopen = resolve;
					ws.onerror = reject;
				});
				const request = async (payload: Payload) => {
					const response = new Promise<Message>((resolve) => {
						ws.onmessage = (ev) => {
							const msg = JSON.parse(String(ev.data)) as Message;
							// there might also be events
							if (msg.type === 'RESPONSE') {
								resolve(msg);
							}
						};
					});
					ws.send(
						JSON.stringify({ type: 'REQUEST', msgId: 1, payload } satisfies Message)
					);
					const { error, payload: responsePayload } = await response;
					assert.equal(error, undefined);
					return responsePayload;
				};
				try {
					if (token) {
						await request({ request: 'AUTH', token });
					}
					const response = await request({ request: 'GET_MATCHES', matches });
					return (response as GetMatchesResponse).matches.map((m) => ({
						id: m.id,
						isLive: m.isLive,
					}));
				} finally {
					ws.close();
				}
			};

			const first = await createMatch();
			assert.equal(await getStatus('DELETE', `/api/matches/${first.id}`), 204);
			const second = await createMatch();
			const stopped = { id: first.id, isLive: false };
			const live = { id: second.id, isLive: true };
			const stoppedEntry = { id: first.id, secret: first.tmtSecret };
			const liveEntry = { id: second.id, secret: second.tmtSecret };
			const unknownEntry = { id: 'unknown', secret: 'unknown' };

			assert.deepEqual(await requestMatches([liveEntry, unknownEntry, liveEntry]), [live]);
			assert.deepEqual(await requestMatches([stoppedEntry, liveEntry]), [stopped, live]);
			assert.deepEqual(
				await requestMatches([
					{ id: first.id },
					{ id: second.id, secret: first.tmtSecret },
				]),
				[]
			);
			assert.deepEqual(await requestMatches([]), []);
			assert.deepEqual(await requestMatches(undefined), []);

			assert.deepEqual(await requestMatches([{ id: first.id }], GLOBAL), [stopped]);
			assert.deepEqual(await requestMatches([], GLOBAL), []);
			// also those of the other tests
			const all = await requestMatches(undefined, GLOBAL);
			assert.deepEqual(
				all.filter((m) => m.id === first.id || m.id === second.id),
				[live, stopped]
			);
		});
	});

	describe('create', () => {
		it('creates a match and connects to the game server', async () => {
			const { id, location } = await createMatch({
				passthrough: 'my-id',
				rconCommands: { init: ['exec init'] },
			});
			assert.equal(location, `/api/matches/${id}`);
			assert.ok(gameServer.commands.includes('exec init'));
			const match = await getMatch(id);
			assert.equal(match.state, 'ELECTION');
			assert.equal(match.passthrough, 'my-id');
			assert.equal(match.teamA.name, 'Alpha');
			assert.equal(match.teamB.name, 'Beta');
			assert.equal(match.isLive, true);
		});

		it('rejects an invalid match', async () => {
			const create = (body: unknown) => getStatus('POST', '/api/matches', body);
			assert.equal(await create({}), 400);
			assert.equal(await create({ ...getCreateDto(), teamA: undefined }), 400);
			assert.equal(await create(getCreateDto({ electionSteps: [] })), 400);
			assert.equal(await create(getCreateDto({ tmtLogAddress: 'invalid' })), 400);
			assert.deepEqual(gameServer.commands, []);
		});

		it('rejects map names which could inject rcon commands or cannot be typed by the players', async () => {
			const create = (body: unknown) => getStatus('POST', '/api/matches', body);
			for (const name of INVALID_MAP_NAMES) {
				assert.equal(await create(getCreateDto({ mapPool: [name] })), 400, name);
				const fixed = getCreateDto({ electionSteps: getFixedMapSteps(name) });
				assert.equal(await create(fixed), 400, name);
			}
			assert.deepEqual(gameServer.commands, []);
		});

		it('explains why a map name is invalid', async () => {
			const name = '3070923343/fy pool day';
			for (const dto of [{ mapPool: [name] }, { electionSteps: getFixedMapSteps(name) }]) {
				const { body } = await backend.request('POST', '/api/matches', {
					token: GLOBAL,
					body: getCreateDto(dto),
				});
				assert.match(JSON.stringify(body), /invalid map name .* without spaces/);
			}
		});

		it('explains why an election step is invalid', async () => {
			const cases: [unknown, string][] = [
				[
					{ map: { mode: 'BAN' } },
					'"map.who" is required for map mode BAN (one of TEAM_A, TEAM_B, TEAM_X, TEAM_Y)',
				],
				[
					{ map: { mode: 'PICK', who: 'TEAM_C' }, side: { mode: 'KNIFE' } },
					'"map.who" must be one of TEAM_A, TEAM_B, TEAM_X, TEAM_Y, not "TEAM_C"',
				],
				[
					{ map: { mode: 'PICK', who: 'TEAM_A' } },
					'"side" is required for map mode PICK, because the map is played (e.g. { "mode": "KNIFE" })',
				],
				[
					{ map: { mode: 'RANDOM_PICK' }, side: { mode: 'KNIF' } },
					'"side.mode" must be one of FIXED, PICK, RANDOM, KNIFE, not "KNIF"',
				],
				[
					{ map: { mode: 'VETO' } },
					'"map.mode" must be one of FIXED, PICK, RANDOM_PICK, AGREE, BAN, RANDOM_BAN, not "VETO"',
				],
				[
					{ map: { mode: 'FIXED' }, side: { mode: 'KNIFE' } },
					'"map.fixed" (the name of the map) is required for map mode FIXED',
				],
				[
					{ map: { mode: 'AGREE' }, side: { mode: 'FIXED', fixed: 'TEAM_A' } },
					'"side.fixed" must be one of TEAM_A_CT, TEAM_A_T, TEAM_B_CT, TEAM_B_T, TEAM_X_CT, TEAM_X_T, TEAM_Y_CT, TEAM_Y_T, not "TEAM_A"',
				],
				[
					{ map: { mode: 'AGREE' }, side: { mode: 'PICK' } },
					'"side.who" is required for side mode PICK (one of TEAM_A, TEAM_B, TEAM_X, TEAM_Y)',
				],
				[
					'BAN',
					'an election step must be an object with "map" (and "side" if the map is played)',
				],
			];
			for (const [step, message] of cases) {
				const { status, body } = await backend.request('POST', '/api/matches', {
					token: GLOBAL,
					body: {
						...getCreateDto(),
						electionSteps: [getCreateDto().electionSteps[0], step],
					},
				});
				assert.equal(status, 400);
				assert.deepEqual((body as IValidateErrorBody).fields, {
					'electionSteps.$1': { message, value: step },
				});
			}
			assert.deepEqual(gameServer.commands, []);
		});

		it('accepts map names with a friendly name', async () => {
			const { id } = await createMatch({ mapPool: VALID_MAP_NAMES });
			const match = await getMatch(id);
			assert.equal(match.mapPool.length, 4);
		});

		it('rejects a game server which is already in use', async () => {
			const { id } = await createMatch();
			const response = await backend.request('POST', '/api/matches', {
				token: GLOBAL,
				body: getCreateDto(),
			});
			assert.deepEqual(
				[response.status, response.body],
				[409, `game server already in use by ${id}`]
			);
		});

		it('rejects a game server which is used by a match that is still starting', async () => {
			// both requests arrive before the first match is connected to the game server
			const responses = await Promise.all(
				[1, 2].map(() =>
					backend.request('POST', '/api/matches', { token: GLOBAL, body: getCreateDto() })
				)
			);
			responses
				.filter((response) => response.status === 201)
				.forEach((response) => createdMatches.push((response.body as IMatch).id));
			assert.deepEqual(responses.map((response) => response.status).sort(), [201, 409]);
		});

		describe('saves the match only if it was created successfully', () => {
			/** Different for each test, so that the matches of the other tests are not found. */
			let passthrough: string;
			let testNumber = 0;

			beforeEach(() => {
				passthrough = `creation-${testNumber++}`;
			});

			const getMatches = async () =>
				(await get(`/api/matches?passthrough=${passthrough}`)) as IMatch[];
			const create = (dto: Partial<IMatchCreateDto> = {}) =>
				backend.request('POST', '/api/matches', {
					token: GLOBAL,
					body: getCreateDto({ passthrough, ...dto }),
				});

			it('is unknown until the creation is finished', async () => {
				let answerAlias: (response: string) => void = () => undefined;
				gameServer.respond = (command) =>
					command === 'alias'
						? new Promise((resolve) => (answerAlias = resolve))
						: `response to ${command}`;
				const creation = create({ rconCommands: { init: ['exec init'] } });
				await waitFor(() => (gameServer.commands.includes('alias') ? true : undefined));
				assert.deepEqual(await getMatches(), []);

				answerAlias('');
				const response = await creation;
				assert.equal(response.status, 201);
				const { id } = response.body as IMatch;
				createdMatches.push(id);
				assert.deepEqual(
					(await getMatches()).map((match) => match.id),
					[id]
				);

				// the events of the creation are not lost
				const events = await getEvents(id);
				const messages = events.flatMap((e) => (e.type === 'LOG' ? e.message : []));
				assert.equal(messages[0], 'Create new match');
				assert.ok(messages.includes('Execute rcon commands (init)'));
				assert.equal(events.at(-1)?.type, 'MATCH_CREATE');
			});

			it('is not saved if the game server is already in use', async () => {
				await createMatch();
				assert.equal((await create()).status, 409);
				assert.deepEqual(await getMatches(), []);
			});

			it('is not saved if the election steps are invalid', async () => {
				assert.equal((await create({ mapPool: [] })).status, 400);
				assert.deepEqual(await getMatches(), []);
			});

			it('is not saved if the game server is not reachable', async () => {
				const { port } = gameServer;
				await gameServer.stop();
				gameServer = await FakeRconServer.start(RCON_PASSWORD);
				const dto = { ip: '127.0.0.1', port, rconPassword: RCON_PASSWORD };
				assert.equal((await create({ gameServer: dto })).status, 500);
				assert.deepEqual(await getMatches(), []);
			});

			it('is not saved if the rcon password is wrong', async () => {
				const dto = { ip: '127.0.0.1', port: gameServer.port, rconPassword: 'wrong' };
				assert.equal((await create({ gameServer: dto })).status, 500);
				assert.deepEqual(await getMatches(), []);
			});

			it('is not saved if the connection is lost at the end of the setup', async () => {
				gameServer.respond = (command) => {
					if (command.startsWith('logaddress_add_http')) {
						gameServer.disconnectClients();
						return null;
					}
					return `response to ${command}`;
				};
				// without a decision of the players the election would be finished right away
				const response = await create({ electionSteps: getFixedMapSteps('de_dust2') });
				assert.deepEqual(
					[response.status, response.body],
					[500, 'Rcon connection lost during setup']
				);
				assert.deepEqual(await getMatches(), []);

				// the election would start now
				await backend.tick(2000);
				assert.deepEqual(await getMatches(), []);

				// the game server can be used again
				gameServer.respond = (command) => `response to ${command}`;
				await createMatch();
			});
		});
	});

	describe('read', () => {
		it('filters the matches', async () => {
			const { id } = await createMatch({ passthrough: 'filter-me' });
			const hasMatch = async (query: string) => {
				const matches = (await get(`/api/matches?${query}`)) as IMatch[];
				return matches.some((match) => match.id === id);
			};
			assert.equal(await hasMatch(''), true);
			assert.equal(await hasMatch('isLive=true&isStopped=false&state=ELECTION'), true);
			assert.equal(await hasMatch('passthrough=other&passthrough=filter-me'), true);
			assert.equal(await hasMatch('isLive=false'), false);
			assert.equal(await hasMatch('isStopped=true'), false);
			assert.equal(await hasMatch('state=FINISHED'), false);
			assert.equal(await hasMatch('passthrough=other'), false);
			assert.equal(await hasMatch('needsAttention=true'), false);
		});

		it('responds with 404 if the match does not exist', async () => {
			const requests = [
				['GET', ''],
				['PATCH', '', {}],
				['DELETE', ''],
				['PATCH', '/revive'],
				['PATCH', '/matchMap/0', {}],
				['POST', '/server/rcon', ['status']],
				['GET', '/server/round_backups'],
			] as const;
			for (const [method, path, body] of requests) {
				const status = await getStatus(method, `/api/matches/unknown${path}`, body);
				assert.equal(status, 404, `${method} ${path}`);
			}
		});
	});

	describe('change', () => {
		it('updates the match', async () => {
			const { id, tmtSecret } = await createMatch();
			const status = await getStatus(
				'PATCH',
				`/api/matches/${id}`,
				{ teamA: { name: 'Gamma' }, passthrough: 'changed' },
				tmtSecret
			);
			assert.equal(status, 204);
			const match = await getMatch(id);
			assert.equal(match.teamA.name, 'Gamma');
			assert.equal(match.teamB.name, 'Beta');
			assert.equal(match.passthrough, 'changed');
			assert.ok(gameServer.commands.includes('mp_teamname_1 "Gamma"'));
		});

		it('rejects a game server which is used by another match', async () => {
			const otherGameServer = await FakeRconServer.start(RCON_PASSWORD);
			try {
				const first = await createMatch();
				const otherDto = {
					ip: '127.0.0.1',
					port: otherGameServer.port,
					rconPassword: RCON_PASSWORD,
				};
				const second = await createMatch({ gameServer: otherDto });
				const path = `/api/matches/${second.id}`;
				const usedDto = getCreateDto().gameServer;

				assert.equal(await getStatus('PATCH', path, { gameServer: usedDto }), 409);
				assert.equal((await getMatch(second.id)).gameServer.port, otherGameServer.port);
				// its own game server is not in use by another match
				assert.equal(await getStatus('PATCH', path, { gameServer: otherDto }), 204);

				// free again as soon as the first match is stopped
				assert.equal(await getStatus('DELETE', `/api/matches/${first.id}`), 204);
				assert.equal(await getStatus('PATCH', path, { gameServer: usedDto }), 204);
				assert.equal((await getMatch(second.id)).gameServer.port, gameServer.port);
			} finally {
				await otherGameServer.stop();
			}
		});

		it('changes the mode', async () => {
			const { id, mode } = await createMatch();
			assert.equal(mode, 'SINGLE');
			const update = (body: unknown) => getStatus('PATCH', `/api/matches/${id}`, body);
			assert.equal(await update({ mode: 'LOOP' }), 204);
			assert.equal((await getMatch(id)).mode, 'LOOP');
			assert.equal(await update({ mode: 'INVALID' }), 400);
			assert.equal((await getMatch(id)).mode, 'LOOP');
			assert.equal(await update({ mode: 'SINGLE' }), 204);
			assert.equal((await getMatch(id)).mode, 'SINGLE');
		});

		it('changes and removes the passthrough', async () => {
			const { id } = await createMatch();
			const update = (body: unknown) => getStatus('PATCH', `/api/matches/${id}`, body);
			assert.equal(await update({ passthrough: 'abc' }), 204);
			assert.equal((await getMatch(id)).passthrough, 'abc');
			assert.equal(await update({ canClinch: false }), 204);
			assert.equal((await getMatch(id)).passthrough, 'abc');
			assert.equal(await update({ passthrough: '' }), 204);
			assert.equal((await getMatch(id)).passthrough, '');
			assert.equal(await update({ passthrough: 'abc' }), 204);
			assert.equal(await update({ passthrough: null }), 204);
			assert.equal((await getMatch(id)).passthrough, null);
		});

		it('removes the webhook url', async () => {
			const { id } = await createMatch();
			const update = (body: unknown) => getStatus('PATCH', `/api/matches/${id}`, body);
			assert.equal(await update({ webhookUrl: 'http://127.0.0.1:9/webhook' }), 204);
			assert.equal((await getMatch(id)).webhookUrl, 'http://127.0.0.1:9/webhook');
			assert.equal(await update({ webhookUrl: null }), 204);
			assert.equal((await getMatch(id)).webhookUrl, null);
		});

		it('rejects invalid values', async () => {
			const { id } = await createMatch();
			const update = (body: unknown) => getStatus('PATCH', `/api/matches/${id}`, body);
			assert.equal(await update({ state: 'INVALID' }), 400);
			assert.equal(await update({ currentMap: 5 }), 400);
			assert.equal(await update({ electionSteps: [] }), 400);
			const { body } = await backend.request('PATCH', `/api/matches/${id}`, {
				token: GLOBAL,
				body: { electionSteps: [{ map: { mode: 'BAN' } }] },
			});
			assert.match(
				(body as IValidateErrorBody).fields['requestBody.electionSteps.$0']?.message ?? '',
				/^"map.who" is required for map mode BAN/
			);
			const match = await getMatch(id);
			assert.equal(match.state, 'ELECTION');
			assert.equal(match.electionSteps.length, 1);
		});

		it('rejects values which could inject rcon commands', async () => {
			const { id, tmtSecret, logSecret } = await createMatch({
				electionSteps: getFixedMapSteps('de_dust2'),
			});
			// the fixed map is elected two seconds after TMT is connected to the game server
			await backend.tick(2000);
			await waitFor(async () =>
				(await getMatch(id)).matchMaps.length > 0 ? true : undefined
			);
			const update = (path: string, body: unknown) =>
				getStatus('PATCH', `/api/matches/${id}${path}`, body, tmtSecret);
			for (const name of INVALID_MAP_NAMES) {
				assert.equal(await update('', { mapPool: [name] }), 400, name);
				assert.equal(
					await update('', { electionSteps: getFixedMapSteps(name) }),
					400,
					name
				);
				assert.equal(await update('/matchMap/0', { name }), 400, name);
			}
			for (const secret of INVALID_LOG_SECRETS) {
				assert.equal(await update('', { logSecret: secret }), 400, secret);
			}
			const loadBackup = (file: string) =>
				getStatus(
					'POST',
					`/api/matches/${id}/server/round_backups/${encodeURIComponent(file)}`,
					undefined,
					tmtSecret
				);
			assert.equal(await loadBackup(`round_backup_${id}_x.txt"; quit; "`), 400);
			assert.equal(await loadBackup('round_backup_otherMatch_x.txt'), 400);
			assert.ok(!gameServer.commands.some((command) => command.includes('quit')));
			const match = await getMatch(id);
			assert.deepEqual(match.mapPool, ['de_dust2', 'de_nuke']);
			assert.deepEqual(match.electionSteps, getFixedMapSteps('de_dust2'));
			assert.equal(match.logSecret, logSecret);
			assert.equal(match.matchMaps[0]?.name, 'de_dust2');
		});

		it('accepts valid map names', async () => {
			const { id } = await createMatch();
			const update = (body: unknown) => getStatus('PATCH', `/api/matches/${id}`, body);
			assert.equal(await update({ mapPool: VALID_MAP_NAMES }), 204);
			assert.equal(
				await update({ electionSteps: getFixedMapSteps('de_anubis/Anubis') }),
				204
			);
			const match = await getMatch(id);
			assert.deepEqual(match.mapPool, VALID_MAP_NAMES);
			assert.deepEqual(match.electionSteps, getFixedMapSteps('de_anubis/Anubis'));
		});

		it('accepts a valid log secret', async () => {
			const { id, tmtSecret } = await createMatch();
			assert.equal(
				await getStatus(
					'PATCH',
					`/api/matches/${id}`,
					{ logSecret: 'new-Secret_1' },
					tmtSecret
				),
				204
			);
			assert.equal((await getMatch(id)).logSecret, 'new-Secret_1');
		});

		it('accepts a restart of a match map, but not during the election', async () => {
			const { id } = await createMatch({
				electionSteps: [
					{ map: { mode: 'FIXED', fixed: 'de_dust2' }, side: { mode: 'KNIFE' } },
					{ map: { mode: 'AGREE' }, side: { mode: 'KNIFE' } },
				],
			});
			// the fixed map is elected two seconds after TMT is connected to the game server
			await backend.tick(2000);
			await waitFor(async () =>
				(await getMatch(id)).matchMaps.length > 0 ? true : undefined
			);
			const status = await getStatus('PATCH', `/api/matches/${id}/matchMap/0`, {
				_restart: true,
			});
			assert.equal(status, 409);
			assert.equal((await getMatch(id)).state, 'ELECTION');
		});

		it('executes rcon commands', async () => {
			const { id } = await createMatch();
			gameServer.respond = (command) => `answer to ${command}`;
			const response = await backend.request('POST', `/api/matches/${id}/server/rcon`, {
				token: GLOBAL,
				body: ['status', 'mp_maxrounds'],
			});
			assert.deepEqual(response.body, ['answer to status', 'answer to mp_maxrounds']);
		});
	});

	describe('stop', () => {
		it('stops the match and starts it again', async () => {
			const { id } = await createMatch({ rconCommands: { end: ['exec end'] } });
			const path = `/api/matches/${id}`;
			assert.equal(await getStatus('PATCH', `${path}/revive`), 409);

			assert.equal(await getStatus('DELETE', path), 204);
			await gameServer.waitForDisconnect();
			assert.equal(
				removeColors(gameServer.commands.at(-1) ?? ''),
				'say [TMT] TMT IS OFFLINE'
			);
			assert.ok(gameServer.commands.includes('exec end'));
			const stopped = await getMatch(id);
			assert.equal(stopped.isStopped, true);
			assert.equal(stopped.isLive, false);
			assert.equal(await getStatus('PATCH', path, { passthrough: 'changed' }), 409);

			assert.equal(await getStatus('PATCH', `${path}/revive`), 204);
			const revived = await getMatch(id);
			assert.equal(revived.isStopped, false);
			assert.equal(revived.isLive, true);
			assert.equal(revived.teamA.name, 'Alpha');
		});
	});

	describe('presets', () => {
		it('explains why an election step is invalid', async () => {
			const data = getCreateDto({ electionSteps: [{ map: { mode: 'BAN' } } as never] });
			const { status, body } = await backend.request('POST', '/api/presets', {
				token: GLOBAL,
				body: { name: 'invalid', data },
			});
			assert.equal(status, 400);
			assert.match(
				(body as IValidateErrorBody).fields['electionSteps.$0']?.message ?? '',
				/^"map.who" is required for map mode BAN/
			);
		});

		it('rejects invalid map names', async () => {
			const response = await backend.request('POST', '/api/presets', {
				token: GLOBAL,
				body: { name: 'valid', data: getCreateDto() },
			});
			assert.equal(response.status, 201);
			const preset = response.body as IPreset;
			try {
				for (const name of INVALID_MAP_NAMES) {
					const invalidData = [
						getCreateDto({ mapPool: [name] }),
						getCreateDto({ electionSteps: getFixedMapSteps(name) }),
					];
					for (const data of invalidData) {
						const create = { name: 'invalid', data };
						assert.equal(await getStatus('POST', '/api/presets', create), 400, name);
						const update = { ...preset, data };
						assert.equal(await getStatus('PUT', '/api/presets', update), 400, name);
					}
				}
				const presets = (await get('/api/presets')) as IPreset[];
				assert.deepEqual(
					presets.filter((p) => p.name === 'invalid'),
					[]
				);
				assert.deepEqual(
					presets.find((p) => p.id === preset.id),
					preset
				);
			} finally {
				await backend.request('DELETE', `/api/presets/${preset.id}`, { token: GLOBAL });
			}
		});
	});

	describe('managed game server', () => {
		const getPath = () => `/api/gameservers/127.0.0.1/${gameServer.port}`;

		// not in beforeEach(): node:test skips the clean up if it fails
		const addGameServer = async () => {
			const body = { ip: '127.0.0.1', port: gameServer.port, rconPassword: RCON_PASSWORD };
			assert.equal(await getStatus('POST', '/api/gameservers', body), 200);
		};

		afterEach(async () => {
			await backend.request('DELETE', getPath(), { token: GLOBAL });
		});

		const getGameServers = async () => (await get('/api/gameservers')) as IManagedGameServer[];

		it('is used for a match until it is stopped', async () => {
			await addGameServer();
			const { id } = await createMatch({ gameServer: null });
			assert.deepEqual(await getGameServers(), [
				{
					ip: '127.0.0.1',
					port: gameServer.port,
					rconPassword: RCON_PASSWORD,
					canBeUsed: true,
					usedBy: id,
				},
			]);
			// there is no other one
			const response = await backend.request('POST', '/api/matches', {
				token: GLOBAL,
				body: getCreateDto({ gameServer: null }),
			});
			assert.deepEqual(
				[response.status, response.body],
				[409, 'no free game server available']
			);

			assert.equal(await getStatus('DELETE', `/api/matches/${id}`), 204);
			assert.equal((await getGameServers())[0]?.usedBy, null);

			assert.equal(await getStatus('DELETE', getPath()), 204);
			assert.deepEqual(await getGameServers(), []);
		});

		it('is not used if it is disabled', async () => {
			await addGameServer();
			const body = { ip: '127.0.0.1', port: gameServer.port, canBeUsed: false };
			assert.equal(await getStatus('PATCH', getPath(), { ...body, port: 1 }), 400);
			assert.equal(await getStatus('PATCH', getPath(), body), 200);
			assert.equal((await getGameServers())[0]?.canBeUsed, false);
			const dto = getCreateDto({ gameServer: null });
			assert.equal(await getStatus('POST', '/api/matches', dto), 409);
		});

		it('is not used, but not disabled either, if a match uses its address', async () => {
			await addGameServer();
			// a match with the address of the managed game server as its own game server
			await createMatch();
			const response = await backend.request('POST', '/api/matches', {
				token: GLOBAL,
				body: getCreateDto({ gameServer: null }),
			});
			assert.deepEqual(
				[response.status, response.body],
				[409, 'no free game server available']
			);
			const [managedGameServer] = await getGameServers();
			assert.deepEqual(
				[managedGameServer?.canBeUsed, managedGameServer?.usedBy],
				[true, null]
			);
		});

		it('is disabled and not reserved any more if the match cannot be created', async () => {
			await addGameServer();
			// the login fails
			const body = { ip: '127.0.0.1', port: gameServer.port, rconPassword: 'wrong' };
			assert.equal(await getStatus('PATCH', getPath(), body), 200);
			const dto = getCreateDto({ gameServer: null });
			assert.equal(await getStatus('POST', '/api/matches', dto), 500);
			const [managedGameServer] = await getGameServers();
			assert.deepEqual(
				[managedGameServer?.canBeUsed, managedGameServer?.usedBy],
				[false, null]
			);
		});

		it('is free again if TMT was killed while creating a match', async () => {
			await addGameServer();
			gameServer.answerLogin = false;
			const login = gameServer.waitForLogin();
			const creation = backend
				.request('POST', '/api/matches', {
					token: GLOBAL,
					body: getCreateDto({ gameServer: null, passthrough: 'killed' }),
				})
				.catch(() => 'killed');
			await login;
			assert.notEqual((await getGameServers())[0]?.usedBy, null);

			await backend.kill();
			assert.equal(await creation, 'killed');
			backend = await TestBackend.start(backend.storageFolder);

			// done right after the start
			await waitFor(async () =>
				(await getGameServers())[0]?.usedBy === null ? true : undefined
			);
			assert.equal((await getGameServers())[0]?.canBeUsed, true);
			assert.deepEqual(await get('/api/matches?passthrough=killed'), []);
		});

		it('is still reserved for its match after a restart of TMT', async () => {
			await addGameServer();
			const { id } = await createMatch({ gameServer: null });
			await backend.stop();
			backend = await TestBackend.start(backend.storageFolder);
			await waitFor(async () => ((await getMatch(id)).isLive ? true : undefined));
			assert.equal((await getGameServers())[0]?.usedBy, id);
		});

		it('reveals its rcon password when creating a match with a global token', async () => {
			await addGameServer();
			const match = await createMatch({ gameServer: null });
			assert.equal(match.gameServer.rconPassword, RCON_PASSWORD);
		});

		it('does not reveal its rcon password with the token of the match', async () => {
			await addGameServer();
			const { id, tmtSecret } = await createMatch({ gameServer: null });
			assert.equal((await getMatch(id, tmtSecret)).gameServer.rconPassword, '');
			assert.equal((await getMatch(id)).gameServer.rconPassword, RCON_PASSWORD);

			const events = await getEvents(id, tmtSecret);
			assert.ok(events.length > 0);
			assert.ok(!JSON.stringify(events).includes(RCON_PASSWORD));

			// also not with the help of the game server
			const rcon = `/api/matches/${id}/server/rcon`;
			assert.equal(await getStatus('POST', rcon, ['rcon_password'], tmtSecret), 403);
			const update = { rconCommands: { end: ['RCON_PASSWORD new'] } };
			assert.equal(await getStatus('PATCH', `/api/matches/${id}`, update, tmtSecret), 403);
			assert.ok(!gameServer.commands.includes('rcon_password'));
		});
	});

	describe('log of the game server', () => {
		const say = (message: string) =>
			`01/01/2026 - 00:00:00.000 - "Alice<2><[U:1:12345]><CT>" say "${message}"\n`;

		/** The address the game server was told to send its log to. */
		const getLogAddress = () => {
			const command = gameServer.commands.find((c) => c.startsWith('logaddress_add_http'));
			return command?.split('"')[1] ?? '';
		};

		const sendLog = async (address: string, body: string) =>
			(await backend.request('POST', address, { body })).status;

		it('is processed', async () => {
			const { id } = await createMatch();
			const address = getLogAddress();
			assert.ok(address.startsWith(`${backend.url}/api/matches/${id}/server/log/`));
			// ignored for two seconds, because the game server sends a lot of old lines first
			await backend.tick(1000);
			assert.equal(await sendLog(address, say('too early')), 200);
			assert.equal((await getMatch(id)).parseIncomingLogs, false);
			await backend.tick(1000);
			assert.equal((await getMatch(id)).parseIncomingLogs, true);

			assert.equal(await sendLog(address, say('hello') + say('.version')), 200);
			const answer = await waitFor(() =>
				gameServer.commands.find((command) => command.includes('TMT: version'))
			);
			assert.ok(answer.startsWith('say '));

			const events = await getEvents(id);
			assert.deepEqual(
				events.flatMap((event) => (event.type === 'CHAT' ? event.message : [])),
				['hello', '.version']
			);
			const { players } = await getMatch(id);
			assert.deepEqual(
				players.map((player) => [player.name, player.steamId64]),
				[['Alice', '76561197960278073']]
			);
		});

		it('is rejected with a wrong secret or if the match is stopped', async () => {
			const { id } = await createMatch();
			const address = getLogAddress();
			// 410 tells the game server to stop sending
			assert.equal(await sendLog(`/api/matches/${id}/server/log/wrong`, say('hi')), 410);
			assert.equal(await sendLog('/api/matches/unknown/server/log/wrong', say('hi')), 410);
			assert.equal(await sendLog(address, say('hi')), 200);
			assert.equal(await getStatus('DELETE', `/api/matches/${id}`), 204);
			assert.equal(await sendLog(address, say('hi')), 410);
		});

		it('is not read with a wrong secret or if it is sent to another address', async (t) => {
			const { id } = await createMatch();
			/** Sends only the first part of the body, so there is no response if TMT waits for the rest. */
			const sendIncomplete = async (address: string) => {
				const req = http.request(backend.url + address, {
					method: 'POST',
					headers: { 'Content-Type': 'text/plain' },
				});
				req.on('error', () => undefined);
				t.after(() => req.destroy());
				const response = once(req, 'response') as Promise<[IncomingMessage]>;
				req.write(say('hi'));
				return (await response)[0].statusCode;
			};
			assert.equal(await sendIncomplete(`/api/matches/${id}/server/log/wrong`), 410);
			assert.equal(await sendIncomplete('/api/login'), 401);
		});

		it('is ignored if it is too large', async () => {
			const { id } = await createMatch();
			const address = getLogAddress();
			await backend.tick(2000);
			const tooLarge = say('too large') + 'x'.repeat(10 * 1024 * 1024);
			// everything else than 200 tells the game server to send the same data again
			assert.equal(await sendLog(address, tooLarge), 200);
			assert.equal(await sendLog(address, say('hello')), 200);

			const events = await waitFor(async () => {
				const events = await getEvents(id);
				return events.some((event) => event.type === 'CHAT') ? events : undefined;
			});
			assert.deepEqual(
				events.flatMap((event) => (event.type === 'CHAT' ? event.message : [])),
				['hello']
			);
			assert.ok(
				events.some(
					(event) =>
						event.type === 'LOG' && event.message.includes('request is too large')
				)
			);
		});
	});
});
