import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { IMatch, IMatchCreateDto, IPreset } from '../../common';
import { FakeRconServer } from './fakeRconServer';
import { TestBackend } from './testBackend';

const RCON_PASSWORD = 'secret';
const GLOBAL = `Bearer ${TestBackend.TOKEN}`;

const startBackend = (value: string) =>
	TestBackend.start(undefined, { TMT_ALLOW_ANONYMOUS: value });

describe('TMT_ALLOW_ANONYMOUS', () => {
	it('is false if it is empty', async () => {
		const backend = await startBackend('');
		try {
			assert.equal((await backend.request('GET', '/api/presets')).status, 401);
		} finally {
			await backend.stop();
		}
	});

	it('prevents the start if it is neither true nor false', async () => {
		await assert.rejects(
			startBackend('yes'),
			/invalid environment variable: TMT_ALLOW_ANONYMOUS/
		);
	});
});

describe('HTTP API with anonymous access', () => {
	let backend: TestBackend;
	let gameServer: FakeRconServer;

	before(async () => {
		backend = await startBackend('true');
	});

	after(async () => {
		await backend.stop();
	});

	beforeEach(async () => {
		gameServer = await FakeRconServer.start(RCON_PASSWORD);
	});

	afterEach(async () => {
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

	const create = (dto?: Partial<IMatchCreateDto>, token?: string) =>
		backend.request('POST', '/api/matches', { token, body: getCreateDto(dto) });

	const stopMatch = async ({ id, tmtSecret }: IMatch) => {
		const response = await backend.request('DELETE', `/api/matches/${id}`, {
			token: tmtSecret,
		});
		assert.equal(response.status, 204);
	};

	it('allows to create a match and to manage it with its own token', async () => {
		const response = await create();
		assert.equal(response.status, 201);
		const match = response.body as IMatch;
		assert.equal((await backend.request('GET', `/api/matches/${match.id}`)).status, 401);
		await stopMatch(match);
	});

	it('rejects a wrong token', async () => {
		assert.equal((await create({}, 'Bearer wrong')).status, 401);
		const presets = await backend.request('GET', '/api/presets', { token: 'Bearer wrong' });
		assert.equal(presets.status, 401);
	});

	it('still needs a token for everything else', async () => {
		const requests = [
			['GET', '/api/matches'],
			['GET', '/api/gameservers'],
			['POST', '/api/gameservers'],
			['POST', '/api/presets'],
			['GET', '/api/debug'],
		] as const;
		for (const [method, path] of requests) {
			assert.equal((await backend.request(method, path)).status, 401, path);
		}
	});

	it('includes the log address in the config', async () => {
		const { body } = await backend.request('GET', '/api/config');
		assert.partialDeepStrictEqual(body, { tmtLogAddress: backend.url, allowAnonymous: true });
	});

	it('does not reveal the rcon password of a managed game server', async () => {
		const path = `/api/gameservers/127.0.0.1/${gameServer.port}`;
		const added = await backend.request('POST', '/api/gameservers', {
			token: GLOBAL,
			body: { ip: '127.0.0.1', port: gameServer.port, rconPassword: RCON_PASSWORD },
		});
		assert.equal(added.status, 200);
		try {
			const rconCommands = { init: ['rcon_password new'] };
			assert.equal((await create({ gameServer: null, rconCommands })).status, 403);

			const response = await create({ gameServer: null });
			assert.equal(response.status, 201);
			assert.ok(!JSON.stringify(response.body).includes(RCON_PASSWORD));
			await stopMatch(response.body as IMatch);
		} finally {
			await backend.request('DELETE', path, { token: GLOBAL });
		}
	});

	it('returns only public presets without a token', async () => {
		const createPreset = async (isPublic?: boolean) => {
			const response = await backend.request('POST', '/api/presets', {
				token: GLOBAL,
				body: { name: `public: ${String(isPublic)}`, isPublic, data: getCreateDto() },
			});
			assert.equal(response.status, 201);
			return response.body as IPreset;
		};
		const getPresetIds = async (token?: string) => {
			const response = await backend.request('GET', '/api/presets', { token });
			return (response.body as IPreset[]).map((preset) => preset.id);
		};
		const publicPreset = await createPreset(true);
		const privatePreset = await createPreset(false);
		const defaultPreset = await createPreset();
		assert.deepEqual(
			[publicPreset.isPublic, privatePreset.isPublic, defaultPreset.isPublic],
			[true, false, false]
		);
		const forEverybody = await getPresetIds();
		assert.ok(forEverybody.includes(publicPreset.id));
		assert.ok(!forEverybody.includes(privatePreset.id));
		assert.ok(!forEverybody.includes(defaultPreset.id));
		const forLoggedIn = await getPresetIds(GLOBAL);
		for (const preset of [publicPreset, privatePreset, defaultPreset]) {
			assert.ok(forLoggedIn.includes(preset.id));
		}
	});
});
