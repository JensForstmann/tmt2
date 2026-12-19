import { useParams } from '@solidjs/router';
import { Component, createSignal, onMount } from 'solid-js';
import { configVarToBoolean, configVarToInteger, parseConfigVar } from '../../../common';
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

export const GameServerPage: Component = () => {
	const params = useParams();
	const parts = params.ipPort?.split(':', 2);
	const ip = parts?.[0];
	const port = parts?.[1];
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
		fetcher<string[]>('POST', `/api/gameservers/${ip}/${port}`, ['sv_password', ...tvCommands])
			.then((response) => {
				const responses = response ?? [];
				setServerPassword(parseConfigVar('sv_password', responses[0] ?? '') ?? '');
				setTvServers(
					TV_SUFFIXES.flatMap((suffix, i) => parseTvServer(responses, 1 + i * 4, suffix))
				);
			})
			.catch((err) => setGlobalErrorMessage(err + ''));
	});

	return !ip || !port ? (
		<ErrorComponent errorMessage={t('ip: port invalid')} />
	) : (
		<div class="space-y-5">
			<GameServerCard
				ip={ip}
				port={port}
				serverPassword={serverPassword()}
				tvServers={tvServers()}
			/>
			<RconServer ip={ip} port={port} />
		</div>
	);
};
