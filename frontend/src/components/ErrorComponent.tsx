import { Component, Show } from 'solid-js';
import { SvgError } from '../assets/Icons';

export const ErrorComponent: Component<{ errorMessage?: string }> = (props) => (
	<Show when={props.errorMessage}>
		<div class="h-4" />
		<div class="alert alert-error">
			<SvgError class="h-6 w-6 shrink-0" />
			<span>{props.errorMessage}</span>
		</div>
	</Show>
);
