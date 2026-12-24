import { Component, JSX, Show } from 'solid-js';

export const Card: Component<{
	children: JSX.Element;
	/** classes for the body of the card */
	class?: string;
	title?: JSX.Element;
	/** shown at the right of the header, usually a `CardMenu` */
	menu?: JSX.Element;
	/** draws the border in the primary color, e.g. for the current map */
	highlight?: boolean;
	/** no padding around the body, e.g. for a table which goes from edge to edge */
	flush?: boolean;
	/** separate bar at the bottom, e.g. for the input of a chat */
	footer?: JSX.Element;
}> = (props) => {
	return (
		// min-w-0: never wider than its column, wide content (tables, scoreboard) scrolls inside
		<section
			class="bg-base-100 rounded-box min-w-0 border shadow-sm"
			classList={{
				'border-base-content/10': !props.highlight,
				'border-primary': props.highlight,
			}}
		>
			<Show when={props.title ?? props.menu}>
				<header class="border-base-content/10 relative flex min-h-12 items-center gap-2 border-b px-5 py-2">
					<h2 class="grow font-semibold">{props.title}</h2>
					{props.menu}
				</header>
			</Show>
			<div class={(props.flush ? '' : 'p-5 ') + (props.class ?? '')}>{props.children}</div>
			<Show when={props.footer}>
				{/* not "border-t": that is also the color of the T side */}
				<footer class="border-base-content/10 border-t-1 px-5 py-3">{props.footer}</footer>
			</Show>
		</section>
	);
};
