import { A, AnchorProps } from '@solidjs/router';
import { Component, For, Match, Show, Switch } from 'solid-js';
import {
	SvgCheck,
	SvgInfo,
	SvgLanguage,
	SvgLogin,
	SvgLogout,
	SvgNotifications,
	SvgServer,
	SvgSettings,
	SvgTheme,
	SvgVolumeOff,
	SvgVolumeUp,
} from '../assets/Icons';
import logo from '../assets/logo.svg';
import { MatchesNeedingAttention } from '../pages/matches';
import {
	alertSoundOptions,
	currentAlertSound,
	getMatchesNeedingAttention,
	isSoundBlocked,
	playSound,
	setAlertSound,
} from '../utils/attentionAlert';
import { isLoggedIn } from '../utils/auth';
import { localeOptions, localeSetting, setLocale, t } from '../utils/locale';
import { currentTheme, setTheme } from '../utils/theme';

/** The dropdown stays open as long as it has the focus: close it when a page is opened. */
const closeDropdown = () => (document.activeElement as HTMLElement | null)?.blur();

const NavLink = (props: AnchorProps) => {
	return (
		<A {...props} class={'btn btn-ghost ' + (props.class ?? '')} activeClass="btn-active">
			{props.children}
		</A>
	);
};

/** One of several options of a submenu. A button, so that it can be reached with the keyboard. */
const MenuOption: Component<{
	label: string;
	isSelected: boolean;
	onSelect: () => void;
}> = (props) => (
	<li>
		<button aria-pressed={props.isSelected} onClick={() => props.onSelect()}>
			{props.label}
			<Show when={props.isSelected}>
				<span class="justify-self-end">
					<SvgCheck />
				</span>
			</Show>
		</button>
	</li>
);

export const NavBar: Component = () => {
	const attentionLabel = () => {
		const count = getMatchesNeedingAttention().length;
		return t('Matches needing Attention') + (count > 0 ? `: ${count}` : '');
	};
	return (
		<nav class="navbar bg-base-100/90 border-base-content/10 border-b px-4 backdrop-blur lg:px-8">
			<div class="navbar-start">
				<A href="/" class="flex items-center gap-2.5">
					<img class="h-9 w-auto" src={logo} alt="Logo" />
					{/* the short name everybody uses, the full name only where there is space */}
					<span class="flex flex-col leading-tight">
						<span class="text-base font-bold tracking-wide">TMT</span>
						<span class="text-base-content/60 hidden text-xs lg:block">
							Tournament Match Tracker
						</span>
					</span>
				</A>
			</div>
			<div class="navbar-center gap-1">
				<NavLink href="/matches">{t('Matches')}</NavLink>
				{/* too wide for phones: there it stays in the settings menu */}
				<Show when={isLoggedIn() === true}>
					<NavLink href="/gameservers" class="hidden sm:inline-flex">
						{t('Game Servers')}
					</NavLink>
				</Show>
			</div>
			<div class="navbar-end gap-1">
				<Show when={isSoundBlocked()}>
					<button
						class="btn btn-ghost btn-circle text-warning"
						title={t('Alert sound is blocked by the browser. Click to enable it.')}
						aria-label={t('Alert sound is blocked by the browser. Click to enable it.')}
						onClick={playSound}
					>
						<SvgVolumeOff />
					</button>
				</Show>
				<A
					tabindex="0"
					role="button"
					class="btn btn-ghost btn-circle"
					title={attentionLabel()}
					aria-label={attentionLabel()}
					href={'/matches?filter=' + encodeURIComponent(MatchesNeedingAttention.filter)}
				>
					<div class="indicator">
						<SvgNotifications />
						<Show when={getMatchesNeedingAttention().length}>
							<span class="badge badge-sm badge-error text-error-content indicator-item">
								{getMatchesNeedingAttention().length}
							</span>
						</Show>
					</div>
				</A>
				<div class="dropdown dropdown-end">
					<div
						tabindex="0"
						role="button"
						class="btn btn-ghost btn-circle"
						title={t('Settings')}
						aria-label={t('Settings')}
					>
						<SvgSettings />
					</div>
					<ul
						tabindex="-1"
						class="menu dropdown-content bg-base-100 rounded-box border-base-content/10 z-1 mt-3 max-h-[calc(100dvh-5rem)] w-52 flex-nowrap overflow-y-auto border p-2 shadow-lg"
					>
						<li>
							<details>
								<summary>
									<SvgTheme />
									{t('Theme')}
								</summary>
								<ul>
									<For
										each={[
											{ value: 'system' as const, label: 'System' },
											{ value: 'light' as const, label: 'Light' },
											{ value: 'dark' as const, label: 'Dark' },
										]}
									>
										{(option) => (
											<MenuOption
												label={t(option.label)}
												isSelected={currentTheme() === option.value}
												onSelect={() => setTheme(option.value)}
											/>
										)}
									</For>
								</ul>
							</details>
						</li>
						<li>
							<details>
								<summary>
									<SvgLanguage />
									{t('Language')}
								</summary>
								<ul>
									<For
										each={[
											{ value: 'system' as const, label: t('System') },
											...localeOptions,
										]}
									>
										{(option) => (
											<MenuOption
												label={option.label}
												isSelected={localeSetting() === option.value}
												onSelect={() => setLocale(option.value)}
											/>
										)}
									</For>
								</ul>
							</details>
						</li>
						<li>
							<details>
								<summary title={t('Play a sound when a match needs attention')}>
									<SvgVolumeUp />
									{t('Alert sound')}
								</summary>
								<ul>
									<For each={alertSoundOptions}>
										{(option) => (
											<MenuOption
												label={t(option.label)}
												isSelected={currentAlertSound() === option.value}
												onSelect={() => setAlertSound(option.value)}
											/>
										)}
									</For>
								</ul>
							</details>
						</li>
						<Show when={isLoggedIn() === true}>
							<li class="sm:hidden">
								<A href="/gameservers" onClick={closeDropdown}>
									<SvgServer />
									{t('Game Servers')}
								</A>
							</li>
						</Show>
						<li>
							<A href="/about" onClick={closeDropdown}>
								<SvgInfo />
								{t('About')}
							</A>
						</li>
						<li>
							<Switch>
								<Match when={isLoggedIn() === false}>
									<A href="/login" onClick={closeDropdown}>
										<SvgLogin /> {t('Login')}
									</A>
								</Match>
								<Match when={isLoggedIn() === true}>
									<A href="/logout" onClick={closeDropdown}>
										<SvgLogout /> {t('Logout')}
									</A>
								</Match>
							</Switch>
						</li>
					</ul>
				</div>
			</div>
		</nav>
	);
};
