/**
 * The clock of the simulated world. The backend and the simulated game servers import `Date` and the
 * timer functions from here instead of using the global ones (see vite.demo.config.mts), so the time
 * can be fast-forwarded: timers are executed in the correct order without waiting for them.
 */

const RealDate = globalThis.Date;
const realSetTimeout = globalThis.setTimeout.bind(globalThis);
const realClearTimeout = globalThis.clearTimeout.bind(globalThis);

interface Timer {
	callback: () => void;
	dueAt: number;
	/** only for setInterval */
	intervalMs: number | null;
	handle: ReturnType<typeof realSetTimeout> | undefined;
}

const timers = new Map<number, Timer>();
let lastTimerId = 0;
/** Difference between the clock of the simulated world and the real one. Unit: ms */
let offset = 0;
/** Current time while fast-forwarding, otherwise null. */
let virtualNow: number | null = null;

export const getNow = () => virtualNow ?? RealDate.now() + offset;
export const getRealNow = () => RealDate.now();
export const setOffset = (ms: number) => {
	offset = Math.round(ms);
};
export const getOffset = () => offset;
export const isFastForwarding = () => virtualNow !== null;

const arm = (id: number, timer: Timer) => {
	if (virtualNow === null) {
		timer.handle = realSetTimeout(() => fire(id, timer), Math.max(0, timer.dueAt - getNow()));
	}
};

const fire = (id: number, timer: Timer) => {
	if (timer.intervalMs === null) {
		timers.delete(id);
	} else {
		timer.dueAt = getNow() + timer.intervalMs;
		arm(id, timer);
	}
	timer.callback();
};

const addTimer = (callback: () => void, delay: number, intervalMs: number | null) => {
	const id = ++lastTimerId;
	// rounded, because the current time must always be an integer (like the real one)
	const dueAt = Math.ceil(getNow() + delay);
	const timer: Timer = { callback, dueAt, intervalMs, handle: undefined };
	timers.set(id, timer);
	arm(id, timer);
	return id;
};

const removeTimer = (id: number | undefined) => {
	const timer = id === undefined ? undefined : timers.get(id);
	if (id !== undefined && timer) {
		realClearTimeout(timer.handle);
		timers.delete(id);
	}
};

const demoSetTimeout = (callback: () => void, delay = 0) => addTimer(callback, delay, null);
/** Doesn't exist in browsers. */
const demoSetImmediate = (callback: () => void) => addTimer(callback, 0, null);
const demoSetInterval = (callback: () => void, delay: number) => addTimer(callback, delay, delay);

const DemoDate = new Proxy(RealDate, {
	construct: (target, args: unknown[]) =>
		Reflect.construct(target, args.length === 0 ? [getNow()] : args) as object,
	get: (target, key): unknown => (key === 'now' ? getNow : Reflect.get(target, key)),
});

/** The messages of the backend are only interesting for developers, and there are a lot of them. */
const ignore = () => undefined;
const log =
	(method: 'debug' | 'warn' | 'error') =>
	(...args: unknown[]) => {
		if (virtualNow === null) {
			globalThis.console[method]('[TMT demo]', ...args);
		}
	};
const demoConsole = {
	log: ignore,
	debug: ignore,
	info: log('debug'),
	warn: log('debug'),
	error: log('warn'),
};

export {
	DemoDate as Date,
	demoSetTimeout as setTimeout,
	demoSetInterval as setInterval,
	demoSetImmediate as setImmediate,
	removeTimer as clearTimeout,
	removeTimer as clearInterval,
	demoConsole as console,
};

const channel = new MessageChannel();
let onMacrotask: (() => void) | undefined;
channel.port1.onmessage = () => onMacrotask?.();
/** Waits until all promises which can be resolved right now (without a timer) are resolved. */
const flushPromises = () =>
	new Promise<void>((resolve) => {
		onMacrotask = resolve;
		channel.port2.postMessage(null);
	});

/**
 * Executes all timers without waiting for them until `isDone` returns true or `limitMs` is reached.
 */
export const fastForward = async (isDone: () => boolean, limitMs = Infinity) => {
	if (virtualNow !== null) {
		throw new Error('Already fast-forwarding');
	}
	const limitAt = getNow() + limitMs;
	timers.forEach((timer) => realClearTimeout(timer.handle));
	virtualNow = getNow();
	try {
		await flushPromises();
		while (!isDone()) {
			let next: [number, Timer] | undefined;
			for (const entry of timers) {
				if (!next || entry[1].dueAt < next[1].dueAt) {
					next = entry;
				}
			}
			if (!next || next[1].dueAt > limitAt) {
				virtualNow = Math.max(virtualNow, Math.min(limitAt, next?.[1].dueAt ?? virtualNow));
				break;
			}
			virtualNow = Math.max(virtualNow, next[1].dueAt);
			fire(...next);
			await flushPromises();
		}
	} finally {
		offset = virtualNow - RealDate.now();
		virtualNow = null;
		timers.forEach((timer, id) => arm(id, timer));
	}
};
