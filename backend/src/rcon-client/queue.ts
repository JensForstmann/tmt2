interface QueuedItem {
	/** Executes the promise generator and resolves the promise returned by `add()`. */
	run: () => Promise<void>;
	reject: (reason: unknown) => void;
}

export class PromiseQueue {
	paused = false;
	private queue: QueuedItem[] = [];
	private pendingPromiseCount = 0;

	constructor(public maxConcurrent = 1) {}

	async add<T>(promiseGenerator: () => Promise<T>) {
		return new Promise<T>((resolve, reject) => {
			this.queue.push({
				run: async () => {
					resolve(await promiseGenerator());
				},
				reject,
			});
			void this.dequeue();
		});
	}

	pause() {
		this.paused = true;
	}

	resume() {
		this.paused = false;
		void this.dequeue();
	}

	/** Rejects all promises which are still waiting in the queue. */
	rejectWaiting(reason: Error) {
		const items = this.queue;
		this.queue = [];
		items.forEach((item) => {
			item.reject(reason);
		});
	}

	private async dequeue() {
		if (this.paused || this.pendingPromiseCount >= this.maxConcurrent) return;

		const item = this.queue.shift();
		if (!item) return;

		this.pendingPromiseCount++;

		try {
			await item.run();
		} catch (error) {
			item.reject(error);
		} finally {
			this.pendingPromiseCount--;
			void this.dequeue();
		}
	}
}
