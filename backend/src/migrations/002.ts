import { db } from '../database';
import { isMigrationDone, setMigrationDone } from './migrations';

/**
 * Persist the election (map veto) state of a match.
 * Existing rows get NULL; they fall back to a fresh election when loaded.
 */
export const migration002 = () => {
	if (isMigrationDone(__filename)) {
		return;
	}
	console.info('run migration002');

	db.prepare('ALTER TABLE match ADD COLUMN election TEXT').run();

	setMigrationDone(__filename);
};
