import { A } from '@solidjs/router';
import { Component, For, Show } from 'solid-js';
import { SvgClear, SvgNotifications } from '../assets/Icons';
import { alerts, closeAlert } from '../utils/attentionAlert';
import { t } from '../utils/locale';
import { getMatchLabel } from '../utils/matchLabel';

/** One message for each match which needs attention since the page was loaded. */
export const AttentionToasts: Component = () => (
	<Show when={alerts().length}>
		<div class="toast toast-end bottom-[var(--toast-bottom,1rem)] z-30 max-h-[calc(100dvh-6rem)] max-w-full overflow-y-auto whitespace-normal">
			<For each={alerts()}>
				{(alert) => (
					<div role="alert" class="alert alert-error flex w-80 max-w-full shadow-lg">
						<SvgNotifications class="h-6 w-6 shrink-0" />
						<A
							href={`/matches/${alert.matchId}`}
							class="min-w-0 grow"
							onClick={() => closeAlert(alert)}
						>
							<div class="font-semibold">{t('Match needs attention')}</div>
							<div class="text-sm wrap-break-word underline">
								{getMatchLabel(alert.matchId)}
							</div>
						</A>
						<button
							class="btn btn-ghost btn-sm btn-circle shrink-0"
							title={t('Close')}
							aria-label={t('Close')}
							onClick={() => closeAlert(alert)}
						>
							<SvgClear />
						</button>
					</div>
				)}
			</For>
		</div>
	</Show>
);
