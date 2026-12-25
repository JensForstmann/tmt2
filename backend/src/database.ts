import Database from 'better-sqlite3';
import path from 'node:path';
import { STORAGE_FOLDER } from './storage';

export const db = new Database(path.join(STORAGE_FOLDER, 'sqlite3.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

const statements = new Map<string, Database.Statement>();

/**
 * Same as `db.prepare(sql)`, but the statement is kept for the next call. For statements which are
 * executed very often, because preparing them takes longer than executing them.
 */
export const prepareOnce = (sql: string) => {
	let statement = statements.get(sql);
	if (!statement) {
		statement = db.prepare(sql);
		statements.set(sql, statement);
	}
	return statement;
};
