import { Component, Show, createSignal, onCleanup } from 'solid-js';
import { IMatch, IMatchUpdateDto, getErrorMessage } from '../../../common';
import { createFetcher } from '../utils/fetcher';
import { t } from '../utils/locale';
import { getServerTime } from '../utils/serverTime';
import { SvgNotifications } from '../assets/Icons';
import { ErrorComponent } from './ErrorComponent';

const formatDuration = (ms: number) => {
	const minutes = Math.floor(Math.max(0, ms) / 60_000);
	if (minutes < 1) {
		return '< 1 min';
	}
	if (minutes < 60) {
		return `${minutes} min`;
	}
	return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};

export const NeedsAttentionCard: Component<{
	match: IMatch;
}> = (props) => {
	const fetcher = createFetcher(() => props.match.tmtSecret);

	// the server's clock, the flag is set with the server's time
	const [now, setNow] = createSignal(getServerTime());
	const interval = setInterval(() => setNow(getServerTime()), 5_000);
	onCleanup(() => clearInterval(interval));

	const [errorMessage, setErrorMessage] = createSignal('');
	const unsetNeedsAttention = () => {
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
