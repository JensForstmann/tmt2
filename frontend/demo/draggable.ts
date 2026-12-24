/** Makes an element with `position: fixed` movable like a window. */
import { createSignal, JSX, onCleanup } from 'solid-js';
import { getItem, removeItem, setItem } from '../src/utils/storage';

interface Position {
	left: number;
	top: number;
}

/** Shorter movements are clicks. */
const MIN_DISTANCE = 5;
/** Between the element and the edge of the screen. */
const MARGIN = 8;

const load = (key: string): Position | undefined => {
	try {
		const { left, top } = JSON.parse(getItem(key) ?? '{}') as Partial<Position>;
		return Number.isFinite(left) && Number.isFinite(top)
			? { left: Number(left), top: Number(top) }
			: undefined;
	} catch {
		return undefined;
	}
};

const clamp = (value: number, size: number, available: number) =>
	Math.max(MARGIN, Math.min(value, available - size - MARGIN));

/**
 * The element stays where its CSS classes put it until it is moved for the first time.
 * @param key the position is saved in the local storage with this key
 */
export const createDraggable = (key: string) => {
	const [position, setPosition] = createSignal(load(key));
	const [size, setSize] = createSignal({ width: 0, height: 0 });
	const [screen, setScreen] = createSignal({ width: 0, height: 0 });
	let element: HTMLElement | undefined;
	let hasMoved = false;

	const measureScreen = () => {
		const { clientWidth, clientHeight } = document.documentElement;
		setScreen({ width: clientWidth, height: clientHeight });
	};
	measureScreen();
	window.addEventListener('resize', measureScreen);
	const observer = new ResizeObserver(() => {
		// it is 0 while the element is not part of the page
		if (element?.offsetWidth) {
			setSize({ width: element.offsetWidth, height: element.offsetHeight });
		}
	});
	onCleanup(() => {
		window.removeEventListener('resize', measureScreen);
		observer.disconnect();
	});

	/** Always completely visible, also if the screen or the element changes its size. */
	const toVisible = ({ left, top }: Position): Position => ({
		left: clamp(left, size().width, screen().width),
		top: clamp(top, size().height, screen().height),
	});

	const reset = () => {
		removeItem(key);
		setPosition(undefined);
	};

	const onPointerDown = (down: PointerEvent) => {
		hasMoved = false;
		if (!element || down.button !== 0) {
			return;
		}
		const start = element.getBoundingClientRect();
		const listeners = new AbortController();
		const { signal } = listeners;

		const onMove = (move: PointerEvent) => {
			if (move.pointerId !== down.pointerId) {
				return;
			}
			const x = move.clientX - down.clientX;
			const y = move.clientY - down.clientY;
			if (!hasMoved && Math.hypot(x, y) < MIN_DISTANCE) {
				return;
			}
			hasMoved = true;
			setPosition(toVisible({ left: start.left + x, top: start.top + y }));
		};
		const onEnd = (end: PointerEvent) => {
			if (end.pointerId !== down.pointerId) {
				return;
			}
			listeners.abort();
			if (hasMoved) {
				setItem(key, JSON.stringify(position()));
			}
		};
		// not only of the handle: fast movements leave it
		window.addEventListener('pointermove', onMove, { signal });
		window.addEventListener('pointerup', onEnd, { signal });
		window.addEventListener('pointercancel', onEnd, { signal });
	};

	return {
		ref: (newElement: HTMLElement) => {
			observer.disconnect();
			element = newElement;
			observer.observe(newElement);
		},
		style: (): JSX.CSSProperties => {
			const current = position();
			if (!current) {
				return {};
			}
			const { left, top } = toVisible(current);
			return { left: `${left}px`, top: `${top}px`, right: 'auto', bottom: 'auto' };
		},
		onPointerDown,
		/** Whether it is a real click, not the end of a movement (`detail` is 0 for the keyboard). */
		isClick: (e: MouseEvent) => e.detail === 0 || !hasMoved,
		reset,
	};
};
