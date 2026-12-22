import { Component, createSignal, Show } from 'solid-js';
import { createFetcher } from '../utils/fetcher';
import { t } from '../utils/locale';
import { SvgInfo } from '../assets/Icons';
import { ErrorComponent } from './ErrorComponent';
import { IMatch, getErrorMessage } from '../../../common';

export const NotLiveCard: Component<{
	match: IMatch;
}> = (props) => {
	const fetcher = createFetcher(() => props.match.tmtSecret);
	const reload = () => {
		location.reload();
	};

	const [reviveErrorMessage, setReviveErrorMessage] = createSignal('');
	const [isReviving, setIsReviving] = createSignal(false);
	const revive = () => {
		if (isReviving()) {
			return;
		}
		setIsReviving(true);
		setReviveErrorMessage('');
		fetcher('PATCH', `/api/matches/${props.match.id}/revive`)
			.then(reload)
			.catch((err: unknown) => {
				setReviveErrorMessage(getErrorMessage(err));
				setIsReviving(false);
			});
	};

	const [stopErrorMessage, setStopErrorMessage] = createSignal('');
	const stop = () => {
		fetcher('DELETE', `/api/matches/${props.match.id}`)
			.then(reload)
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
