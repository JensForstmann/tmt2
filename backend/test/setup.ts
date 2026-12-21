import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Loaded before every test file (see package.json), because the application reads
// the environment variables and opens the database as soon as it is imported.

const storageFolder = mkdtempSync(path.join(tmpdir(), 'tmt-test-'));
process.on('exit', () => {
	rmSync(storageFolder, { recursive: true, force: true });
});

process.env['TMT_STORAGE_FOLDER'] = storageFolder;
process.env['TMT_LOG_ADDRESS'] = 'http://127.0.0.1:8080';
delete process.env['TMT_SAY_PREFIX'];
delete process.env['TMT_ALLOW_ANONYMOUS'];

// the match log would hide the test results
console.info = () => undefined;
