import { db } from '../database';
import { isMigrationDone, setMigrationDone } from './migrations';

/**
 * MATCH_UPDATE events are no longer stored (they were never read from the database).
 * Delete the existing ones and shrink the database file.
 */
export const migration003 = () => {
	if (isMigrationDone(__filename)) {
		return;
	}
	console.info('run migration003');

	db.transaction(() => {
		const result = db.prepare(`DELETE FROM event WHERE type = 'MATCH_UPDATE'`).run();
		console.info(`migration003: deleted ${result.changes} MATCH_UPDATE events`);
		setMigrationDone(__filename);
	})();

	try {
		console.info('migration003: vacuum database (this may take a while)');
		db.exec('VACUUM');
	} catch (err) {
		console.warn(`migration003: vacuum failed: ${String(err)}`);
	}
};
