import { Component, createSignal, Show } from 'solid-js';
import { createFetcher } from '../utils/fetcher';
import { t } from '../utils/locale';
import { Card } from './Card';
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
		<Card class="text-center">
			<h2 class="text-lg font-bold">{t('Match is not live')}</h2>
			<p>{t('This match is not being supervised.')}</p>
			<ErrorComponent errorMessage={reviveErrorMessage()} />
			<div class="h-4" />
			<button class="btn" onClick={revive} disabled={isReviving()}>
				{t('Start Supervising')}
			</button>

			<Show when={!props.match.isStopped}>
				<div class="h-4" />
				<p>
					{t('This match was not stopped properly.')}
					<br />
					{t('The next time TMT starts, it will try to supervise it again.')}
					<br />
					{t('Stop it to prevent supervising retries.')}
				</p>
				<ErrorComponent errorMessage={stopErrorMessage()} />
				<div class="h-4" />
				<button class="btn" onClick={stop}>
					{t('Stop Supervising')}
				</button>
			</Show>
		</Card>
	);
};
