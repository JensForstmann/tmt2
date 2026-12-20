import { mock } from 'node:test';

// Loaded before the backend is started (see testBackend.ts), because it runs in its own process.
// Time only passes if the test process sends a message with the number of milliseconds.

mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });

process.on('message', (milliseconds: number) => {
	mock.timers.tick(milliseconds);
	process.send?.('done');
});
