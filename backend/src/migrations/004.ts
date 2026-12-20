import { db } from '../database';
import { isMigrationDone, setMigrationDone } from './migrations';

/**
 * Save if the attacker was blind when killing a player.
 * Existing rows get 0, although the real value is unknown.
 */
export const migration004 = () => {
	if (isMigrationDone(__filename)) {
		return;
	}
	console.info('run migration004');

	db.transaction(() => {
		// a NOT NULL column can only be added with a default value, so set NOT NULL afterwards
		db.prepare('ALTER TABLE matchPlayerEventKill ADD COLUMN attackerBlind INTEGER').run();
		db.prepare('UPDATE matchPlayerEventKill SET attackerBlind = 0').run();
		db.prepare(
			'ALTER TABLE matchPlayerEventKill ALTER COLUMN attackerBlind SET NOT NULL'
		).run();
		setMigrationDone(__filename);
	})();
};
