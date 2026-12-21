export interface IConfig {
	/** `null` if it is not set, or if the request has no global access token and anonymous access is not allowed. */
	tmtLogAddress: string | null;
	/** Whether matches can be created without an access token (TMT_ALLOW_ANONYMOUS). */
	allowAnonymous: boolean;
}
