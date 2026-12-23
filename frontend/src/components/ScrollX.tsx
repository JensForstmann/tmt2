import { Component, createSignal, JSXElement, onCleanup, onMount, Show } from 'solid-js';

/** Remaining distance (px) that still counts as "at the edge". */
const EDGE_TOLERANCE = 2;

/**
 * Scrolls its content sideways if it is wider than the space (e.g. a table on a phone).
 * A fade at the left or right edge shows that there is more to see in that direction.
 */
export const ScrollX: Component<{ children: JSXElement }> = (props) => {
	let ref!: HTMLDivElement;
	const [canScrollLeft, setCanScrollLeft] = createSignal(false);
	const [canScrollRight, setCanScrollRight] = createSignal(false);

	const update = () => {
		setCanScrollLeft(ref.scrollLeft > EDGE_TOLERANCE);
		setCanScrollRight(ref.scrollLeft + ref.clientWidth < ref.scrollWidth - EDGE_TOLERANCE);
	};

	onMount(() => {
		// the width changes with the window and the content (e.g. other columns, new players)
		const observer = new ResizeObserver(update);
		observer.observe(ref);
		if (ref.firstElementChild) {
			observer.observe(ref.firstElementChild);
		}
		update();
		onCleanup(() => observer.disconnect());
	});

	return (
		<div class="relative">
			<div class="overflow-x-auto" ref={ref} onScroll={update}>
				{props.children}
			</div>
			<Show when={canScrollLeft()}>
				<div class="from-base-100 pointer-events-none absolute inset-y-0 left-0 w-10 bg-linear-to-r to-transparent" />
			</Show>
			<Show when={canScrollRight()}>
				<div class="from-base-100 pointer-events-none absolute inset-y-0 right-0 w-10 bg-linear-to-l to-transparent" />
			</Show>
		</div>
	);
};
