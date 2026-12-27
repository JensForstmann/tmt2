import { Component, For, JSX, Show } from 'solid-js';
import { SvgThreeDotsVertical } from '../assets/Icons';
import { t } from '../utils/locale';

export const CardMenu: Component<{
	show: boolean;
	entries: (false | [JSX.Element, () => void])[];
}> = (props) => {
	return (
		<Show when={props.show}>
			<div class="dropdown dropdown-end">
				<button
					tabindex="0"
					class="btn btn-ghost btn-sm btn-square"
					title={t('Actions')}
					aria-label={t('Actions')}
				>
					<SvgThreeDotsVertical />
				</button>
				<ul
					tabindex="-1"
					class="dropdown-content menu bg-base-100 rounded-box border-base-content/10 z-10 mt-1 w-64 border p-2 shadow-lg"
				>
					<For each={props.entries}>
						{(entry) =>
							entry && (
								<li>
									<button
										onClick={() => {
											// the dropdown stays open as long as it has the focus
											(document.activeElement as HTMLElement | null)?.blur();
											entry[1]();
										}}
									>
										{entry[0]}
									</button>
								</li>
							)
						}
					</For>
				</ul>
			</div>
		</Show>
	);
};
