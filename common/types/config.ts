export interface IConfig {
	/** `null` if it is not set, or if the request has no global access token and anonymous access is not allowed. */
	tmtLogAddress: string | null;
	/** Whether matches can be created without an access token (TMT_ALLOW_ANONYMOUS). */
	allowAnonymous: boolean;
	/** Version of TMT, e.g. `3.0.0`, `null` if it's not a release (e.g. in development). */
	tmtVersion: string | null;
	/** Commit the image was built from, `null` in development. */
	tmtCommitSha: string | null;
	/** Build time of the docker image (ISO 8601), `null` in development. */
	tmtImageBuildTimestamp: string | null;
}
