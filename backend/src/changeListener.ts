import { isProxy } from 'util/types';

/**
 * Calls onChange for every change of the object, no matter how deep. Not noticed:
 * - changes of the original object instead of the returned one
 * - `delete obj.key`, set the value to null instead
 */
export const addChangeListener = <T extends object>(
	obj: T,
	onChange: (path: (string | number)[], value: unknown) => void
) => {
	if (isProxy(obj)) {
		console.warn(
			'changeListener: Object already is a Proxy. Not supported to add a change listener.'
		);
		return obj;
	}
	const createProxyHandler = (path: string[]): ProxyHandler<object> => {
		return {
			get: (target, key): unknown => {
				const value: unknown = Reflect.get(target, key);
				if (typeof key === 'string' && typeof value === 'object' && value !== null) {
					return new Proxy(value, createProxyHandler([...path, key]));
				} else {
					return value;
				}
			},
			set: (target, key, value: unknown) => {
				if (typeof key === 'string' && Reflect.set(target, key, value)) {
					// console.info(`set key ${[...path, key]} to ${JSON.stringify(value)}`);
					onChange([...path, key], value);
					return true;
				} else {
					return false;
				}
			},
		};
	};
	return new Proxy<T>(obj, createProxyHandler([]));
};
