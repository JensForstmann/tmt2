import { useNavigate, useSearchParams } from '@solidjs/router';
import { Component, createSignal } from 'solid-js';
import { getErrorMessage } from '../../../common';
import { Card } from '../components/Card';
import { TextInput } from '../components/Inputs';
import { getToken, login } from '../utils/auth';
import { t } from '../utils/locale';

export const LoginPage: Component = () => {
	const [searchParams] = useSearchParams();
	const navigate = useNavigate();
	const [token, setToken] = createSignal<string>(getToken() ?? '');
	const [msg, setMsg] = createSignal('');

	const submit = async () => {
		if (await login(token())) {
			navigate(
				typeof searchParams.path === 'string' ? decodeURIComponent(searchParams.path) : '/'
			);
		} else {
			setMsg(t('Login failed'));
		}
	};

	return (
		<div class="mx-auto max-w-md">
			<Card title={t('Login')}>
				<TextInput
					label={t('Password/Token')}
					type="password"
					value={token()}
					onInput={(e) => setToken(e.currentTarget.value)}
					onKeyDown={(e) => {
						if (e.key === 'Enter') {
							submit().catch((err: unknown) => setMsg(getErrorMessage(err)));
						}
					}}
				/>
				<div class="pt-4 text-center">
					<button
						onClick={() => {
							submit().catch((err: unknown) => setMsg(getErrorMessage(err)));
						}}
						class="btn btn-primary"
					>
						{t('Login')}
					</button>
				</div>
				<p class="text-error">{msg()}</p>
			</Card>
		</div>
	);
};
