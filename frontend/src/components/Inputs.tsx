import { Component, ComponentProps, JSXElement, Show, splitProps } from 'solid-js';

/** Label above an input, with an optional hint at the right which wraps below it if there is no space. */
const LabelRow: Component<{ label?: string; labelTopRight?: string }> = (props) => (
	<Show when={!!props.label || !!props.labelTopRight}>
		<div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
			<span class="text-sm font-medium">{props.label}</span>
			<span class="text-base-content/60 text-xs">{props.labelTopRight}</span>
		</div>
	</Show>
);

export const CheckboxInput: Component<
	ComponentProps<'input'> & {
		label?: string;
		labelTopRight?: string;
	}
> = (props) => {
	const [local, others] = splitProps(props, ['label', 'class', 'labelTopRight']);
	return (
		<div>
			<label class="flex cursor-pointer items-start gap-3">
				<input
					type="checkbox"
					class={(local.class ?? '') + ' checkbox shrink-0'}
					{...others}
				/>
				<span class="flex flex-col gap-0.5">
					<span class="text-sm leading-6 font-medium">{local.label}</span>
					<Show when={local.labelTopRight}>
						<span class="text-base-content/60 text-xs">{local.labelTopRight}</span>
					</Show>
				</span>
			</label>
		</div>
	);
};

export type HTMLInputKeyboardEvent = KeyboardEvent & {
	currentTarget: HTMLInputElement;
	target: Element;
};

export const TextInput: Component<
	ComponentProps<'input'> & {
		label?: string;
		labelTopRight?: string;
		containerClass?: string;
	}
> = (props) => {
	const [local, others] = splitProps(props, [
		'label',
		'class',
		'containerClass',
		'labelTopRight',
	]);
	return (
		<div class={local.containerClass}>
			<label class="flex flex-col gap-1.5">
				<LabelRow label={local.label} labelTopRight={local.labelTopRight} />
				<input class={(local.class ?? '') + ' input w-full'} type="text" {...others} />
			</label>
		</div>
	);
};

export const TextArea: Component<
	ComponentProps<'textarea'> & {
		label?: string;
		labelTopRight?: string;
	}
> = (props) => {
	const [local, others] = splitProps(props, ['label', 'class', 'labelTopRight']);
	return (
		<div>
			<label class="flex flex-col gap-1.5">
				<LabelRow label={local.label} labelTopRight={local.labelTopRight} />
				<textarea {...others} class={(local.class ?? '') + ' textarea w-full'} />
			</label>
		</div>
	);
};

export const SelectInput: Component<
	ComponentProps<'select'> & {
		label?: string;
		labelTopRight?: string;
		labelBottomLeft?: JSXElement;
		children: JSXElement;
	}
> = (props) => {
	const [local, others] = splitProps(props, [
		'label',
		'labelBottomLeft',
		'class',
		'children',
		'labelTopRight',
	]);
	return (
		<div>
			<label class="flex flex-col gap-1.5">
				<LabelRow label={local.label} labelTopRight={local.labelTopRight} />
				<select class={(local.class ?? '') + ' select w-full'} {...others}>
					{local.children}
				</select>
				<Show when={local.labelBottomLeft}>
					<span class="text-base-content/60 text-xs">{local.labelBottomLeft}</span>
				</Show>
			</label>
		</div>
	);
};
