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

/** Countdown, stopped at the end of the round. */
const Time: Component<{ timer: IPhaseTimer }> = (props) => (
	<Show when={props.timer.roundEnd} fallback={<Countdown endsAt={props.timer.endsAt ?? 0} />}>
		{(roundEnd) => <span class="tabular-nums">{formatTime(roundEnd().timeLeft ?? 0)}</span>}
	</Show>
);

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
		switch (props.timer.roundEnd?.reason) {
			case 'BOMB_DEFUSED':
				return t('Bomb defused');
			case 'BOMB_EXPLODED':
				return t('Bomb exploded');
		}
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

	const isBomb = () => props.timer.phase === 'BOMB';

	const hasTime = () => {
		const { endsAt, roundEnd } = props.timer;
		return roundEnd
			? roundEnd.timeLeft !== null && roundEnd.reason !== 'BOMB_EXPLODED'
			: endsAt !== null && !isPaused();
	};

	/** color of the side which won the round until the next one, red while the bomb is ticking */
	const color = () => {
		const { roundEnd } = props.timer;
		if (roundEnd?.winner) {
			return roundEnd.winner === 'CT' ? 'text-ct-fg' : 'text-t-fg';
		}
		return isBomb() && !roundEnd ? 'text-error' : undefined;
	};

	return (
		<Show
			when={props.large}
			fallback={
				<span class={color()}>
					{label()}{' '}
					<Show when={hasTime()}>
						<Time timer={props.timer} />
					</Show>
				</span>
			}
		>
			{/* always the same height, so the scoreboard below doesn't jump */}
			<div class={`flex min-h-13 flex-col justify-center text-center ${color() ?? ''}`}>
				<Show when={hasTime()}>
					<div class="text-xs font-semibold tracking-wide uppercase opacity-70">
						{label()}
					</div>
				</Show>
				<div
					class="flex items-center justify-center gap-2"
					classList={{
						'text-3xl font-bold': hasTime(),
						'text-xl font-semibold': !hasTime(),
					}}
				>
					<Show when={isBomb()}>
						<SvgBombC4 class="size-7" />
					</Show>
					{/* without a time (paused, exploded, unknown round time) the label is the large text */}
					<Show when={hasTime()} fallback={label()}>
						<Time timer={props.timer} />
					</Show>
				</div>
			</div>
		</Show>
	);
};
