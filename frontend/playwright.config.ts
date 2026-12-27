import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

/** Used if installed, so that Playwright doesn't have to download its own browser. */
const INSTALLED_BROWSERS = [
	'/usr/bin/google-chrome',
	'/usr/bin/chromium',
	'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

const DEMO_PORT = 4180;

const isCi = !!process.env['CI'];

export default defineConfig({
	testDir: './e2e',
	timeout: 30_000,
	fullyParallel: true,
	forbidOnly: isCi,
	retries: isCi ? 1 : 0,
	workers: isCi ? 2 : 4,
	reporter: isCi ? [['list'], ['github']] : 'list',
	use: {
		...devices['Desktop Chrome'],
		launchOptions: { executablePath: INSTALLED_BROWSERS.find((file) => existsSync(file)) },
		trace: 'retain-on-failure',
	},
	projects: [
		// every test process starts its own backend, see fixtures.ts
		{ name: 'tmt', testMatch: 'tmt.spec.ts' },
		{
			name: 'demo',
			testMatch: 'demo.spec.ts',
			use: { baseURL: `http://127.0.0.1:${DEMO_PORT}` },
		},
	],
	webServer: {
		command: `npx vite preview -c vite.demo.config.mts --host 127.0.0.1 --port ${DEMO_PORT} --strictPort`,
		url: `http://127.0.0.1:${DEMO_PORT}`,
		reuseExistingServer: false,
	},
});
