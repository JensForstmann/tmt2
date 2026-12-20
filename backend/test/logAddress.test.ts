import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkAndNormalizeLogAddress } from '../src/logAddress';

describe('checkAndNormalizeLogAddress', () => {
	it('keeps a valid address', () => {
		assert.equal(checkAndNormalizeLogAddress('http://127.0.0.1:8080'), 'http://127.0.0.1:8080');
		assert.equal(checkAndNormalizeLogAddress('https://example.com'), 'https://example.com');
	});

	it('removes everything after the host and port', () => {
		assert.equal(
			checkAndNormalizeLogAddress('http:////127.0.0.1:8080////whatever?a=b'),
			'http://127.0.0.1:8080'
		);
		assert.equal(checkAndNormalizeLogAddress('https://example.com/'), 'https://example.com');
	});

	it('returns null if the protocol is not http or https', () => {
		assert.equal(checkAndNormalizeLogAddress('ftp://127.0.0.1'), null);
		assert.equal(checkAndNormalizeLogAddress('127.0.0.1:8080'), null);
	});

	it('returns null if it is not a url', () => {
		assert.equal(checkAndNormalizeLogAddress(''), null);
		assert.equal(checkAndNormalizeLogAddress('example.com'), null);
	});
});
