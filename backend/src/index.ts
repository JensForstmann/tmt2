import { ValidateError } from '@tsoa/runtime';
import express, { ErrorRequestHandler } from 'express';
import http from 'http';
import path from 'path';
import { getErrorMessage } from '../../common';
import * as Auth from './auth';
import {
	APP_DIR,
	COMMIT_SHA,
	FRONTEND_DIR,
	IMAGE_BUILD_TIMESTAMP,
	PORT,
	TMT_DEBUG_LOG,
	VERSION,
} from './config';
import { db } from './database';
import * as DebugLog from './debugLog';
import * as Election from './election';
import { improveElectionStepErrors } from './electionStepErrors';
import * as ManagedGameServers from './managedGameServers';
import * as Match from './match';
import * as MatchMap from './matchMap';
import * as MatchService from './matchService';
import { runMigrations } from './migrations/migrations';
import * as Presets from './presets';
import { RegisterRoutes } from './routes';
import * as Storage from './storage';
import * as WebSocket from './webSocket';

runMigrations();

const app = express();
const httpServer = http.createServer(app);

// CORS
app.use((req, res, next) => {
	res.header('Access-Control-Allow-Origin', '*');
	res.header('Access-Control-Allow-Methods', '*');
	res.header('Access-Control-Allow-Headers', '*');
	next();
});

app.use((req, res, next) => {
	if (req.is('text/plain')) {
		const body = { raw: '' };
		req.body = body;
		req.setEncoding('utf8');
		req.on('data', (chunk: string) => {
			body.raw += chunk;
		});
		req.on('end', next);
	} else {
		next();
	}
});

app.use(express.urlencoded({ extended: true }));
app.use(express.json());

RegisterRoutes(app);

/**
 * Returns the http status code of an error (e.g. HttpError) or 500 if there is no valid one.
 */
const getHttpStatus = (err: unknown): number => {
	const status =
		typeof err === 'object' && err !== null && 'status' in err ? err.status : undefined;
	return typeof status === 'number' && Number.isInteger(status) && status >= 100 && status <= 599
		? status
		: 500;
};

const errorRequestHandler: ErrorRequestHandler = (err, req, res, next) => {
	if (req.url.startsWith('/api/')) {
		if (err instanceof ValidateError) {
			improveElectionStepErrors(err);
			res.status(400).send(err);
		} else {
			const status = getHttpStatus(err);
			if (status !== 401) {
				console.error(err);
				console.error(`ERROR: ${req.method} ${req.url}: ${String(err)}`);
			}
			const message = getErrorMessage(err);
			if (message !== '[object Object]') {
				res.status(status).send(message);
			} else {
				res.sendStatus(status);
			}
		}
	} else {
		next(err);
	}
};

app.use(errorRequestHandler);

app.get('/api', (req, res) => {
	res.sendFile('swagger.json', { root: '.' });
});

app.get('{*any}', express.static(FRONTEND_DIR));
app.get('{*any}', (req, res) => {
	res.sendFile(path.join(FRONTEND_DIR, 'index.html'));
});

const main = () => {
	console.info(
		`Start TMT (version ${VERSION ?? 'unknown'}, commit ${COMMIT_SHA ?? 'unknown'}, build timestamp ${IMAGE_BUILD_TIMESTAMP ?? 'unknown'})`
	);
	console.info(`App dir: ${APP_DIR}, frontend dir: ${FRONTEND_DIR}`);
	if (TMT_DEBUG_LOG) {
		console.info(`Debug log enabled (TMT_DEBUG_LOG): ${DebugLog.DEBUG_LOG_FOLDER}`);
	}
	Storage.setup();
	Auth.setup();
	WebSocket.setup(httpServer);
	ManagedGameServers.setup();
	Presets.setup();
	Match.registerCommandHandlers();
	MatchMap.registerCommandHandlers();
	Election.registerCommandHandlers();

	httpServer.listen(PORT, () => {
		console.info(`App listening on port ${PORT}`);
		// can only be done when http server is up and running (so that incoming logs can be handled)
		MatchService.setup().catch((err: unknown) => {
			console.error(err);
			console.error(`Error in MatchService.setup(): ${String(err)}`);
			process.exit(1);
		});
	});
};

let isShuttingDown = false;

/**
 * Saves everything before TMT exits, e.g. on `docker stop`.
 * If it takes too long Docker kills TMT (after 10 seconds by default).
 */
const shutdown = async (signal: NodeJS.Signals) => {
	if (isShuttingDown) {
		// e.g. Ctrl+C pressed twice
		console.info(`Exit immediately (${signal})`);
		process.exit(1);
	}
	isShuttingDown = true;
	console.info(`Shut down (${signal})`);
	DebugLog.writeTmtEventToAll(`Shut down (${signal})`);

	// no new requests, also no new log lines from the game servers
	httpServer.close();
	httpServer.closeIdleConnections();
	WebSocket.closeAll();

	await MatchService.shutdown();
	// after the matches: their last messages are written, too
	await DebugLog.closeAll();
	db.close();

	console.info('Shutdown complete');
	process.exit(0);
};

(['SIGTERM', 'SIGINT'] as const).forEach((signal) => {
	process.on(signal, () => {
		shutdown(signal).catch((err: unknown) => {
			console.error(err);
			console.error(`Error in shutdown(): ${String(err)}`);
			process.exit(1);
		});
	});
});

try {
	main();
} catch (err: unknown) {
	console.error(err);
	console.error(`Error in main(): ${String(err)}`);
	// exit code 1: a startup error must not look like a regular shutdown (e.g. to Docker)
	process.exit(1);
}
