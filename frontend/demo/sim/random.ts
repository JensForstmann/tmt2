export const chance = (probability: number) => Math.random() < probability;
export const between = (min: number, max: number) => min + Math.random() * (max - min);
export const integer = (min: number, max: number) => Math.floor(between(min, max + 1));
export const pick = <T>(list: readonly [T, ...T[]]): T =>
	list[integer(0, list.length - 1)] ?? list[0];
export const pickOrUndefined = <T>(list: readonly T[]): T | undefined =>
	list[integer(0, list.length - 1)];
export const shuffle = <T>(list: readonly T[]): T[] =>
	list
		.map((item) => ({ item, order: Math.random() }))
		.sort((a, b) => a.order - b.order)
		.map(({ item }) => item);
