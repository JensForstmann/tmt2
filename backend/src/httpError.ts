/**
 * Error with a http status code, picked up by the error handler in index.ts.
 */
export class HttpError extends Error {
	constructor(
		public status: number,
		message: string
	) {
		super(message);
	}
}
