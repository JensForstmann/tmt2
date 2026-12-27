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
