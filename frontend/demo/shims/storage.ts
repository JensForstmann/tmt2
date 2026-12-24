/** Replaces backend/src/storage.ts: the "files" are kept in memory (and saved with the snapshot). */

export const STORAGE_FOLDER = 'browser';
export const DEMO_TOKEN = 'demo';

let files: Record<string, string> = {};

const reset = () => {
	files = {
		'access_tokens.json': JSON.stringify({ [DEMO_TOKEN]: { comment: 'demo' } }),
	};
};
reset();

export const setup = () => undefined;

export const write = (fileName: string, content: unknown) => {
	files[fileName] = JSON.stringify(content);
};

export const read = <T>(fileName: string, fallback?: T): T | undefined => {
	const content = files[fileName];
	return content === undefined ? fallback : (JSON.parse(content) as T);
};

export const exportFiles = () => ({ ...files });
export const importFiles = (imported: Record<string, string>) => {
	files = { ...imported };
};
