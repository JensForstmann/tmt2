/**
 * Saves the world in the browser (IndexedDB), so it is still the same after the page was reloaded or
 * opened in another tab. If several tabs are open, the visible one saves.
 */
import { SimServer } from './sim/types';

export interface Snapshot {
	/** snapshots of other builds are not used */
	build: string;
	/** time in the world */
	savedAt: number;
	/** see clock.ts */
	clockOffset: number;
	database: Uint8Array;
	files: Record<string, string>;
	servers: SimServer[];
}

const KEY = 'world';
const STORE = 'snapshots';

const openStore = async (mode: IDBTransactionMode) => {
	const db = await new Promise<IDBDatabase>((resolve, reject) => {
		const request = indexedDB.open('tmt-demo', 1);
		request.onupgradeneeded = () => request.result.createObjectStore(STORE);
		request.onsuccess = () => {
			resolve(request.result);
		};
		request.onerror = () => {
			reject(new Error('Cannot open IndexedDB', { cause: request.error }));
		};
	});
	return db.transaction(STORE, mode).objectStore(STORE);
};

const run = async <T>(
	mode: IDBTransactionMode,
	action: (store: IDBObjectStore) => IDBRequest<T>
) => {
	const store = await openStore(mode);
	try {
		return await new Promise<T>((resolve, reject) => {
			const request = action(store);
			request.onsuccess = () => {
				resolve(request.result);
			};
			request.onerror = () => {
				reject(new Error('IndexedDB failed', { cause: request.error }));
			};
		});
	} finally {
		// waits for the running transaction
		store.transaction.db.close();
	}
};

export const loadSnapshot = () =>
	run<Snapshot | undefined>(
		'readonly',
		(store) => store.get(KEY) as IDBRequest<Snapshot | undefined>
	);
export const saveSnapshot = (snapshot: Snapshot) =>
	run('readwrite', (store) => store.put(snapshot, KEY));
export const deleteSnapshot = () => run('readwrite', (store) => store.delete(KEY));
