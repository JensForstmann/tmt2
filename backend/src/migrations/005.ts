import { db } from '../database';
import { isMigrationDone, setMigrationDone } from './migrations';

/**
 * Save the round settings of the game server (mp_maxrounds, mp_overtime_enable and
 * mp_overtime_maxrounds) per match map. Before, they were reset to the defaults when TMT restarted.
 * Existing rows get the same defaults, a map in progress is updated by the next refresh.
 */
export const migration005 = () => {
	if (isMigrationDone(__filename)) {
		return;
	}
	console.info('run migration005');

	db.transaction(() => {
		db.prepare('ALTER TABLE matchMap ADD COLUMN maxRounds INTEGER NOT NULL DEFAULT 30').run();
		db.prepare(
			'ALTER TABLE matchMap ADD COLUMN overTimeEnabled INTEGER NOT NULL DEFAULT 1'
		).run();
		db.prepare(
			'ALTER TABLE matchMap ADD COLUMN overTimeMaxRounds INTEGER NOT NULL DEFAULT 6'
		).run();
		setMigrationDone(__filename);
	})();
};
