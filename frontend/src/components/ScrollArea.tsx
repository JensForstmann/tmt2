import { Accessor, createEffect, createSignal, For, JSX, onCleanup, onMount, Show } from 'solid-js';
import { SvgKeyboardArrowDown } from '../assets/Icons';
import { t } from '../utils/locale';

/** Distance to the bottom (px) which still counts as "at the bottom". */
const BOTTOM_TOLERANCE = 32;

export interface ScrollAreaRef {
	/** Also follows new lines again, e.g. after the user has sent a message. */
	scrollToBottom: () => void;
}

/**
 * List of lines with new ones at the bottom, e.g. a chat. It stays at the bottom, unless the user
 * scrolls up to read older lines.
 */
export const ScrollArea = <T,>(props: {
	/** Existing items must stay the same objects when new ones are added, only then their lines are kept. */
	items: readonly T[];
	/** Renders the line of an item. */
	children: (item: T, index: Accessor<number>) => JSX.Element;
	/** Name of the list for screen readers. */
	label: string;
	/** Shown instead of an empty box while there are no lines. The area then only takes the text's height. */
	emptyText?: string;
	/** Classes for the content, e.g. its padding. */
	class?: string;
	ref?: (area: ScrollAreaRef) => void;
}) => {
	const isEmpty = () => props.emptyText !== undefined && props.items.length === 0;
	let scrollRef!: HTMLDivElement;
	let contentRef!: HTMLDivElement;
	let isFollowing = true;
	let lastScrollTop = 0;
	/** New lines arrived while the user was reading older ones. */
	const [hasNewLines, setHasNewLines] = createSignal(false);

	const scrollToBottom = () => {
		isFollowing = true;
		setHasNewLines(false);
		scrollRef.scrollTop = scrollRef.scrollHeight;
	};

	const onScroll = () => {
		const { scrollTop, scrollHeight, clientHeight } = scrollRef;
		if (scrollHeight - scrollTop - clientHeight < BOTTOM_TOLERANCE) {
			isFollowing = true;
			setHasNewLines(false);
		} else if (scrollTop < lastScrollTop) {
			// only scrolling up stops it: new lines can be added before the event of the last scroll arrives
			isFollowing = false;
		}
		lastScrollTop = scrollTop;
	};

	// not only new lines change the height, but also lines which wrap differently (e.g. window size)
	onMount(() => {
		props.ref?.({ scrollToBottom });
		const observer = new ResizeObserver(() => {
			if (isFollowing) {
				scrollToBottom();
			}
		});
		observer.observe(scrollRef);
		observer.observe(contentRef);
		onCleanup(() => observer.disconnect());
	});

	let previousItems: readonly T[] = [];
	createEffect(() => {
		const items = props.items;
		if (items[0] !== previousItems[0]) {
			// another list, e.g. of another match
			scrollToBottom();
		} else if (!isFollowing && items.length > previousItems.length) {
			setHasNewLines(true);
		}
		previousItems = items;
	});

	return (
		<div class="relative">
			{/* can be focused to scroll with the keyboard */}
			<div
				class="overflow-y-auto"
				classList={{ 'h-80': !isEmpty() }}
				role="log"
				aria-label={props.label}
				tabindex="0"
				ref={scrollRef}
				onScroll={onScroll}
			>
				{/* long lines without spaces (e.g. URLs, JSON) wrap: otherwise they widen the card beyond its column */}
				<div class={`text-left wrap-anywhere ${props.class ?? ''}`} ref={contentRef}>
					<Show when={isEmpty()}>
						<p class="text-base-content/60 py-6 text-center text-sm">
							{props.emptyText}
						</p>
					</Show>
					<For each={props.items}>
						{(item, index) => <div>{props.children(item, index)}</div>}
					</For>
				</div>
			</div>
			<Show when={hasNewLines()}>
				<button
					class="btn btn-primary btn-sm absolute bottom-3 left-1/2 -translate-x-1/2 shadow-md"
					onClick={scrollToBottom}
				>
					<SvgKeyboardArrowDown class="h-5" />
					{t('New messages')}
				</button>
			</Show>
		</div>
	);
};
