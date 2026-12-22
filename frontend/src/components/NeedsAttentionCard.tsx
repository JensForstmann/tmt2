import { Component, createSignal } from 'solid-js';
import { IMatch, IMatchUpdateDto, getErrorMessage } from '../../../common';
import { createFetcher } from '../utils/fetcher';
import { t } from '../utils/locale';
import { SvgNotifications } from '../assets/Icons';
import { ErrorComponent } from './ErrorComponent';

export const NeedsAttentionCard: Component<{
	match: IMatch;
}> = (props) => {
	const fetcher = createFetcher(() => props.match.tmtSecret);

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
				</div>
				<button class="btn btn-sm" onClick={unsetNeedsAttention}>
					{t('All is good. Reset attention flag.')}
				</button>
			</div>
			<ErrorComponent errorMessage={errorMessage()} />
		</div>
	);
};
