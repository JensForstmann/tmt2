/**
 * Replaces backend/src/database.ts: a real SQLite database (compiled to WebAssembly) in memory
 * with the few methods of better-sqlite3 the backend uses.
 */
import initSqlJs, { BindParams, Database, Statement } from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';

const SQL = await initSqlJs({ locateFile: () => wasmUrl });

let database: Database;
const statements = new Map<string, Statement>();

const open = (data?: Uint8Array) => {
	database = new SQL.Database(data);
	database.run('PRAGMA foreign_keys = ON');
	statements.clear();
};
open();

const getStatement = (sql: string) => {
	let statement = statements.get(sql);
	if (!statement) {
		statement = database.prepare(sql);
		statements.set(sql, statement);
	}
	return statement;
};

/** better-sqlite3 uses `{ id: 1 }` for `:id`, sql.js needs `{ ':id': 1 }`. */
const toBindParams = (params: object = {}) =>
	Object.fromEntries(
		Object.entries(params).map(([key, value]) => [`:${key}`, value as unknown])
	) as BindParams;

const prepare = (sql: string) => {
	const all = (params?: object) => {
		const statement = getStatement(sql);
		statement.bind(toBindParams(params));
		const rows: object[] = [];
		while (statement.step()) {
			rows.push(statement.getAsObject());
		}
		statement.reset();
		return rows;
	};
	return {
		all,
		get: (params?: object) => all(params)[0],
		run: (params?: object) => {
			getStatement(sql).run(toBindParams(params));
			return { changes: database.getRowsModified() };
		},
	};
};

let isInTransaction = false;
const transaction = (fn: () => void) => () => {
	if (isInTransaction) {
		// part of the outer transaction, an error aborts it completely
		fn();
		return;
	}
	database.run('BEGIN');
	isInTransaction = true;
	try {
		fn();
		database.run('COMMIT');
	} catch (err) {
		database.run('ROLLBACK');
		throw err;
	} finally {
		isInTransaction = false;
	}
};

export const db = { prepare, transaction };

/** All statements are kept anyway, see getStatement(). */
export const prepareOnce = prepare;

export const exportDatabase = () => {
	const data = database.export();
	// the export closes all statements and resets the settings of the connection
	statements.clear();
	database.run('PRAGMA foreign_keys = ON');
	return data;
};

export const importDatabase = (data: Uint8Array) => {
	database.close();
	open(data);
};
