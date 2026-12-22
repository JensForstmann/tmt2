import { existsSync, readFileSync } from 'fs';
import path from 'path';
import { getBooleanEnv, getEnv } from './env';
import { checkAndNormalizeLogAddress } from './logAddress';

export const TMT_LOG_ADDRESS: string | null = (() => {
	if (!process.env['TMT_LOG_ADDRESS']) {
		console.warn('Environment variable TMT_LOG_ADDRESS is not set');
		console.warn('Every match must be init with tmtLogAddress');
		return null;
	}
	const addr = checkAndNormalizeLogAddress(process.env['TMT_LOG_ADDRESS']);
	if (!addr) {
		throw new Error('invalid environment variable: TMT_LOG_ADDRESS');
	}
	return addr;
})();

/** Whether matches can be created and public presets can be read without an access token. */
export const TMT_ALLOW_ANONYMOUS: boolean = (() => {
	const allowAnonymous = getBooleanEnv('TMT_ALLOW_ANONYMOUS') ?? false;
	if (allowAnonymous) {
		console.warn('Anonymous access is allowed (TMT_ALLOW_ANONYMOUS)');
		console.warn(
			'Everybody who can reach TMT can create matches, also on managed game servers'
		);
	}
	return allowAnonymous;
})();

/** Whether the logs of the game servers and the match messages are written into files (see debugLog.ts). */
export const TMT_DEBUG_LOG: boolean = getBooleanEnv('TMT_DEBUG_LOG') ?? false;

export const APP_DIR = (() => {
	if (__dirname.endsWith(path.join('/backend/dist/backend/src'))) {
		// in production: __dirname = /app/backend/dist/backend/src
		return path.join(__dirname, '../../../..');
	}
	if (__dirname.endsWith(path.join('/backend/src'))) {
		// in development: __dirname = /app/backend/src
		return path.join(__dirname, '../..');
	}
	console.error(`__dirname is ${__dirname}`);
	throw new Error('Could not determine APP_DIR');
})();

export const FRONTEND_DIR = path.join(APP_DIR, '/frontend/dist');

export const PORT = getEnv('TMT_PORT') ?? 8080;
export const VERSION = getEnv('TMT_VERSION') ?? null;
export const COMMIT_SHA = getEnv('TMT_COMMIT_SHA') ?? null;
export const IMAGE_BUILD_TIMESTAMP = (() => {
	const file = path.join(APP_DIR, '.TMT_IMAGE_BUILD_TIMESTAMP');
	if (existsSync(file)) {
		return readFileSync(file).toString().trim();
	}
	return null;
})();
