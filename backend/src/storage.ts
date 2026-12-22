import * as fs from 'fs';
import * as path from 'path';
import { getEnv } from './env';

// The files are small and only written rarely (e.g. when a preset is changed), so synchronous
// file operations block TMT only very shortly. They are also always finished in the order of
// the calls, so an older content can never replace a newer one.

export const STORAGE_FOLDER = getEnv('TMT_STORAGE_FOLDER') ?? 'storage';

export const setup = () => {
	fs.mkdirSync(STORAGE_FOLDER, {
		recursive: true,
	});
};

/**
 * Writes the file atomically: first to a temporary file which then replaces the file.
 * So the file is never cut off, even if TMT is killed or crashes while writing it.
 */
export const write = (fileName: string, content: unknown) => {
	const fullPath = path.join(STORAGE_FOLDER, fileName);
	const tempPath = `${fullPath}.tmp`;
	try {
		fs.writeFileSync(tempPath, JSON.stringify(content, null, 4));
		fs.renameSync(tempPath, fullPath);
	} catch (err) {
		fs.rmSync(tempPath, { force: true });
		throw err;
	}
};

interface IRead {
	<T>(fileName: string, fallback: T): T;
	<T>(fileName: string, fallback?: T): T | undefined;
}
export const read: IRead = <T>(fileName: string, fallback?: T) => {
	try {
		const fullPath = path.join(STORAGE_FOLDER, fileName);
		if (!fs.existsSync(fullPath) && fallback) {
			write(fileName, fallback);
		}
		const content = fs.readFileSync(fullPath, { encoding: 'utf-8' });
		return JSON.parse(content) as T;
	} catch (err) {
		console.warn(`Error storage read ${fileName}: ${String(err)}. Use fallback.`);
		return fallback;
	}
};
