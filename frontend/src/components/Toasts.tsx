import { ParentComponent } from 'solid-js';

/** Messages in the corner of the window, visible no matter how far the page is scrolled. */
export const Toasts: ParentComponent = (props) => (
	<div class="toast toast-end bottom-[var(--toast-bottom,1rem)] z-30 max-h-[calc(100dvh-6rem)] max-w-full overflow-y-auto whitespace-normal empty:hidden">
		{props.children}
	</div>
);
