import { Controller, Get, NoSecurity, Route, Security } from '@tsoa/runtime';
import { IConfig } from '../../common';
import { TMT_LOG_ADDRESS } from './config';

@Route('/api/config')
@Security('bearer_token')
export class ConfigController extends Controller {
	/**
	 * Get some internal config variables. Currently only the set TMT_LOG_ADDRESS.
	 */
	@Get()
	@NoSecurity()
	getConfig(): IConfig {
		return {
			tmtLogAddress: TMT_LOG_ADDRESS,
		};
	}
}
