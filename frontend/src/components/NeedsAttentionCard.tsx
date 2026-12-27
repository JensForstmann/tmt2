import { Component, Show, createSignal } from 'solid-js';
import { IMatch, IMatchUpdateDto, getErrorMessage } from '../../../common';
import { createFetcher } from '../utils/fetcher';
import { t } from '../utils/locale';
import { createServerClock, formatDuration } from '../utils/duration';
import { SvgNotifications } from '../assets/Icons';
import { ErrorComponent } from './ErrorComponent';

export const NeedsAttentionCard: Component<{
	match: IMatch;
}> = (props) => {
	const fetcher = createFetcher(() => props.match.tmtSecret);

	// the server's clock, the flag is set with the server's time
	const now = createServerClock(5_000);

	const [errorMessage, setErrorMessage] = createSignal('');
	const unsetNeedsAttention = () => {
		setErrorMessage('');
		fetcher('PATCH', `/api/matches/${props.match.id}`, {
			needsAttentionSince: null,
		} satisfies IMatchUpdateDto).catch((err: unknown) => setErrorMessage(getErrorMessage(err)));
	};

	return (
		<div>
			<div role="alert" class="alert alert-error alert-vertical sm:alert-horizontal">
				<SvgNotifications />
				<div>
					<h2 class="font-semibold">{t('Match needs attention')}</h2>
					<p class="text-sm">{t('An admin was called by a player.')}</p>
					<Show when={props.match.needsAttentionSince}>
						{(since) => (
							<p class="text-sm" title={new Date(since()).toLocaleString()}>
								{t('Waiting for')}{' '}
								<span class="font-semibold tabular-nums">
									{formatDuration(now() - since())}
								</span>
							</p>
						)}
					</Show>
				</div>
				<button class="btn btn-sm" onClick={unsetNeedsAttention}>
					{t('All is good. Reset attention flag.')}
				</button>
			</div>
			<ErrorComponent errorMessage={errorMessage()} />
		</div>
	);
};
