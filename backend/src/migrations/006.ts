import { db } from '../database';
import { isMigrationDone, setMigrationDone } from './migrations';

/**
 * Add indexes to the event tables. Without them, SQLite reads the events of all matches to find those
 * of a single match (e.g. at every round start), so TMT gets slower with every stored match.
 */
export const migration006 = () => {
	if (isMigrationDone(__filename)) {
		return;
	}
	console.info('run migration006');

	db.transaction(() => {
		// SQLite adds the row id (event.id) to every index, so the events of a match are also sorted
		db.prepare('CREATE INDEX eventByMatch ON event (matchId)').run();
		[
			'matchPlayerEventAttack',
			'matchPlayerEventKill',
			'matchPlayerEventSuicide',
			'matchPlayerEventAssist',
			'matchPlayerEventBlind',
		].forEach((table) => {
			db.prepare(
				`CREATE INDEX ${table}ByRound ON ${table} (matchId, mapIndex, roundNumber)`
			).run();
		});
		setMigrationDone(__filename);
	})();
};
