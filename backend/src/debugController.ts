import { Controller, Get, Route, Security } from '@tsoa/runtime';
import { IDebugResponse } from '../../common';
import { PORT } from './config';
import { Settings } from './settings';
import { STORAGE_FOLDER } from './storage';
import * as WebSocket from './webSocket';

@Route('/api/debug')
@Security('bearer_token')
export class DebugController extends Controller {
	@Get('/')
	getInfos(): IDebugResponse {
		return {
			tmtStorageFolder: STORAGE_FOLDER,
			tmtPort: PORT,
			tmtSayPrefix: Settings.SAY_PREFIX,
			webSockets: WebSocket.getClients(),
		};
	}
}
