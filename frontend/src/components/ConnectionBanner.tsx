import { Component, Match, Switch, createEffect, createSignal, on, onCleanup } from 'solid-js';
import { webSocket } from '../App';
import { SvgCheck, SvgInfo } from '../assets/Icons';
import { t } from '../utils/locale';

/** Short interruptions (and the first connect) are not shown. */
const GRACE_PERIOD_MS = 2_000;
/** How long "Connected again" is shown. */
const RECONNECTED_MS = 2_000;

/** Shows when the live sync is interrupted: the data on the page is not live then. */
export const ConnectionBanner: Component = () => {
	const [isLost, setIsLost] = createSignal(false);
	const [isReconnected, setIsReconnected] = createSignal(false);
	let timeout: ReturnType<typeof setTimeout> | undefined;
	onCleanup(() => clearTimeout(timeout));

	createEffect(
		on(
			() => webSocket.state() === 'OPEN',
			(isOpen) => {
				clearTimeout(timeout);
				if (!isOpen) {
					// while reconnecting the state changes between CONNECTING and CLOSED: keep it shown
					if (!isLost()) {
						setIsReconnected(false);
						timeout = setTimeout(() => setIsLost(true), GRACE_PERIOD_MS);
					}
					return;
				}
				if (isLost()) {
					setIsLost(false);
					setIsReconnected(true);
					timeout = setTimeout(() => setIsReconnected(false), RECONNECTED_MS);
				}
			}
		)
	);

	const title = () => {
		if (webSocket.isServerShuttingDown()) {
			return t('TMT is restarting …');
		}
		if (!webSocket.hasConnected()) {
			return t('Cannot connect to TMT.');
		}
		return t('Connection to TMT lost.');
	};

	return (
		<Switch>
			<Match when={isLost()}>
				<div role="alert" class="bg-warning text-warning-content shadow-sm">
					<div class="container mx-auto flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm">
						<SvgInfo class="h-5 shrink-0" />
						<span class="font-semibold">{title()}</span>
						<span>
							{t('The data shown is not live.')} {t('Reconnecting …')}
						</span>
						<button
							class="btn btn-sm btn-ghost ml-auto border-current"
							onClick={() => webSocket.reconnect()}
						>
							{t('Reconnect now')}
						</button>
					</div>
				</div>
			</Match>
			<Match when={isReconnected()}>
				<div role="status" class="bg-success text-success-content shadow-sm">
					<div class="container mx-auto flex items-center gap-3 px-4 py-2 text-sm">
						<SvgCheck class="h-5 shrink-0" />
						<span class="font-semibold">{t('Connected again.')}</span>
					</div>
				</div>
			</Match>
		</Switch>
	);
};
