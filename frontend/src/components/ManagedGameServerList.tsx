import { A } from '@solidjs/router';
import { Component, For, Show, createSignal } from 'solid-js';
import { IManagedGameServer, IManagedGameServerUpdateDto } from '../../../common';
import { SvgClear, SvgDelete, SvgTerminal, SvgVisiblity, SvgVisiblityOff } from '../assets/Icons';
import { t } from '../utils/locale';
import { getMatchLabel } from '../utils/matchLabel';
import { mustConfirm } from '../utils/mustConfirm';

/** Hidden until the eye is clicked, so that the passwords are not on the screen all the time. */
const Secret: Component<{ value: string }> = (props) => {
	const [visible, setVisible] = createSignal(false);
	return (
		<span class="inline-flex items-center gap-1">
			<span class="font-mono">{visible() ? props.value : '••••••••'}</span>
			<button
				class="btn btn-ghost btn-xs btn-square"
				title={visible() ? t('Hide') : t('Show')}
				onClick={() => setVisible((v) => !v)}
			>
				{visible() ? <SvgVisiblityOff class="h-4" /> : <SvgVisiblity class="h-4" />}
			</button>
		</span>
	);
};

export const ManagedGameServerList: Component<{
	managedGameServers: IManagedGameServer[];
	delete: (managedGameServer: IManagedGameServer) => void;
	update: (managedGameServer: IManagedGameServerUpdateDto) => void;
}> = (props) => {
	return (
		<table class="table table-sm">
			<thead>
				<tr>
					<th>{t('#')}</th>
					<th>{t('Game Server')}</th>
					<th>{t('RCON Password')}</th>
					<th>{t('Can Be Used?')}</th>
					<th>{t('Used By')}</th>
					<th class="text-right">{t('Actions')}</th>
				</tr>
			</thead>
			<tbody>
				<For each={props.managedGameServers}>
					{(managedGameServer, i) => (
						<tr class="hover:bg-base-200">
							<td class="text-base-content/60 tabular-nums">{i() + 1}</td>
							<td class="font-medium whitespace-nowrap tabular-nums">
								{managedGameServer.ip}:{managedGameServer.port}
							</td>
							<td>
								<Secret value={managedGameServer.rconPassword} />
							</td>
							<td>
								<input
									type="checkbox"
									class="toggle toggle-sm toggle-success"
									checked={managedGameServer.canBeUsed}
									title={t('Can be used for new matches?')}
									onChange={(e) =>
										props.update({
											...managedGameServer,
											canBeUsed: e.currentTarget.checked,
										})
									}
								/>
							</td>
							<td>
								<Show
									when={managedGameServer.usedBy}
									fallback={<span class="text-base-content/40">–</span>}
								>
									{(usedBy) => (
										<span class="inline-flex items-center gap-1">
											<A
												href={`/matches/${usedBy()}`}
												class="link link-hover text-link"
											>
												{getMatchLabel(usedBy())}
											</A>
											<button
												class="btn btn-ghost btn-xs btn-square"
												title={t('Release game server')}
												onClick={() =>
													props.update({
														...managedGameServer,
														usedBy: null,
													})
												}
											>
												<SvgClear class="h-4" />
											</button>
										</span>
									)}
								</Show>
							</td>
							<td class="text-right whitespace-nowrap">
								<A
									href={`/gameservers/${managedGameServer.ip}:${managedGameServer.port}`}
									class="btn btn-ghost btn-sm btn-square"
									title={t('RCON')}
								>
									<SvgTerminal />
								</A>
								<button
									class="btn btn-ghost btn-sm btn-square text-error"
									title={t('Delete')}
									onClick={mustConfirm(() => props.delete(managedGameServer), {
										title: t('Delete this game server?'),
										subject: `${managedGameServer.ip}:${managedGameServer.port}`,
										description: (
											<>
												<p>
													{t(
														'TMT will no longer use it for new matches.'
													)}
												</p>
												<p>
													{t(
														'Matches already running on it are not affected.'
													)}
												</p>
											</>
										),
										confirmLabel: t('Delete'),
									})}
								>
									<SvgDelete />
								</button>
							</td>
						</tr>
					)}
				</For>
			</tbody>
		</table>
	);
};
