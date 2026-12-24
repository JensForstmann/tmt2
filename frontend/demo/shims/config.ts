/** Replaces backend/src/config.ts, which reads environment variables and files. */

declare const __DEMO_BUILD__: {
	version: string | null;
	commitSha: string | null;
	timestamp: string;
};

export const TMT_LOG_ADDRESS: string | null = 'http://172.16.0.10:8080';
export const TMT_ALLOW_ANONYMOUS = true as boolean;
export const TMT_DEBUG_LOG = false as boolean;
export const PORT = 8080;
export const VERSION = __DEMO_BUILD__.version;
export const COMMIT_SHA = __DEMO_BUILD__.commitSha;
export const IMAGE_BUILD_TIMESTAMP: string | null = __DEMO_BUILD__.timestamp;
