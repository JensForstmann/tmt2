import autoAnimate from '@formkit/auto-animate';
import { Component, Index, JSXElement, Show, createSignal, onMount } from 'solid-js';
import { SvgKeyboardArrowDown } from '../assets/Icons';
import { t } from '../utils/locale';

/** Distance to the bottom (px) which still counts as "at the bottom". */
const BOTTOM_TOLERANCE = 32;

export const ScrollArea: Component<{
	children: JSXElement[];
	scroll?: boolean;
	/** Shown instead of an empty box while there are no lines. The area then only takes the text's height. */
	emptyText?: string;
}> = (props) => {
	const isEmpty = () => props.emptyText !== undefined && props.children.length === 0;
	let ref!: HTMLDivElement;
	/**
	 * New lines are followed only while the user is at the bottom. Updated on scroll, so it still
	 * describes the position from before a new line was added.
	 */
	let followNewLines = true;
	/** New lines arrived while the user was reading older ones. */
	const [hasNewLines, setHasNewLines] = createSignal(false);
	onMount(() => {
		autoAnimate(ref);
	});
	const onScroll = () => {
		followNewLines = ref.scrollHeight - ref.scrollTop - ref.clientHeight < BOTTOM_TOLERANCE;
		if (followNewLines) {
			setHasNewLines(false);
		}
	};
	const scrollToBottom = () => {
		ref.scrollTop = ref.scrollHeight;
		followNewLines = true;
		setHasNewLines(false);
	};
	const onNewLine = () => {
		if (!props.scroll) {
			return;
		}
		if (followNewLines) {
			ref.scrollTop = ref.scrollHeight;
		} else {
			setHasNewLines(true);
		}
	};
	return (
		<div class="relative">
			{/* long lines without spaces (e.g. URLs, JSON) wrap: otherwise they widen the card beyond its column */}
			<div
				class="overflow-y-auto text-left wrap-anywhere"
				classList={{ 'h-80': !isEmpty() }}
				ref={ref}
				onScroll={onScroll}
			>
				<Show when={isEmpty()}>
					<p class="text-base-content/60 py-6 text-center text-sm">{props.emptyText}</p>
				</Show>
				<Index each={props.children}>
					{(line) => <Line onMount={onNewLine}>{line()}</Line>}
				</Index>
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

const Line: Component<{
	children: JSXElement;
	onMount: () => void;
}> = (props) => {
	onMount(() => props.onMount());
	return <div>{props.children}</div>;
};
