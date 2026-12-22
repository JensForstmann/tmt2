import { A, useParams } from '@solidjs/router';
import { Component, createMemo, createSignal, onMount, Show } from 'solid-js';
import {
	configVarToBoolean,
	configVarToInteger,
	parseConfigVar,
	getErrorMessage,
} from '../../../common';
import { SvgNavigateBefore } from '../assets/Icons';
import { ErrorComponent } from '../components/ErrorComponent';
import { GameServerCard, ITvServer } from '../components/GameServerCard';
import { RconServer } from '../components/Rcon';
import { createFetcher } from '../utils/fetcher';
import { t } from '../utils/locale';
import { setGlobalErrorMessage } from '../App';

const TV_SUFFIXES = ['', '1'];

const parseTvServer = (responses: string[], offset: number, suffix: string): ITvServer[] => {
	const enable = parseConfigVar(`tv_enable${suffix}`, responses[offset] ?? '');
	const portValue = parseConfigVar(`tv_port${suffix}`, responses[offset + 1] ?? '');
	const password = parseConfigVar(`tv_password${suffix}`, responses[offset + 2] ?? '');
	const delayValue = parseConfigVar(`tv_delay${suffix}`, responses[offset + 3] ?? '');
	if (enable === null || !configVarToBoolean(enable)) {
		return [];
	}
	if (portValue === null || password === null || delayValue === null) {
		return [];
	}
	const port = configVarToInteger(portValue);
	const delay = configVarToInteger(delayValue);
	if (port === null || delay === null) {
		return [];
	}
	return [{ port, password, delay }];
};

const GameServer: Component<{ ip: string; port: string }> = (props) => {
	const [serverPassword, setServerPassword] = createSignal('');
	const [tvServers, setTvServers] = createSignal<ITvServer[]>([]);
	const fetcher = createFetcher();

	onMount(() => {
		const tvCommands = TV_SUFFIXES.flatMap((suffix) => [
			`tv_enable${suffix}`,
			`tv_port${suffix}`,
			`tv_password${suffix}`,
			`tv_delay${suffix}`,
		]);
		fetcher<string[]>('POST', `/api/gameservers/${props.ip}/${props.port}`, [
			'sv_password',
			...tvCommands,
		])
			.then((response) => {
				const responses = response ?? [];
				setServerPassword(parseConfigVar('sv_password', responses[0] ?? '') ?? '');
				setTvServers(
					TV_SUFFIXES.flatMap((suffix, i) => parseTvServer(responses, 1 + i * 4, suffix))
				);
			})
			.catch((err: unknown) => setGlobalErrorMessage(getErrorMessage(err)));
	});

	return (
		<div class="space-y-5">
			<div class="flex items-center gap-3">
				<A href="/gameservers" class="btn btn-ghost btn-sm">
					<SvgNavigateBefore />
					{t('Game Servers')}
				</A>
				<h1 class="text-xl font-semibold tabular-nums">
					{props.ip}:{props.port}
				</h1>
			</div>
			{/* connect info first on small screens, but at the right (like all narrow columns) on large ones */}
			<div class="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(min-content,1fr)] xl:items-start">
				<div class="xl:order-2">
					<GameServerCard
						ip={props.ip}
						port={props.port}
						serverPassword={serverPassword()}
						tvServers={tvServers()}
					/>
				</div>
				<div class="xl:order-1">
					<RconServer ip={props.ip} port={props.port} />
				</div>
			</div>
		</div>
	);
};

export const GameServerPage: Component = () => {
	const params = useParams();
	const address = createMemo(() => {
		const [ip, port] = params.ipPort?.split(':', 2) ?? [];
		return ip && port ? { ip, port } : undefined;
	});

	return (
		<Show
			when={address()}
			keyed
			fallback={<ErrorComponent errorMessage={t('ip: port invalid')} />}
		>
			{(address) => <GameServer ip={address.ip} port={address.port} />}
		</Show>
	);
};
