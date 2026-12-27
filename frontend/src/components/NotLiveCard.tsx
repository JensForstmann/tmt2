import { Component, createSignal, Show } from 'solid-js';
import { createFetcher } from '../utils/fetcher';
import { t } from '../utils/locale';
import { SvgInfo } from '../assets/Icons';
import { ErrorComponent } from './ErrorComponent';
import { IMatch, getErrorMessage } from '../../../common';
import { fetchMatch } from '../App';

export const NotLiveCard: Component<{
	match: IMatch;
	/**
	 * Loads the match again after it was revived or stopped: not every change arrives as an event.
	 * Default: the match in the global store.
	 */
	refetch?: () => Promise<unknown>;
}> = (props) => {
	const fetcher = createFetcher(() => props.match.tmtSecret);
	const refetch = () => props.refetch?.() ?? fetchMatch(props.match.id, props.match.tmtSecret);

	const [reviveErrorMessage, setReviveErrorMessage] = createSignal('');
	const [isReviving, setIsReviving] = createSignal(false);
	const revive = () => {
		if (isReviving()) {
			return;
		}
		setIsReviving(true);
		setReviveErrorMessage('');
		fetcher('PATCH', `/api/matches/${props.match.id}/revive`)
			.then(refetch)
			.catch((err: unknown) => setReviveErrorMessage(getErrorMessage(err)))
			.finally(() => setIsReviving(false));
	};

	const [stopErrorMessage, setStopErrorMessage] = createSignal('');
	const stop = () => {
		setStopErrorMessage('');
		fetcher('DELETE', `/api/matches/${props.match.id}`)
			.then(refetch)
			.catch((err: unknown) => setStopErrorMessage(getErrorMessage(err)));
	};

	return (
		<div>
			<div role="alert" class="alert alert-warning alert-vertical sm:alert-horizontal">
				<SvgInfo />
				<div>
					<h2 class="font-semibold">{t('Match is not live')}</h2>
					<p class="text-sm">{t('This match is not being supervised.')}</p>
					<Show when={!props.match.isStopped}>
						<p class="mt-2 text-sm">
							{t('This match was not stopped properly.')}{' '}
							{t('The next time TMT starts, it will try to supervise it again.')}{' '}
							{t('Stop it to prevent supervising retries.')}
						</p>
					</Show>
				</div>
				<div class="flex flex-wrap gap-2">
					<button class="btn btn-sm" onClick={revive} disabled={isReviving()}>
						{t('Start Supervising')}
					</button>
					<Show when={!props.match.isStopped}>
						<button class="btn btn-sm" onClick={stop}>
							{t('Stop Supervising')}
						</button>
					</Show>
				</div>
			</div>
			<ErrorComponent errorMessage={reviveErrorMessage()} />
			<ErrorComponent errorMessage={stopErrorMessage()} />
		</div>
	);
};
