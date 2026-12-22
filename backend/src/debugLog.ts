import * as fs from 'fs';
import * as path from 'path';
import { COMMIT_SHA, IMAGE_BUILD_TIMESTAMP, TMT_DEBUG_LOG, VERSION } from './config';
import { STORAGE_FOLDER } from './storage';

// Writes everything the game server of a match sends to TMT, and the messages of the match, into one
// file per match: <TMT_STORAGE_FOLDER>/debug-logs/<match id>.log
// Only if TMT_DEBUG_LOG is true. For troubleshooting, tests and development.
//
// Every line starts with the time TMT received or wrote it and a prefix of 5 characters, so the text
// always starts in column 31:
// 2026-12-22T19:48:11.749Z GAME  12/22/2026 - 19:48:11.721 - "Console<0>" say "[TMT] TMT IS ONLINE"

export const DEBUG_LOG_FOLDER = path.join(STORAGE_FOLDER, 'debug-logs');

/**
 * - `GAME `: a line from the log of the game server, unchanged
 * - `MATCH`: a message of the match (`match.log()`)
 * - `TMT  `: an event of TMT itself, e.g. the file was opened or TMT shuts down
 */
type TPrefix = 'GAME ' | 'MATCH' | 'TMT  ';

interface IDebugLogFile {
	stream: fs.WriteStream;
	logSecret: string;
}

const files = new Map<string, IDebugLogFile>();

/** e.g. `2026-12-22T19:48:11.749Z` (UTC, like the console output of TMT) */
const getTimestamp = () => new Date().toISOString();

const write = (file: IDebugLogFile, prefix: TPrefix, lines: string[]) => {
	const timestamp = getTimestamp();
	file.stream.write(lines.map((line) => `${timestamp} ${prefix} ${line}\n`).join(''));
};

/**
 * Opens the file of the match (appends to it if it already exists).
 * Must be called before anything else is written for the match.
 * @param logSecret only game server logs with this secret are written
 */
export const open = (matchId: string, logSecret: string) => {
	if (!TMT_DEBUG_LOG) {
		return;
	}
	const existing = files.get(matchId);
	if (existing) {
		existing.logSecret = logSecret;
		return;
	}
	const fullPath = path.join(DEBUG_LOG_FOLDER, `${matchId}.log`);
	try {
		fs.mkdirSync(DEBUG_LOG_FOLDER, { recursive: true });
	} catch (err) {
		console.error(`Error creating debug log folder ${DEBUG_LOG_FOLDER}: ${String(err)}`);
		return;
	}
	const stream = fs.createWriteStream(fullPath, { flags: 'a' });
	const file: IDebugLogFile = { stream, logSecret };
	// e.g. disk full: TMT keeps running, only the debug log of this match stops
	stream.on('error', (err) => {
		console.error(`Error writing debug log ${fullPath}: ${String(err)}`);
		if (files.get(matchId) === file) {
			files.delete(matchId);
		}
		stream.destroy();
	});
	files.set(matchId, file);
	write(file, 'TMT  ', [
		`Debug log opened (TMT ${VERSION ?? 'unknown'}, commit ${COMMIT_SHA ?? 'unknown'}, build ${IMAGE_BUILD_TIMESTAMP ?? 'unknown'})`,
	]);
};

/**
 * Writes the log lines of the game server unchanged. Ignored if the file of the match is not open or
 * if the secret is wrong.
 * @param body as received, the lines are separated by `\n`
 */
export const writeGameLines = (matchId: string, logSecret: string, body: string) => {
	const file = files.get(matchId);
	if (file?.logSecret !== logSecret) {
		return;
	}
	const lines = body.split('\n');
	if (lines.at(-1) === '') {
		// after the last \n, not a line
		lines.pop();
	}
	if (lines.length > 0) {
		write(file, 'GAME ', lines);
	}
};

export const writeMatchMessage = (matchId: string, msg: string) => {
	const file = files.get(matchId);
	if (file) {
		// a line break in a message would look like a line without timestamp and prefix
		write(file, 'MATCH', msg.split('\n'));
	}
};

/** Writes an event of TMT itself into the files of all matches. */
export const writeTmtEventToAll = (msg: string) => {
	files.forEach((file) => write(file, 'TMT  ', [msg]));
};

const closeFile = (matchId: string, file: IDebugLogFile) => {
	files.delete(matchId);
	write(file, 'TMT  ', ['Debug log closed']);
	return new Promise<void>((resolve) => {
		// 'close' also comes after an error
		file.stream.once('close', resolve);
		file.stream.end();
	});
};

/** Closes the file of the match, does nothing if it is not open. */
export const close = (matchId: string) => {
	const file = files.get(matchId);
	if (file) {
		closeFile(matchId, file).catch(() => undefined);
	}
};

/** Closes all files and waits until everything is written. */
export const closeAll = async () => {
	await Promise.all(Array.from(files).map(([matchId, file]) => closeFile(matchId, file)));
};
