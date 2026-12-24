import { Side } from './types';

interface Weapon {
	price: number;
	/** health damage of a body hit against an armored player */
	damage: number;
	/** how good the weapon is in a duel */
	power: number;
	killReward: number;
}

/** names as in the game logs, prices and rewards as in the game */
export const WEAPONS: Record<string, Weapon | undefined> = {
	knife: { price: 0, damage: 34, power: 0.2, killReward: 1500 },
	knife_t: { price: 0, damage: 34, power: 0.2, killReward: 1500 },
	glock: { price: 0, damage: 14, power: 0.8, killReward: 300 },
	hkp2000: { price: 0, damage: 17, power: 0.9, killReward: 300 },
	usp_silencer: { price: 0, damage: 17, power: 0.95, killReward: 300 },
	p250: { price: 300, damage: 24, power: 1.1, killReward: 300 },
	deagle: { price: 700, damage: 49, power: 1.3, killReward: 300 },
	tec9: { price: 500, damage: 29, power: 1.15, killReward: 300 },
	fiveseven: { price: 500, damage: 28, power: 1.15, killReward: 300 },
	mac10: { price: 1050, damage: 17, power: 1.5, killReward: 600 },
	mp9: { price: 1250, damage: 16, power: 1.6, killReward: 600 },
	xm1014: { price: 2000, damage: 60, power: 1.6, killReward: 900 },
	galilar: { price: 1800, damage: 23, power: 2, killReward: 300 },
	famas: { price: 1950, damage: 21, power: 2, killReward: 300 },
	ssg08: { price: 1700, damage: 74, power: 1.7, killReward: 300 },
	ak47: { price: 2700, damage: 27, power: 2.6, killReward: 300 },
	m4a1: { price: 2900, damage: 23, power: 2.5, killReward: 300 },
	m4a1_silencer: { price: 2900, damage: 27, power: 2.5, killReward: 300 },
	sg556: { price: 3000, damage: 30, power: 2.6, killReward: 300 },
	aug: { price: 3300, damage: 25, power: 2.5, killReward: 300 },
	awp: { price: 4750, damage: 115, power: 3, killReward: 100 },
};

const UNKNOWN_WEAPON: Weapon = { price: 0, damage: 20, power: 1, killReward: 300 };
export const getWeapon = (name: string) => WEAPONS[name] ?? UNKNOWN_WEAPON;

export const RIFLES: Record<Side, [string, ...string[]]> = {
	CT: ['m4a1', 'm4a1_silencer', 'm4a1_silencer', 'm4a1', 'aug'],
	TERRORIST: ['ak47', 'ak47', 'ak47', 'ak47', 'sg556'],
};
export const CHEAP_WEAPONS: Record<Side, [string, ...string[]]> = {
	CT: ['famas', 'mp9', 'mp9', 'ssg08', 'xm1014'],
	TERRORIST: ['galilar', 'mac10', 'mac10', 'ssg08'],
};
export const PISTOLS: Record<Side, [string, ...string[]]> = {
	CT: ['p250', 'deagle', 'fiveseven'],
	TERRORIST: ['p250', 'deagle', 'tec9'],
};
export const GRENADES: Record<Side, { name: string; price: number }[]> = {
	CT: [
		{ name: 'smokegrenade', price: 300 },
		{ name: 'flashbang', price: 200 },
		{ name: 'hegrenade', price: 300 },
		{ name: 'incgrenade', price: 500 },
	],
	TERRORIST: [
		{ name: 'smokegrenade', price: 300 },
		{ name: 'flashbang', price: 200 },
		{ name: 'molotov', price: 400 },
		{ name: 'hegrenade', price: 300 },
	],
};
