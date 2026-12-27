/**
 * Builds the demo: the frontend together with the backend and simulated game servers, only static
 * files. See demo/README.md.
 */
import { copyFileSync } from 'node:fs';
import path from 'node:path';
import { defineConfig, mergeConfig, normalizePath, Plugin } from 'vite';
import baseConfig from './vite.config.mts';

const DEMO_DIR = path.join(import.meta.dirname, 'demo');
const BACKEND_DIR = path.join(import.meta.dirname, '../backend/src');
const COMMON_DIR = path.join(import.meta.dirname, '../common');
const OUT_DIR = path.join(DEMO_DIR, 'dist');

const inDemo = (file: string) => normalizePath(path.join(DEMO_DIR, file));
const inBackend = (file: string) => normalizePath(path.join(BACKEND_DIR, file));

/** Files of the backend which need Node.js, and what is used instead of them. */
const REPLACED_FILES: Record<string, string> = {
	[inBackend('config.ts')]: inDemo('shims/config.ts'),
	[inBackend('database.ts')]: inDemo('shims/database.ts'),
	[inBackend('debugLog.ts')]: inDemo('shims/debugLog.ts'),
	[inBackend('storage.ts')]: inDemo('shims/storage.ts'),
	[inBackend('rcon-client/index.ts')]: inDemo('shims/rconClient.ts'),
};
const REPLACED_PACKAGES: Record<string, string> = {
	'better-sqlite3': inDemo('shims/betterSqlite3.ts'),
	express: inDemo('shims/express.ts'),
	'node:fs': inDemo('shims/fs.ts'),
	'node:path': inDemo('shims/path.ts'),
	'util/types': inDemo('shims/utilTypes.ts'),
	ws: inDemo('shims/ws.ts'),
};

const CLOCK_IMPORTS = [
	'Date',
	'setTimeout',
	'setImmediate',
	'setInterval',
	'clearTimeout',
	'clearInterval',
	'console',
];

const backendInBrowser = (): Plugin => ({
	name: 'tmt-demo-backend',
	enforce: 'pre',
	async resolveId(source, importer) {
		if (!importer || !normalizePath(importer).startsWith(inBackend(''))) {
			return null;
		}
		if (REPLACED_PACKAGES[source]) {
			return REPLACED_PACKAGES[source];
		}
		const resolved = await this.resolve(source, importer, { skipSelf: true });
		return (resolved && REPLACED_FILES[normalizePath(resolved.id)]) ?? resolved;
	},
	transform(code, id) {
		const isBackend = id.startsWith(inBackend(''));
		if (!isBackend && id !== normalizePath(path.join(COMMON_DIR, 'sleep.ts'))) {
			return null;
		}
		// on the first line, so the line numbers stay the same
		const clock = `import { ${CLOCK_IMPORTS.join(', ')} } from ${JSON.stringify(inDemo('clock.ts'))};`;
		const fileName = `const __filename = ${JSON.stringify(path.basename(id))};`;
		return { code: `${clock}${isBackend ? fileName : ''}${code}`, map: null };
	},
});

const demoPage = (): Plugin => ({
	name: 'tmt-demo-page',
	transformIndexHtml: {
		order: 'pre',
		handler: (html) => html.replace('/src/index.tsx', '/demo/main.tsx'),
	},
	writeBundle() {
		// GitHub Pages shows this page for unknown paths, e.g. /matches/123
		copyFileSync(path.join(OUT_DIR, 'index.html'), path.join(OUT_DIR, '404.html'));
	},
});

export default mergeConfig(
	baseConfig,
	defineConfig({
		/** Path of the demo on the web server, e.g. /tmt2/ for https://<user>.github.io/tmt2/ */
		base: process.env['TMT_DEMO_BASE'] ?? '/',
		plugins: [backendInBrowser(), demoPage()],
		// the metadata would import all types used by the controllers, e.g. the whole Express package
		oxc: { decorator: { legacy: true, emitDecoratorMetadata: false } },
		define: {
			'process.env': '{}',
			__DEMO_BUILD__: JSON.stringify({
				version: process.env['TMT_VERSION'] || null,
				commitSha: process.env['TMT_COMMIT_SHA'] || null,
				timestamp: new Date().toISOString(),
			}),
		},
		build: {
			outDir: OUT_DIR,
			emptyOutDir: true,
		},
	})
);
