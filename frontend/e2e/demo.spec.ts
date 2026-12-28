import { expect, test } from '@playwright/test';
import { collectProblems } from './fixtures';

test('the demo shows live matches', async ({ page }) => {
	const problems = collectProblems(page);
	await page.goto('/');
	const details = page.getByRole('link', { name: 'Details' });
	await expect(details.first()).toBeVisible();
	await details.first().click();
	// the matches are played in fast motion before the page is shown, so there is something to see
	await expect(page.getByRole('log', { name: 'Logs' })).toContainText('Setup finished');
	await expect(page.getByRole('main').getByText('Online').first()).toBeVisible();
	expect(problems).toEqual([]);
});

test('the chat of the game console only follows new lines at the bottom', async ({ page }) => {
	const problems = collectProblems(page);
	await page.goto('/');
	await page.getByRole('button', { name: 'Open game console' }).click();
	const chat = page.getByRole('log', { name: 'Game chat' });
	const newMessages = page.getByRole('button', { name: 'New messages' });
	const getScrollTop = () => chat.evaluate((element) => element.scrollTop);
	const getDistanceToBottom = () =>
		chat.evaluate((e) => Math.round(e.scrollHeight - e.scrollTop - e.clientHeight));
	const scrollToTop = async () => {
		await expect.poll(getScrollTop).toBeGreaterThan(0);
		await chat.evaluate((element) => {
			element.scrollTop = 0;
		});
	};

	await scrollToTop();
	// faster than waiting for the next kill or chat message
	await page.getByRole('button', { name: 'Skip round' }).click();
	await expect(newMessages).toBeVisible({ timeout: 20_000 });
	expect(await getScrollTop()).toBe(0);
	await newMessages.click();
	await expect(newMessages).toBeHidden();
	expect(await getDistanceToBottom()).toBeLessThan(5);

	await scrollToTop();
	await page.getByRole('textbox', { name: 'Message' }).fill('hello');
	await page.getByRole('button', { name: 'Say', exact: true }).click();
	await expect(chat).toContainText('hello');
	await expect.poll(getDistanceToBottom).toBeLessThan(5);
	await expect(newMessages).toBeHidden();
	expect(problems).toEqual([]);
});
