import { IManagedGameServerCreateDto } from '../../common';
import { TestBackend } from '../../backend/test/testBackend';
import { collectProblems, expect, logIn, test } from './fixtures';
import { GameServer } from './gameServer';

const PHONE = { width: 390, height: 844 };

test('login', async ({ page, tmt, problems }) => {
	await page.goto(`${tmt.url}/login`);
	const token = page.getByLabel('Password/Token');
	await token.fill('wrong');
	await token.press('Enter');
	await expect(page.getByText('Login failed')).toBeVisible();
	// the browser reports the response of the backend
	expect(problems.splice(0)).toEqual([expect.stringContaining('401')]);

	await token.fill(TestBackend.TOKEN);
	await page.getByRole('button', { name: 'Login' }).click();
	await expect(page).toHaveURL(`${tmt.url}/`);
	await expect(page.getByRole('link', { name: 'Game Servers' })).toBeVisible();
	await page.reload();
	await expect(page.getByRole('link', { name: 'Game Servers' })).toBeVisible();
});

for (const { locale, title } of [
	{ locale: 'en', title: 'Matches' },
	{ locale: 'de', title: 'Matches' },
	{ locale: 'fr', title: 'Matchs' },
]) {
	test(`all pages open without errors (${locale})`, async ({ page, tmt, gameServer }) => {
		await tmt.api('POST', '/gameservers', {
			...gameServer.address,
			canBeUsed: true,
		} satisfies IManagedGameServerCreateDto);
		const { id } = await tmt.createLiveMatch(gameServer);
		await logIn(page);
		await page.addInitScript((value) => {
			localStorage.setItem('TMT_locale', value);
		}, locale);

		for (const path of [
			'/',
			'/matches?filter=all',
			'/matches/create',
			`/matches/${id}`,
			`/matches/${id}/edit`,
			`/matches/${id}/maps/0/edit`,
			'/gameservers',
			`/gameservers/127.0.0.1:${gameServer.address.port}`,
			'/about',
			'/login',
			'/does-not-exist',
		]) {
			await test.step(path, async () => {
				await page.setViewportSize({ width: 1300, height: 900 });
				await page.goto(tmt.url + path);
				await expect(page.locator('html')).toHaveAttribute('lang', locale);
				await expect(
					page.getByRole('navigation').getByRole('link', { name: title, exact: true })
				).toBeVisible();
				await expect(page.getByRole('main')).not.toBeEmpty();
				await expect(page.locator('.loading')).toHaveCount(0);

				await page.setViewportSize(PHONE);
				await expect
					.poll(() => page.evaluate(() => document.documentElement.scrollWidth))
					.toBeLessThanOrEqual(PHONE.width);
			});
		}
	});
}

test('create a match', async ({ page, tmt, gameServer }) => {
	const { ip, port, rconPassword } = gameServer.address;
	await logIn(page);
	await page.goto(tmt.url);
	await page.getByRole('link', { name: 'Create new Match' }).first().click();
	await page.getByLabel('Team A Name').fill('Lag Legends');
	await page.getByLabel('Team B Name').fill('Null Pointers');
	await page.getByLabel('Use Own Game Server').check();
	await page.getByLabel('IP', { exact: true }).fill(ip);
	await page.getByLabel('Port', { exact: true }).fill(port.toString());
	await page.getByLabel('RCON Password').fill(rconPassword);
	await page.getByRole('button', { name: 'Create Match' }).click();

	await expect(page.getByRole('heading', { name: 'Lag Legends' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Null Pointers' })).toBeVisible();
	await expect
		.poll(() => gameServer.commands)
		.toContain('hostname Match: Lag Legends - Null Pointers');
	await page.getByRole('link', { name: 'Matches', exact: true }).click();
	await expect(page.getByRole('row').filter({ hasText: 'Lag Legends' })).toBeVisible();
});

test('live updates and chat', async ({ page, tmt, gameServer }) => {
	const { id } = await tmt.createLiveMatch(gameServer);
	await logIn(page);
	await page.goto(`${tmt.url}/matches/${id}`);
	const header = page.getByRole('main').getByText('de_dust2 0:0');
	await expect(header).toBeVisible();

	await gameServer.log(
		'"Alice<2><[U:1:12345]><CT>" say "hello from the server"',
		'Team "CT" triggered "SFUI_Notice_CTs_Win" (CT "1") (T "0")',
		'World triggered "Round_End"'
	);
	const chat = page.getByRole('log', { name: 'Chat' });
	await expect(chat).toContainText('hello from the server');
	await expect(page.getByRole('main').getByText('de_dust2 1:0')).toBeVisible();

	const message = page.getByLabel('Send chat message...');
	await message.fill('hello from the web');
	await message.press('Enter');
	await expect(message).toHaveValue('');
	expect(gameServer.commands).toContain('say hello from the web');
});

test('share a match', async ({ page, browser, tmt, gameServer }) => {
	const shared = await tmt.createLiveMatch(gameServer);
	const otherGameServer = await GameServer.start();
	const other = await tmt.createLiveMatch(otherGameServer, { teamA: { name: 'Gamma' } });
	await logIn(page);
	await page.goto(`${tmt.url}/matches/${shared.id}`);
	await page.getByRole('main').getByRole('button', { name: 'Actions' }).first().click();
	await page.getByRole('button', { name: 'Share Match With Token' }).click();
	const link = await page.getByLabel('Link', { exact: true }).inputValue();

	// another browser without a login
	const context = await browser.newContext();
	const visitor = await context.newPage();
	const problems = collectProblems(visitor);
	await visitor.goto(link);
	await expect(visitor.getByRole('heading', { name: 'Alpha' })).toBeVisible();
	await expect(visitor.getByRole('link', { name: 'Game Servers' })).toHaveCount(0);

	// only this match
	await visitor.getByRole('link', { name: 'Matches', exact: true }).click();
	await expect(visitor.getByRole('row').filter({ hasText: 'Alpha' })).toHaveCount(1);
	await expect(visitor.getByRole('row').filter({ hasText: 'Gamma' })).toHaveCount(0);
	for (const search of ['', '?secret=wrong']) {
		await visitor.goto(`${tmt.url}/matches/${other.id}${search}`);
		await expect(visitor.getByText('The match was not found')).toBeVisible();
	}
	expect(problems).toEqual([]);
	await context.close();
	await otherGameServer.stop();
});

test('reconnect after a restart of TMT', async ({ page, ownTmt: tmt, gameServer, problems }) => {
	const { id } = await tmt.createLiveMatch(gameServer);
	await logIn(page);
	await page.goto(`${tmt.url}/matches/${id}`);
	await expect(page.getByRole('heading', { name: 'Alpha' })).toBeVisible();

	await tmt.stop();
	await expect(page.getByRole('alert')).toContainText('TMT is restarting');
	await tmt.restart();
	await tmt.tickUntil(async () => (await tmt.getMatch(id)).isLive);
	await tmt.api('PATCH', `/matches/${id}`, { teamA: { name: 'Gamma' } });

	await expect(page.getByRole('heading', { name: 'Gamma' })).toBeVisible();
	await expect(page.getByRole('alert')).toHaveCount(0);
	// failed attempts to connect are expected
	expect(problems.splice(0).filter((x) => !x.includes('WebSocket'))).toEqual([]);
});
