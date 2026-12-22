import { Component, createEffect, createSignal, For, JSX, onMount, Show } from 'solid-js';
import { getErrorMessage, IConfig, IDebugResponse } from '../../../common';
import { setGlobalErrorMessage } from '../App';
import { A } from '@solidjs/router';
import { SvgCheck, SvgOpenInNew } from '../assets/Icons';
import logo from '../assets/logo.svg';
import { Card } from '../components/Card';
import { isLoggedIn } from '../utils/auth';
import { createFetcher } from '../utils/fetcher';
import { t } from '../utils/locale';
import { getMatchLabel } from '../utils/matchLabel';

const GITHUB_URL = 'https://github.com/JensForstmann/tmt2';

const ExternalLink: Component<{ href: string; children: JSX.Element }> = (props) => (
	<a
		href={props.href}
		target="_blank"
		rel="noopener noreferrer"
		class="link link-hover text-link"
	>
		{props.children} <SvgOpenInNew class="inline-block" />
	</a>
);

const formatDate = (date: string | number | null) =>
	date === null ? t('unknown') : new Date(date).toLocaleString();

const Row: Component<{ label: string; children: JSX.Element }> = (props) => (
	<tr>
		<th class="text-base-content/60 w-px font-normal whitespace-nowrap">{props.label}</th>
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
			<div
				class="grid gap-5 lg:items-start"
				classList={{ 'lg:grid-cols-3': !!debug(), 'lg:grid-cols-2': !debug() }}
			>
				<Card class="flex flex-col items-start gap-3">
					<div class="flex items-center gap-3">
						<img class="h-12 w-auto" src={logo} alt="Logo" />
						{/* like the nav bar: the short name, the full name below */}
						<h1 class="flex flex-col leading-tight">
							<span class="text-2xl font-bold tracking-wide">TMT</span>
							<span class="text-base-content/60 text-sm font-normal">
								Tournament Match Tracker
							</span>
						</h1>
					</div>
					<p class="text-base-content/70 text-sm">
						{t(
							'Tracks Counter-Strike 2 matches: map election, ingame chat commands, live scoreboard, REST API and webhooks.'
						)}
					</p>
					<ExternalLink href={GITHUB_URL}>GitHub</ExternalLink>
				</Card>

				<Card title={t('Version')} flush>
					<table class="table table-sm">
						<tbody>
							<Row label={t('Version')}>
								<Show when={config()?.tmtVersion} fallback={t('unknown')}>
									{(version) => (
										<ExternalLink
											href={`${GITHUB_URL}/releases/tag/v${version()}`}
										>
											{version()}
										</ExternalLink>
									)}
								</Show>
							</Row>
							<Row label={t('Commit')}>
								<Show when={config()?.tmtCommitSha} fallback={t('unknown')}>
									{(sha) => (
										<span title={sha()}>
											<ExternalLink href={`${GITHUB_URL}/commit/${sha()}`}>
												<span class="font-mono">
													{sha().substring(0, 7)}
												</span>
											</ExternalLink>
										</span>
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
						<Card title={t('Configuration')} flush>
							<table class="table table-sm">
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
										<span class="font-mono">{`"${debug().tmtSayPrefix}"`}</span>
									</Row>
								</tbody>
							</table>
						</Card>
					)}
				</Show>
			</div>

			<Show when={debug()}>
				{(debug) => (
					<Card
						title={`${t('WebSocket Connections')} (${debug().webSockets.length})`}
						flush
					>
						<div class="overflow-x-auto">
							<table class="table table-sm">
								<thead>
									<tr>
										<th>{t('Address')}</th>
										<th>{t('Browser')}</th>
										<th>{t('Connected')}</th>
										<th>{t('Admin')}</th>
										<th>{t('Matches')}</th>
										<th class="text-right">{t('Buffered')}</th>
									</tr>
								</thead>
								<tbody>
									<For each={debug().webSockets}>
										{(ws) => (
											<tr class="hover:bg-base-200 align-top">
												<td class="whitespace-nowrap tabular-nums">
													{ws.ip}:{ws.port}
													<Show when={ws.forwardedFor}>
														<div class="text-base-content/60 text-xs">
															X-Forwarded-For: {ws.forwardedFor}
														</div>
													</Show>
												</td>
												<td class="text-base-content/70 max-w-md text-xs break-words">
													{ws.userAgent}
												</td>
												<td class="whitespace-nowrap">
													{formatDate(ws.connectedAt)}
												</td>
												<td>
													<Show when={ws.isGlobalAdmin}>
														<SvgCheck class="text-success h-5" />
													</Show>
												</td>
												<td>
													<div class="flex flex-col gap-0.5">
														<For each={ws.matchIds}>
															{(matchId) => (
																<A
																	href={`/matches/${matchId}`}
																	class="link link-hover text-link whitespace-nowrap"
																>
																	{getMatchLabel(matchId)}
																</A>
															)}
														</For>
													</div>
												</td>
												<td class="text-right tabular-nums">
													{ws.bufferedAmount}
												</td>
											</tr>
										)}
									</For>
								</tbody>
							</table>
						</div>
					</Card>
				)}
			</Show>
		</div>
	);
};
