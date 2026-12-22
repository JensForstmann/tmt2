import { Component, JSX, Show } from 'solid-js';

export const Card: Component<{
	children: JSX.Element;
	/** classes for the body of the card */
	class?: string;
	title?: JSX.Element;
	/** shown at the right of the header, usually a `CardMenu` */
	menu?: JSX.Element;
}> = (props) => {
	return (
		<section class="bg-base-100 border-base-content/10 rounded-box min-w-fit border shadow-sm">
			<Show when={props.title ?? props.menu}>
				<header class="border-base-content/10 flex min-h-12 items-center gap-2 border-b px-5 py-2">
					<h2 class="grow font-semibold">{props.title}</h2>
					{props.menu}
				</header>
			</Show>
			<div class={'p-5 ' + (props.class ?? '')}>{props.children}</div>
		</section>
	);
};
