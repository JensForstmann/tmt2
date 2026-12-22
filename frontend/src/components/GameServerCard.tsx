import { Component, For } from 'solid-js';
import { IMatch, getErrorMessage } from '../../../common';
import { SvgCopyAll, SvgOpenInNew } from '../assets/Icons';
import { copyToClipboard } from '../utils/copyToClipboard';
import { t } from '../utils/locale';
import { Card } from './Card';
import { setGlobalErrorMessage } from '../App';

export interface ITvServer {
	port: number;
	password: string;
	delay: number;
}

const ConnectInfo: Component<{
	ipPort: string;
	password: string;
}> = (props) => {
	const steamUrl = () => `steam://connect/${props.ipPort}?appid=730/${props.password}`;
	const command = () =>
		(props.password ? `password "${props.password}"; ` : '') + `connect ${props.ipPort}`;

	return (
		<p>
			<a href={steamUrl()} class="link link-hover text-link">
				{steamUrl()} <SvgOpenInNew class="inline-block" />
			</a>
			<br />
			<span class="align-middle">{command()}</span>
			<button
				class="btn ml-1 align-middle"
				onClick={() => {
					copyToClipboard(command()).catch((err: unknown) =>
						setGlobalErrorMessage(getErrorMessage(err))
					);
				}}
			>
				<SvgCopyAll />
			</button>
		</p>
	);
};

export const GameServerCard: Component<{
	ip: string;
	port: string | number;
	serverPassword: string;
	tvServers: ITvServer[];
}> = (props) => {
	const tvLabel = (tvServer: ITvServer, index: number) =>
		'CSTV' +
		(props.tvServers.length > 1 ? ` ${index + 1}` : '') +
		` (${tvServer.delay} ${t('s delay')})`;

	return (
		<Card title={t('Game Server')} class="text-center">
			<ConnectInfo ipPort={`${props.ip}:${props.port}`} password={props.serverPassword} />
			<For each={props.tvServers}>
				{(tvServer, i) => (
					<>
						<h3 class="mt-3 font-bold">{tvLabel(tvServer, i())}</h3>
						<ConnectInfo
							ipPort={`${props.ip}:${tvServer.port}`}
							password={tvServer.password}
						/>
					</>
				)}
			</For>
		</Card>
	);
};

const toTvServer = (
	port: number | null,
	password: string | null,
	delay: number | null
): ITvServer[] =>
	port === null || password === null || delay === null ? [] : [{ port, password, delay }];

export const MatchGameServerCard: Component<{
	match: IMatch;
}> = (props) => {
	return (
		<GameServerCard
			ip={props.match.gameServer.ip}
			port={props.match.gameServer.port}
			serverPassword={props.match.serverPassword}
			tvServers={[
				...toTvServer(props.match.tvPort, props.match.tvPassword, props.match.tvDelay),
				...toTvServer(props.match.tvPort1, props.match.tvPassword1, props.match.tvDelay1),
			]}
		/>
	);
};
