import { Controller, Get, NoSecurity, Request, Route, Security } from '@tsoa/runtime';
import { Request as ExpressRequest } from 'express';
import { IConfig } from '../../common';
import * as Auth from './auth';
import {
	COMMIT_SHA,
	IMAGE_BUILD_TIMESTAMP,
	TMT_ALLOW_ANONYMOUS,
	TMT_LOG_ADDRESS,
	VERSION,
} from './config';

@Route('/api/config')
@Security('bearer_token')
export class ConfigController extends Controller {
	/**
	 * Get some internal config variables (TMT_ALLOW_ANONYMOUS and TMT_LOG_ADDRESS) and the version of TMT.
	 * An access token is not required, but without a global one TMT_LOG_ADDRESS is only included if anonymous access is allowed.
	 */
	@Get()
	@NoSecurity()
	getConfig(@Request() req: ExpressRequest): IConfig {
		const canCreateMatches =
			TMT_ALLOW_ANONYMOUS || Auth.isAuthorized(req.get('Authorization')) !== false;
		return {
			tmtLogAddress: canCreateMatches ? TMT_LOG_ADDRESS : null,
			allowAnonymous: TMT_ALLOW_ANONYMOUS,
			tmtVersion: VERSION,
			tmtCommitSha: COMMIT_SHA,
			tmtImageBuildTimestamp: IMAGE_BUILD_TIMESTAMP,
		};
	}
}
