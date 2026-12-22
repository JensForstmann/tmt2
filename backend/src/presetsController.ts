import {
	Body,
	Controller,
	Delete,
	Get,
	Post,
	Put,
	Request,
	Route,
	Security,
	SuccessResponse,
} from '@tsoa/runtime';
import { IPreset, IPresetCreateDto } from '../../common';
import { ExpressRequest, IAuthResponse } from './auth';
import * as Presets from './presets';

@Route('/api/presets')
@Security('bearer_token')
export class PresetsController extends Controller {
	/**
	 * Get all configured presets.
	 * If anonymous access is allowed (TMT_ALLOW_ANONYMOUS), the access token can be omitted to get only the public ones.
	 */
	@Get()
	@Security('bearer_token_optional')
	getPresets(@Request() req: ExpressRequest<IAuthResponse>): IPreset[] {
		return Presets.getAll().filter(
			(preset) => preset.isPublic === true || req.user.type === 'GLOBAL'
		);
	}

	/**
	 * Create a new preset.
	 */
	@Post()
	@SuccessResponse(201)
	createPreset(@Body() requestBody: IPresetCreateDto): IPreset {
		const preset = Presets.add(requestBody);
		this.setStatus(201);
		return preset;
	}

	/**
	 * Update an existing preset.
	 */
	@Put()
	updatePreset(@Body() requestBody: IPreset): void {
		if (!Presets.update(requestBody)) {
			this.setStatus(404);
		}
	}

	/**
	 * Delete an existing preset.
	 */
	@Delete('{id}')
	deletePreset(id: string): void {
		if (!Presets.remove(id)) {
			this.setStatus(404);
		}
	}
}
