import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { PromiseQueue } from '../../src/rcon-client/queue';

describe('PromiseQueue', () => {
	let started: string[];

	/** Adds a task which runs until the test calls finish(). */
	const addTask = (queue: PromiseQueue, name: string) => {
		const { promise, resolve: finish } = Promise.withResolvers<string>();
		const result = queue.add(() => {
			started.push(name);
			return promise;
		});
		return { result, finish };
	};

	beforeEach(() => {
		started = [];
	});

	it('runs one task after the other', async () => {
		const queue = new PromiseQueue();
		const a = addTask(queue, 'a');
		const b = addTask(queue, 'b');
		await setImmediate();
		assert.deepEqual(started, ['a']);

		a.finish('result a');
		assert.equal(await a.result, 'result a');
		await setImmediate();
		assert.deepEqual(started, ['a', 'b']);

		b.finish('result b');
		assert.equal(await b.result, 'result b');
	});

	it('runs as many tasks at the same time as allowed', async () => {
		const queue = new PromiseQueue(2);
		addTask(queue, 'a');
		const b = addTask(queue, 'b');
		addTask(queue, 'c');
		await setImmediate();
		assert.deepEqual(started, ['a', 'b']);

		b.finish('result b');
		await setImmediate();
		assert.deepEqual(started, ['a', 'b', 'c']);
	});

	it('continues after a failed task', async () => {
		const queue = new PromiseQueue();
		const rejected = queue.add(() => Promise.reject(new Error('rejected')));
		const thrown = queue.add(() => {
			throw new Error('thrown');
		});
		const successful = queue.add(() => Promise.resolve('ok'));

		await Promise.all([
			assert.rejects(rejected, { message: 'rejected' }),
			assert.rejects(thrown, { message: 'thrown' }),
		]);
		assert.equal(await successful, 'ok');
	});

	it('starts no tasks while it is paused', async () => {
		const queue = new PromiseQueue();
		queue.pause();
		addTask(queue, 'a');
		await setImmediate();
		assert.deepEqual(started, []);

		queue.resume();
		await setImmediate();
		assert.deepEqual(started, ['a']);
	});

	it('rejects only waiting tasks with rejectWaiting()', async () => {
		const queue = new PromiseQueue();
		const running = addTask(queue, 'running');
		const waiting1 = addTask(queue, 'waiting 1');
		const waiting2 = addTask(queue, 'waiting 2');

		queue.rejectWaiting(new Error('stopped'));
		await Promise.all([
			assert.rejects(waiting1.result, { message: 'stopped' }),
			assert.rejects(waiting2.result, { message: 'stopped' }),
		]);

		running.finish('still works');
		assert.equal(await running.result, 'still works');
		assert.equal(await queue.add(() => Promise.resolve('new task')), 'new task');
		assert.deepEqual(started, ['running']);
	});
});
