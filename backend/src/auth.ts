import { Request } from 'express';
import { generate as shortUuid } from 'short-uuid';
import { TMT_ALLOW_ANONYMOUS } from './config';
import { HttpError } from './httpError';
import * as MatchService from './matchService';
import * as Storage from './storage';

const tokens = new Map<string, ITokenContent>();

export interface IAuthResponse {
	type: 'GLOBAL' | 'MATCH';
	comment?: string;
}

export type IAuthResponseOptional =
	| IAuthResponse
	| {
			type: 'UNAUTHORIZED';
	  };

export type ExpressRequest<T extends IAuthResponse | IAuthResponseOptional> = Request & {
	user: T;
};

interface ITokenContent {
	comment?: string;
}

type IAccessTokens = Record<string, ITokenContent>;

export const setup = async () => {
	const randomKey = shortUuid();
	const firstToken: IAccessTokens = {
		[randomKey]: {
			comment: 'first auto generated access token',
		},
	};
	const tokensFromStorage = await Storage.read('access_tokens.json', firstToken);
	const tokenComments: string[] = [];
	Object.entries(tokensFromStorage).forEach(([token, content]) => {
		tokens.set(token, content);
		if (content.comment) {
			tokenComments.push(content.comment);
		}
	});
	if (tokens.has(randomKey)) {
		console.info(`First auto generated access token: ${randomKey}`);
	} else {
		console.info(
			`Access tokens: ${tokens.size} in total, ${
				tokens.size - tokenComments.length
			} without comment, ${tokenComments.length} with comment: ${tokenComments.join(', ')}`
		);
	}
};

export const getGlobalToken = (token?: string) => {
	if (!token) {
		return;
	}
	if (token.toLowerCase().startsWith('bearer ')) {
		token = token.substring(7);
	}
	return tokens.get(token);
};

export const isValidMatchToken = (token?: string, matchId?: string) => {
	if (!token || !matchId) {
		return;
	}
	if (token.toLowerCase().startsWith('bearer ')) {
		token = token.substring(7);
	}

	const match = MatchService.get(matchId);
	if (match) {
		return match.data.tmtSecret === token;
	}

	const matchFromStorage = MatchService.getMatchFromDatabase(matchId);
	if (matchFromStorage) {
		return matchFromStorage.tmtSecret === token;
	}

	return false;
};

/**
 * - `bearer_token`: a valid token is required.
 * - `bearer_token_optional`: the token can be omitted if anonymous access is allowed (TMT_ALLOW_ANONYMOUS).
 *   A wrong token is always rejected.
 */
export const expressAuthentication = async (
	req: Request,
	securityName: string
): Promise<IAuthResponse | IAuthResponseOptional> => {
	const bearerToken = req.get('Authorization');
	if (securityName === 'bearer_token' || securityName === 'bearer_token_optional') {
		const matchId = req.params['id'];
		const result = isAuthorized(bearerToken, typeof matchId === 'string' ? matchId : undefined);
		if (result) {
			return Promise.resolve(result);
		}
	}

	if (securityName === 'bearer_token_optional' && TMT_ALLOW_ANONYMOUS && !bearerToken) {
		return Promise.resolve({
			type: 'UNAUTHORIZED',
		});
	}

	throw new HttpError(401, 'Unauthorized');
};

export const isAuthorized = (token?: string, matchId?: string): IAuthResponse | false => {
	const t = getGlobalToken(token);
	if (t) {
		return {
			type: 'GLOBAL',
			comment: t.comment,
		};
	}

	if (isValidMatchToken(token, matchId)) {
		return {
			type: 'MATCH',
		};
	}

	return false;
};
