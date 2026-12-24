/** Starts the backend of TMT in the browser. Does the same as backend/src/index.ts. */
import * as Auth from '../../backend/src/auth';
import * as Election from '../../backend/src/election';
import * as ManagedGameServers from '../../backend/src/managedGameServers';
import * as Match from '../../backend/src/match';
import * as MatchMap from '../../backend/src/matchMap';
import * as MatchService from '../../backend/src/matchService';
import { runMigrations } from '../../backend/src/migrations/migrations';
import * as Presets from '../../backend/src/presets';
import * as WebSocket from '../../backend/src/webSocket';
import { fastForward, getNow, getOffset, getRealNow, isFastForwarding, setOffset } from './clock';
import { createWorld, startDirector } from './director';
import { handleRequest, installFetch, registerRoutes } from './http';
import { IMAGE_BUILD_TIMESTAMP } from './shims/config';
import { exportDatabase, importDatabase } from './shims/database';
import { exportFiles, importFiles } from './shims/storage';
import { installWebSocket, muteClients, unmuteAndReconnectClients } from './shims/ws';
import * as World from './sim/world';
import { deleteSnapshot, loadSnapshot, saveSnapshot, Snapshot } from './snapshot';
import { removeAllItems } from '../src/utils/storage';

const BUILD = IMAGE_BUILD_TIMESTAMP ?? '';
/** After this time the visitor gets a new world. */
const MAX_SNAPSHOT_AGE_MS = 12 * 60 * 60 * 1000;
const SAVE_INTERVAL_MS = 5000;

let isSavingEnabled = true;

const save = async () => {
	if (!isSavingEnabled || isFastForwarding()) {
		return;
	}
	MatchService.saveAll();
	await saveSnapshot({
		build: BUILD,
		savedAt: getNow(),
		clockOffset: getOffset(),
		database: exportDatabase(),
		files: exportFiles(),
		servers: World.exportServers(),
	});
};

const saveInBackground = () => {
	save().catch((err: unknown) => console.warn('[TMT demo] Cannot save the state', err));
};

const setupServices = () => {
	runMigrations();
	Auth.setup();
	ManagedGameServers.setup();
	Presets.setup();
};

const restoreWorld = async (snapshot: Snapshot) => {
	setOffset(snapshot.clockOffset);
	importDatabase(snapshot.database);
	importFiles(snapshot.files);
	World.importServers(snapshot.servers, snapshot.savedAt);
	setupServices();
	// for the backend this is a restart of TMT while the game servers keep running
	await MatchService.setup();

	for (const data of MatchService.getAllMatchesFromDatabase()) {
		const match = MatchService.get(data.id);
		const matchMap = match && Match.getCurrentMatchMap(match);
		if (match && matchMap?.state === 'MAP_CHANGE') {
			// the map change is only scheduled in the memory of TMT
			await MatchMap.loadMap(match, matchMap, true);
		}
		if (!match && !data.isStopped) {
			// finished, but the page was closed before the match was stopped
			MatchService.removeStopped(data.id);
			ManagedGameServers.free(data.gameServer, data.id);
		}
	}
	// after a restart TMT ignores the logs of the first two seconds
	setTimeout(World.start, 2200);
};

const loadUsableSnapshot = async () => {
	try {
		const snapshot = await loadSnapshot();
		const age = getRealNow() - ((snapshot?.savedAt ?? 0) - (snapshot?.clockOffset ?? 0));
		return snapshot?.build === BUILD && age < MAX_SNAPSHOT_AGE_MS ? snapshot : undefined;
	} catch (err) {
		console.warn('[TMT demo] Cannot load the saved state', err);
		return undefined;
	}
};

export const startBackend = async () => {
	Match.registerCommandHandlers();
	MatchMap.registerCommandHandlers();
	Election.registerCommandHandlers();
	registerRoutes();
	World.setLogReceiver(async (url, body) => {
		const response = await handleRequest('POST', new URL(url), new Headers(), { raw: body });
		return response.statusCode;
	});

	const snapshot = await loadUsableSnapshot();
	if (snapshot) {
		await restoreWorld(snapshot);
	} else {
		setupServices();
		await MatchService.setup(); // starts to save the matches periodically
		await createWorld();
	}

	WebSocket.setup(undefined as never);
	installWebSocket();
	installFetch();
	void startDirector();

	saveInBackground();
	setInterval(() => {
		if (document.visibilityState === 'visible') {
			saveInBackground();
		}
	}, SAVE_INTERVAL_MS);
	window.addEventListener('pagehide', saveInBackground);
};

/** Skips time until `isDone` returns true. The frontend loads everything again afterwards. */
export const skipTime = async (isDone: () => boolean, limitMinutes: number) => {
	muteClients();
	try {
		await fastForward(isDone, limitMinutes * 60_000);
	} finally {
		unmuteAndReconnectClients();
	}
};

/** Is in the local storage if the demo was already visited. */
export const VISITED_KEY = 'demoVisited';

/** Starts again like at the first visit, nothing is kept (also no settings like the theme). */
export const resetDemo = async () => {
	isSavingEnabled = false;
	await deleteSnapshot();
	removeAllItems();
	window.location.assign(import.meta.env.BASE_URL);
};
