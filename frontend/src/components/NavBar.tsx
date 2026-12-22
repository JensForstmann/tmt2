import { A, AnchorProps } from '@solidjs/router';
import { Component, Match, Show, Switch } from 'solid-js';
import { getVisibleMatches } from '../App';
import {
	SvgCheck,
	SvgInfo,
	SvgLogin,
	SvgLogout,
	SvgNotifications,
	SvgServer,
	SvgSettings,
	SvgTheme,
} from '../assets/Icons';
import logo from '../assets/logo.svg';
import { MatchesNeedingAttention } from '../pages/matches';
import { isLoggedIn } from '../utils/auth';
import { t } from '../utils/locale';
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

export const NavBar: Component = () => {
	const matchesNeedingAttention = () =>
		getVisibleMatches()?.filter((m) => m.data.isLive && m.data.needsAttentionSince);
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
				<A
					tabindex="0"
					role="button"
					class="btn btn-ghost btn-circle"
					href={'/matches?filter=' + encodeURIComponent(MatchesNeedingAttention.filter)}
				>
					<div class="indicator">
						<SvgNotifications />
						<Show when={matchesNeedingAttention()?.length}>
							<span class="badge badge-sm badge-error text-error-content indicator-item">
								{matchesNeedingAttention()?.length}
							</span>
						</Show>
					</div>
				</A>
				<div class="dropdown dropdown-end">
					<div tabindex="0" role="button" class="btn btn-ghost btn-circle">
						<SvgSettings />
					</div>
					<ul
						tabindex="-1"
						class="menu dropdown-content bg-base-100 rounded-box border-base-content/10 z-1 mt-3 w-52 border p-2 shadow-lg"
					>
						<li>
							<details>
								<summary>
									<SvgTheme />
									{t('Theme')}
								</summary>
								<ul>
									<li>
										<a onClick={() => setTheme('system')}>
											{t('System')}
											<Show when={currentTheme() === 'system'}>
												<span class="justify-self-end">
													<SvgCheck />
												</span>
											</Show>
										</a>
									</li>
									<li>
										<a onClick={() => setTheme('light')}>
											{t('Light')}
											<Show when={currentTheme() === 'light'}>
												<span class="justify-self-end">
													<SvgCheck />
												</span>
											</Show>
										</a>
									</li>
									<li>
										<a onClick={() => setTheme('dark')}>
											{t('Dark')}
											<Show when={currentTheme() === 'dark'}>
												<span class="justify-self-end">
													<SvgCheck />
												</span>
											</Show>
										</a>
									</li>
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
								<Match when={isLoggedIn() === undefined}>
									<a>{t('Connecting ...')}</a>
								</Match>
								<Match when={isLoggedIn() === false}>
									<a href="/login" onClick={closeDropdown}>
										<SvgLogin /> {t('Login')}
									</a>
								</Match>
								<Match when={isLoggedIn() === true}>
									<a href="/logout" onClick={closeDropdown}>
										<SvgLogout /> {t('Logout')}
									</a>
								</Match>
							</Switch>
						</li>
					</ul>
				</div>
			</div>
		</nav>
	);
};
