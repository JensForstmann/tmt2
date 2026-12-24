import { Component, For, Show } from 'solid-js';
import { KillEvent, KillFeedPlayer } from '../../../common';
import { getKillFeed } from '../utils/killFeed';
import { t } from '../utils/locale';
import { equipmentIconUrl, getWeaponTitle } from './Equipment';

// CS2 in-game icons: https://github.com/Juknum/counter-strike-icons/blob/main/cs2/panorama/images/hud/deathnotice
// (flashbang_assist: icons/equipment)
const ICON_URLS = import.meta.glob<string>('../assets/cs2-deathnotice/*.svg', {
	query: '?url',
	import: 'default',
	eager: true,
});

const MAX_ENTRIES = 6;

/**
 * Kills of the last seconds, like in the top right corner of the game. It starts in the header of a
 * card, at the left of its menu, and doesn't take any space: further kills cover what is below.
 */
export const KillFeed: Component<{ matchId: string }> = (props) => (
	// clicks go through to what is behind it
	<div
		class="pointer-events-none absolute top-2.5 right-15 z-1 flex max-w-[calc(100%-4.5rem)] flex-col items-end gap-1"
		role="log"
		aria-live="off"
		aria-label={t('Kill Feed')}
	>
		<For each={getKillFeed(props.matchId).slice(-MAX_ENTRIES)}>
			{(entry) => (
				// always dark like in the game: the icons are white and the colors of the sides are pale
				<div class="animate-kill-feed rounded-field flex max-w-full items-center gap-1.5 bg-black/80 px-2 py-1 text-xs sm:gap-2 sm:px-2.5 sm:text-sm font-semibold text-white">
					<Show when={entry.kill.attackerBlind}>
						<Icon name="blind_kill" title={t('Attacker blind')} />
					</Show>
					<Show when={entry.kill.killer}>
						{(killer) => <PlayerName player={killer()} />}
					</Show>
					<Show when={entry.assist}>
						{(assist) => (
							<>
								<span>+</span>
								<Show when={assist().isFlashAssist}>
									<Icon name="flashbang_assist" title={t('Flash assist')} />
								</Show>
								<PlayerName player={assist().assister} />
							</>
						)}
					</Show>
					<Show when={entry.kill.attackerInAir}>
						<Icon name="inairkill" title={t('In the air')} />
					</Show>
					<Weapon weapon={entry.kill.weapon} />
					<Details kill={entry.kill} />
					<PlayerName player={entry.kill.victim} />
				</div>
			)}
		</For>
	</div>
);

const Icon: Component<{ name: string; title: string }> = (props) => (
	<img
		class="h-3.5 shrink-0 sm:h-4"
		src={ICON_URLS[`../assets/cs2-deathnotice/${props.name}.svg`]}
		alt={props.title}
	/>
);

const PlayerName: Component<{ player: KillFeedPlayer }> = (props) => (
	<span
		class="truncate"
		classList={{ 'text-ct': props.player.side === 'CT', 'text-t': props.player.side === 'T' }}
	>
		{props.player.name}
	</span>
);

const Weapon: Component<{ weapon: string }> = (props) => {
	const name = () => {
		if (/^(knife|bayonet)/.test(props.weapon)) {
			return props.weapon === 'knife_t' ? 'knife_t' : 'knife';
		}
		return props.weapon.replace(/_off$/, ''); // silencer removed
	};
	return (
		<Show
			when={props.weapon !== 'world'}
			fallback={<Icon name="icon_suicide" title={t('Suicide')} />}
		>
			<Show when={equipmentIconUrl(name())} fallback={<span>{props.weapon}</span>}>
				{(url) => (
					<img class="h-3.5 shrink-0 sm:h-4" src={url()} alt={getWeaponTitle(name())} />
				)}
			</Show>
		</Show>
	);
};

const Details: Component<{ kill: KillEvent }> = (props) => (
	<>
		<Show when={props.kill.noScope}>
			<Icon name="noscope" title={t('No scope')} />
		</Show>
		<Show when={props.kill.throughSmoke}>
			<Icon name="smoke_kill" title={t('Through smoke')} />
		</Show>
		<Show when={props.kill.penetrated}>
			<Icon name="penetrate" title={t('Wallbang')} />
		</Show>
		<Show when={props.kill.headShot}>
			<Icon name="icon_headshot" title={t('Headshot')} />
		</Show>
	</>
);
