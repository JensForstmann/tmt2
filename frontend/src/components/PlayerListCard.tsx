import { Component, For, Show } from 'solid-js';
import { IMatch, IPlayer } from '../../../common';
import { t } from '../utils/locale';
import { Card } from './Card';
import { SideBadge } from './SideBadge';

export const PlayerListCard: Component<{
	match: IMatch;
}> = (props) => {
	const players = (team: IPlayer['team']) =>
		props.match.players.filter((p) => !p.isBot && p.team === team);
	const hasPlayers = () => props.match.players.some((p) => !p.isBot);

	return (
		<Card title={t('Players')}>
			<Show
				when={hasPlayers()}
				fallback={
					<p class="text-base-content/60 text-center text-sm">
						{t('No players have joined yet.')}
					</p>
				}
			>
				{/* the card is narrow next to the map, wide below it: two columns only if there is space */}
				<div class="@container">
					<div class="grid gap-x-6 gap-y-4 @lg:grid-cols-2">
						<Team name={props.match.teamA.name} players={players('TEAM_A')} />
						<Team name={props.match.teamB.name} players={players('TEAM_B')} />
						<Show when={players(null).length > 0}>
							<div class="@lg:col-span-2">
								<Team name={t('Not Assigned')} players={players(null)} />
							</div>
						</Show>
					</div>
				</div>
			</Show>
		</Card>
	);
};

const Team: Component<{ name: string; players: IPlayer[] }> = (props) => (
	<section class="min-w-0">
		<h3 class="text-base-content/70 mb-1 text-sm font-semibold wrap-break-word">
			{props.name}
		</h3>
		<Show
			when={props.players.length > 0}
			fallback={<p class="text-base-content/50 text-sm">–</p>}
		>
			<ul class="divide-base-content/10 divide-y">
				<For each={props.players}>{(player) => <PlayerRow player={player} />}</For>
			</ul>
		</Show>
	</section>
);

const PlayerRow: Component<{ player: IPlayer }> = (props) => (
	<li class="flex items-center gap-2 py-1.5">
		{/* fixed width, so that the names line up also for players without a side */}
		<span class="w-8 shrink-0">
			<Show when={props.player.side}>
				{(side) => <SideBadge side={side()} class="w-full" />}
			</Show>
		</span>
		<a
			class="min-w-0 flex-1 truncate"
			classList={{ 'text-base-content/50': !props.player.online }}
			href={`https://steamcommunity.com/profiles/${props.player.steamId64}`}
			target="_blank"
			title={props.player.name}
		>
			{props.player.name}
		</a>
		<span
			class="text-base-content/60 flex shrink-0 items-center gap-1.5 text-xs"
			title={props.player.online ? t('Online') : t('Offline')}
		>
			<span class={'status ' + (props.player.online ? 'status-success' : '')} />
			{props.player.online ? t('Online') : t('Offline')}
		</span>
	</li>
);
