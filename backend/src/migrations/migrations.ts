import { basename, extname } from 'node:path';
import { db } from '../database';
import { migration001 } from './001';
import { migration002 } from './002';
import { migration003 } from './003';
import { migration004 } from './004';
import { migration005 } from './005';
import { migration006 } from './006';

interface IDbMigration {
	file: string;
}
let migrations: IDbMigration[] | null = null;

export const isMigrationDone = (filename: string) => {
	migrations ??= db.prepare<[], IDbMigration>('SELECT file FROM migration').all();

	const file = basename(filename, extname(filename));
	return migrations.find((m) => m.file === file) !== undefined;
};

export const setMigrationDone = (filename: string) => {
	const file = basename(filename, extname(filename));
	db.prepare<IDbMigration>('INSERT INTO migration (file) VALUES (:file)').run({ file: file });
};

export const runMigrations = () => {
	db.prepare(
		`CREATE TABLE IF NOT EXISTS migration (
            file TEXT PRIMARY KEY
        ) STRICT`
	).run();
	migration001();
	migration002();
	migration003();
	migration004();
	migration005();
	migration006();
};
