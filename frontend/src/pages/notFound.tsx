import { A } from '@solidjs/router';
import { Component } from 'solid-js';
import { t } from '../utils/locale';

export const NotFoundPage: Component = () => {
	return (
		<div class="mx-auto max-w-md py-16 text-center">
			<p class="text-base-content/40 text-6xl font-bold tabular-nums">404</p>
			<h1 class="mt-4 text-2xl font-semibold">{t('Page not found')}</h1>
			<p class="text-base-content/70 mt-2">{t('There is no page at this address.')}</p>
			<A href="/" class="btn btn-primary mt-8">
				{t('Go to matches')}
			</A>
		</div>
	);
};
