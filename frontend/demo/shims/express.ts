/**
 * Replaces the parts of `express` used by the controllers: the body of a request is already complete
 * in the demo, so there is nothing to read.
 */
type Next = () => void;

export default {
	text: () => (_req: unknown, _res: unknown, next: Next) => {
		next();
	},
};
