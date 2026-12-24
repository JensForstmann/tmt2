import { Component, For, Show } from 'solid-js';
import { t } from '../utils/locale';

// CS2 in-game icons: https://github.com/Juknum/counter-strike-icons/blob/main/cs2/panorama/images/icons/equipment
// Kept as files instead of components (like in Cs2Icons.tsx): together they are about 600 KB,
// too much for the main bundle. As files, the browser loads only the icons that are shown.
const ICON_URLS = import.meta.glob<string>('../assets/cs2-equipment/*.svg', {
	query: '?url',
	import: 'default',
	eager: true,
});
/** undefined for unknown names, e.g. new weapons */
export const equipmentIconUrl = (name: string) =>
	(ICON_URLS as Partial<typeof ICON_URLS>)[`../assets/cs2-equipment/${name}.svg`];

/** names as in the game logs (without "weapon_"), with the names shown in game */
const PRIMARY_WEAPONS: Record<string, string> = {
	mac10: 'MAC-10',
	mp9: 'MP9',
	mp7: 'MP7',
	mp5sd: 'MP5-SD',
	ump45: 'UMP-45',
	p90: 'P90',
	bizon: 'PP-Bizon',
	galilar: 'Galil AR',
	famas: 'FAMAS',
	ak47: 'AK-47',
	m4a1: 'M4A4',
	m4a1_silencer: 'M4A1-S',
	sg556: 'SG 553',
	aug: 'AUG',
	ssg08: 'SSG 08',
	awp: 'AWP',
	g3sg1: 'G3SG1',
	scar20: 'SCAR-20',
	nova: 'Nova',
	xm1014: 'XM1014',
	sawedoff: 'Sawed-Off',
	mag7: 'MAG-7',
	m249: 'M249',
	negev: 'Negev',
};
const PISTOLS: Record<string, string> = {
	glock: 'Glock-18',
	hkp2000: 'P2000',
	usp_silencer: 'USP-S',
	p250: 'P250',
	elite: 'Dual Berettas',
	fiveseven: 'Five-SeveN',
	tec9: 'Tec-9',
	cz75a: 'CZ75-Auto',
	deagle: 'Desert Eagle',
	revolver: 'R8 Revolver',
};
/** in the order of the in-game HUD; translated at render time */
const GRENADES: Record<string, string> = {
	hegrenade: 'HE Grenade',
	flashbang: 'Flashbang',
	smokegrenade: 'Smoke Grenade',
	molotov: 'Molotov',
	incgrenade: 'Incendiary Grenade',
	decoy: 'Decoy Grenade',
};
const GRENADE_ORDER = Object.keys(GRENADES);
/** undefined for unknown names, e.g. new weapons */
const WEAPON_TITLES: Partial<Record<string, string>> = { ...PRIMARY_WEAPONS, ...PISTOLS };

/** What only appears in the kill feed; translated at render time */
const OTHER_TITLES: Partial<Record<string, string>> = {
	knife: 'Knife',
	knife_t: 'Knife',
	inferno: 'Fire',
	planted_c4: 'Bomb',
	taser: 'Zeus x27',
};

export const getWeaponTitle = (name: string) =>
	WEAPON_TITLES[name] ??
	t((GRENADES as Partial<typeof GRENADES>)[name] ?? OTHER_TITLES[name] ?? name);

/** "left buyzone with" logs "WEAPON_AK47", "picked up" just "AK47" */
const toName = (item: string) => item.toLowerCase().replace(/^weapon_/, '');

const EquipmentIcon: Component<{ name: string; title: string; class: string }> = (props) => (
	<span
		role="img"
		aria-label={props.title}
		title={props.title}
		// the icon as mask: it takes the text color, like the other icons
		class={`inline-block shrink-0 bg-current ${props.class}`}
		style={{
			mask: `url("${equipmentIconUrl(props.name) ?? ''}") left center / contain no-repeat`,
		}}
	/>
);

/**
 * The main weapon (the primary weapon, otherwise the pistol) and the grenades of a player.
 * Dropped weapons stay listed until the player leaves the buy zone again: the game server logs no line for them.
 */
export const Equipment: Component<{ items: string[] }> = (props) => {
	const names = () => props.items.map(toName);
	// the last one is the most recently picked up
	const mainWeapon = () =>
		names().findLast((name) => name in PRIMARY_WEAPONS) ??
		names().findLast((name) => name in PISTOLS);
	const grenades = () =>
		names()
			.filter((name) => name in GRENADES)
			.sort((a, b) => GRENADE_ORDER.indexOf(a) - GRENADE_ORDER.indexOf(b));

	return (
		<div class="flex items-center gap-1">
			{/* fixed width: the grenades of all players start at the same position */}
			<span class="inline-flex w-14 shrink-0">
				<Show when={mainWeapon()}>
					{(name) => (
						<EquipmentIcon
							name={name()}
							title={WEAPON_TITLES[name()] ?? name()}
							class="h-4 w-14"
						/>
					)}
				</Show>
			</span>
			<For each={grenades()}>
				{(name) => <EquipmentIcon name={name} title={t(GRENADES[name])} class="size-4" />}
			</For>
		</div>
	);
};
