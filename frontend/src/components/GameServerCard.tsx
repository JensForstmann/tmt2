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

	// the steam:// link itself is not shown, only the console command with its copy button next to it, then the join button
	return (
		<div class="flex items-center gap-1">
			<code class="bg-base-200 rounded-field min-w-0 flex-1 px-3 py-1.5 text-sm wrap-anywhere">
				{command()}
			</code>
			<button
				class="btn btn-ghost btn-sm btn-square"
				title={t('Copy connect command')}
				aria-label={t('Copy connect command')}
				onClick={() => {
					copyToClipboard(command()).catch((err: unknown) =>
						setGlobalErrorMessage(getErrorMessage(err))
					);
				}}
			>
				<SvgCopyAll />
			</button>
			<a
				href={steamUrl()}
				class="btn btn-ghost btn-sm btn-square"
				title={t('Join with Steam')}
				aria-label={t('Join with Steam')}
			>
				<SvgOpenInNew />
			</a>
		</div>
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
		<Card title={t('Game Server')}>
			<ConnectInfo ipPort={`${props.ip}:${props.port}`} password={props.serverPassword} />
			<For each={props.tvServers}>
				{(tvServer, i) => (
					<>
						<h3 class="text-base-content/70 mt-4 mb-1 text-sm font-semibold">
							{tvLabel(tvServer, i())}
						</h3>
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
