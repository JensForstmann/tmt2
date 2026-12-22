import { Component, createRenderEffect, createSignal, onCleanup, Show } from 'solid-js';
import { IMatch, IMatchMap, IPhaseTimer } from '../../../common';
import { t } from '../utils/locale';
import { getServerTime } from '../utils/serverTime';

const formatTime = (ms: number) => {
	const totalSeconds = Math.ceil(Math.max(0, ms) / 1000);
	const minutes = Math.floor(totalSeconds / 60);
	const seconds = totalSeconds % 60;
	return `${minutes}:${seconds.toString().padStart(2, '0')}`;
};

const Countdown: Component<{ endsAt: number }> = (props) => {
	const getTimeLeft = () => props.endsAt - getServerTime();
	const [timeLeft, setTimeLeft] = createSignal(0);
	createRenderEffect(() => setTimeLeft(getTimeLeft())); // update immediately if endsAt changes
	const interval = setInterval(() => setTimeLeft(getTimeLeft()), 200);
	onCleanup(() => clearInterval(interval));
	return <span class="tabular-nums">{formatTime(timeLeft())}</span>;
};

/** The phase timer of the current map, only while it is played (the timer of other maps is outdated). */
export const getVisiblePhaseTimer = (match: IMatch): IPhaseTimer | null => {
	const map = match.matchMaps[match.currentMap] as IMatchMap | undefined;
	return match.isLive && (map?.state === 'IN_PROGRESS' || map?.state === 'PAUSED')
		? map.phaseTimer
		: null;
};

export const PhaseTimer: Component<{
	match: IMatch;
	map: IMatchMap;
	timer: IPhaseTimer;
}> = (props) => {
	const isPaused = () => props.timer.phase === 'FREEZE_TIME' && props.map.state === 'PAUSED';

	const label = () => {
		if (isPaused()) {
			return t('Paused');
		}
		switch (props.timer.phase) {
			case 'FREEZE_TIME':
				return t('Freeze time');
			case 'TACTICAL_TIMEOUT': {
				const team =
					props.timer.timeoutTeam === 'TEAM_A' ? props.match.teamA : props.match.teamB;
				return `${t('Tactical timeout')} (${team.name})`;
			}
			case 'ROUND':
				return t('Round');
			case 'BOMB':
				return t('Bomb');
		}
	};

	return (
		<span classList={{ 'text-error': props.timer.phase === 'BOMB' }}>
			{label()}{' '}
			<Show when={!isPaused() && props.timer.endsAt}>
				{(endsAt) => <Countdown endsAt={endsAt()} />}
			</Show>
		</span>
	);
};
