import { Component, createRenderEffect, createSignal, onCleanup, Show } from 'solid-js';
import { IMatch, IMatchMap, IPhaseTimer } from '../../../common';
import { SvgBombC4 } from '../assets/Cs2Icons';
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
	/** large countdown with the label above it, like the clock of the in-game HUD (default: one line of text) */
	large?: boolean;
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

	const endsAt = () => (isPaused() ? null : props.timer.endsAt);
	const isBomb = () => props.timer.phase === 'BOMB';

	return (
		<Show
			when={props.large}
			fallback={
				<span classList={{ 'text-error': isBomb() }}>
					{label()}{' '}
					<Show when={endsAt()}>{(endsAt) => <Countdown endsAt={endsAt()} />}</Show>
				</span>
			}
		>
			<div class="text-center" classList={{ 'text-error': isBomb() }}>
				{/* without a countdown (paused, unknown round time) the label is the large text */}
				<Show when={endsAt()} fallback={<div class="text-xl font-semibold">{label()}</div>}>
					{(endsAt) => (
						<>
							<div class="text-xs font-semibold tracking-wide uppercase opacity-70">
								{label()}
							</div>
							<div class="flex items-center justify-center gap-2 text-3xl font-bold">
								<Show when={isBomb()}>
									<SvgBombC4 class="size-7" />
								</Show>
								<Countdown endsAt={endsAt()} />
							</div>
						</>
					)}
				</Show>
			</div>
		</Show>
	);
};
