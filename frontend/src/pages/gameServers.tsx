import { Component, Show, createEffect, createSignal } from 'solid-js';
import { createStore } from 'solid-js/store';
import {
	IManagedGameServer,
	IManagedGameServerCreateDto,
	IManagedGameServerUpdateDto,
	getErrorMessage,
} from '../../../common';
import { ManagedGameServerList } from '../components/ManagedGameServerList';
import { createFetcher } from '../utils/fetcher';
import { t } from '../utils/locale';
import { SvgAdd } from '../assets/Icons';
import { Card } from '../components/Card';
import { Loader } from '../components/Loader';
import { TextInput, CheckboxInput } from '../components/Inputs';
import { setGlobalErrorMessage } from '../App';

export const GameServersPage: Component = () => {
	const fetcher = createFetcher();
	const [data, setData] = createStore<{
		managedGameServers?: IManagedGameServer[];
	}>({});
	const [ip, setIp] = createSignal('');
	const [port, setPort] = createSignal(27015);
	const [rconPassword, setRconPassword] = createSignal('');
	const [canBeUsed, setCanBeUsed] = createSignal(true);

	createEffect(() => {
		fetcher<IManagedGameServer[]>('GET', `/api/gameservers`)
			.then((managedGameServers) => {
				setData('managedGameServers', managedGameServers);
			})
			.catch((err: unknown) => setGlobalErrorMessage(getErrorMessage(err)));
	});

	const createGameServer = async () => {
		const response = await fetcher<IManagedGameServer>('POST', '/api/gameservers', {
			ip: ip(),
			port: port(),
			rconPassword: rconPassword(),
			canBeUsed: canBeUsed(),
		} satisfies IManagedGameServerCreateDto);
		if (response) {
			setData('managedGameServers', (exi) => [...(exi ?? []), response]);
		}
	};

	const update = async (dto: IManagedGameServerUpdateDto) => {
		const response = await fetcher<IManagedGameServer>(
			'PATCH',
			`/api/gameservers/${dto.ip}/${dto.port}`,
			dto
		);
		if (response) {
			setData(
				'managedGameServers',
				(exi) => exi.ip === dto.ip && exi.port === dto.port,
				response
			);
		}
	};

	const remove = async (managedGameServer: IManagedGameServer) => {
		await fetcher<IManagedGameServer>(
			'DELETE',
			`/api/gameservers/${managedGameServer.ip}/${managedGameServer.port}`
		);
		setData('managedGameServers', (exi) =>
			exi?.filter(
				(exi) => exi.ip !== managedGameServer.ip || exi.port !== managedGameServer.port
			)
		);
	};

	const addGameServer = () => {
		createGameServer().catch((err: unknown) => setGlobalErrorMessage(getErrorMessage(err)));
	};

	return (
		<div class="grid gap-5 lg:grid-cols-[minmax(min-content,2fr)_minmax(18rem,1fr)] lg:items-start">
			<Card flush>
				<Show when={data.managedGameServers} fallback={<Loader />}>
					{(managedGameServers) => (
						<Show
							when={managedGameServers().length > 0}
							fallback={
								<div class="px-5 py-12 text-center">
									<p class="font-semibold">{t('No game servers yet.')}</p>
								</div>
							}
						>
							<div class="overflow-x-auto">
								<ManagedGameServerList
									managedGameServers={managedGameServers()}
									update={(dto) => {
										update(dto).catch((err: unknown) =>
											setGlobalErrorMessage(getErrorMessage(err))
										);
									}}
									delete={(managedGameServer) => {
										remove(managedGameServer).catch((err: unknown) =>
											setGlobalErrorMessage(getErrorMessage(err))
										);
									}}
								/>
							</div>
						</Show>
					)}
				</Show>
			</Card>

			<Card title={t('Add Game Server')} class="grid gap-4">
				<p class="text-base-content/70 text-sm">
					{t(
						'Game servers managed by TMT can be used to automatically assign them to new matches.'
					)}{' '}
					{t('Anonymous (not logged in) users can then also use them for their games.')}
				</p>
				<div class="grid grid-cols-[1fr_7rem] gap-4">
					<TextInput
						label={t('IP')}
						value={ip()}
						onInput={(e) => setIp(e.currentTarget.value)}
					/>
					<TextInput
						label={t('Port')}
						type="number"
						value={port()}
						onInput={(e) => setPort(parseInt(e.currentTarget.value))}
					/>
				</div>
				<TextInput
					label={t('RCON Password')}
					value={rconPassword()}
					onInput={(e) => setRconPassword(e.currentTarget.value)}
				/>
				<CheckboxInput
					label={t('Can be used for new matches?')}
					checked={canBeUsed()}
					onchange={(e) => setCanBeUsed(e.currentTarget.checked)}
				/>
				<div class="flex justify-end">
					<button class="btn btn-primary" onClick={addGameServer}>
						<SvgAdd />
						{t('Add Game Server')}
					</button>
				</div>
			</Card>
		</div>
	);
};
