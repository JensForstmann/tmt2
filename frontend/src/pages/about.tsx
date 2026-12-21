import { Component, createEffect, createSignal, For, JSX, onMount, Show } from 'solid-js';
import { getErrorMessage, IConfig, IDebugResponse } from '../../../common';
import { setGlobalErrorMessage } from '../App';
import { SvgOpenInNew } from '../assets/Icons';
import { Card } from '../components/Card';
import { isLoggedIn } from '../utils/auth';
import { createFetcher } from '../utils/fetcher';
import { t } from '../utils/locale';

const GITHUB_URL = 'https://github.com/JensForstmann/tmt2';

const ExternalLink: Component<{ href: string; children: JSX.Element }> = (props) => (
	<a href={props.href} target="_blank" rel="noopener noreferrer">
		{props.children} <SvgOpenInNew class="inline-block" />
	</a>
);

const formatDate = (date: string | number | null) =>
	date === null ? t('unknown') : new Date(date).toLocaleString();

const Row: Component<{ label: string; children: JSX.Element }> = (props) => (
	<tr>
		<th>{props.label}</th>
		<td class="break-all">{props.children}</td>
	</tr>
);

export const AboutPage: Component = () => {
	const fetcher = createFetcher();
	const [config, setConfig] = createSignal<IConfig>();
	const [debug, setDebug] = createSignal<IDebugResponse>();

	onMount(() => {
		fetcher<IConfig>('GET', '/api/config')
			.then(setConfig)
			.catch((err: unknown) => setGlobalErrorMessage(getErrorMessage(err)));
	});

	// only for logged-in users, otherwise the fetcher would lead to the login
	createEffect(() => {
		if (isLoggedIn() !== true) {
			setDebug(undefined);
			return;
		}
		fetcher<IDebugResponse>('GET', '/api/debug')
			.then(setDebug)
			.catch((err: unknown) => setGlobalErrorMessage(getErrorMessage(err)));
	});

	return (
		<div class="space-y-5">
			<Card class="py-6 text-center">
				<h1 class="text-3xl font-bold">Tournament MatchTracker</h1>
				<p class="py-4">
					{t(
						'Tracks Counter-Strike 2 matches: map election, ingame chat commands, live scoreboard, REST API and webhooks.'
					)}
				</p>
				<ExternalLink href={GITHUB_URL}>GitHub</ExternalLink>
			</Card>

			<Card>
				<table class="table">
					<tbody>
						<Row label={t('Version')}>
							<Show when={config()?.tmtVersion} fallback={t('unknown')}>
								{(version) => (
									<ExternalLink href={`${GITHUB_URL}/releases/tag/v${version()}`}>
										{version()}
									</ExternalLink>
								)}
							</Show>
						</Row>
						<Row label={t('Commit')}>
							<Show when={config()?.tmtCommitSha} fallback={t('unknown')}>
								{(sha) => (
									<ExternalLink href={`${GITHUB_URL}/commit/${sha()}`}>
										{sha()}
									</ExternalLink>
								)}
							</Show>
						</Row>
						<Row label={t('Image Build Time')}>
							{formatDate(config()?.tmtImageBuildTimestamp ?? null)}
						</Row>
					</tbody>
				</table>
			</Card>

			<Show when={debug()}>
				{(debug) => (
					<>
						<Card>
							<h2 class="text-xl font-bold">{t('Configuration')}</h2>
							<table class="table">
								<tbody>
									<Row label={t('Storage Folder')}>
										{debug().tmtStorageFolder}
									</Row>
									<Row label={t('Port')}>{debug().tmtPort}</Row>
									<Row label={t('Log Address')}>
										{config()?.tmtLogAddress ?? t('not set')}
									</Row>
									<Row label={t('Chat Prefix')}>
										{/* quoted, so that spaces at the end are visible */}
										{`"${debug().tmtSayPrefix}"`}
									</Row>
								</tbody>
							</table>
						</Card>
						<Card>
							<h2 class="text-xl font-bold">
								{t('WebSocket Connections')} ({debug().webSockets.length})
							</h2>
							<table class="table-zebra table">
								<thead>
									<tr>
										<th>{t('Address')}</th>
										<th>{t('Browser')}</th>
										<th>{t('Connected')}</th>
										<th>{t('Admin')}</th>
										<th>{t('Matches')}</th>
										<th>{t('Buffered')}</th>
									</tr>
								</thead>
								<tbody>
									<For each={debug().webSockets}>
										{(ws) => (
											<tr>
												<td>
													{ws.ip}:{ws.port}
													<Show when={ws.forwardedFor}>
														<br />
														X-Forwarded-For: {ws.forwardedFor}
													</Show>
												</td>
												<td class="break-all">{ws.userAgent}</td>
												<td>{formatDate(ws.connectedAt)}</td>
												<td>{ws.isGlobalAdmin ? '✓' : ''}</td>
												<td class="break-all">{ws.matchIds.join(', ')}</td>
												<td>{ws.bufferedAmount}</td>
											</tr>
										)}
									</For>
								</tbody>
							</table>
						</Card>
					</>
				)}
			</Show>
		</div>
	);
};
