/** Entry point of the demo: starts the backend in the browser, then the unchanged frontend. */
import { render } from 'solid-js/web';
import '../src/index.css';
import { DEMO_TOKEN } from './shims/storage';
import { getItem, setItem } from '../src/utils/storage';

const showMessage = (text: string) => {
	const root = document.getElementById('root');
	if (root) {
		root.textContent = text;
		root.style.cssText = text && 'padding: 4rem 1rem; text-align: center;';
	}
};

const TOKEN_KEY = 'token';

try {
	showMessage('The demo is starting: some matches are being played …');
	const { startBackend, VISITED_KEY } = await import('./backend');
	await startBackend();

	// the first time the visitor is logged in automatically, but logging out is possible
	if (getItem(VISITED_KEY) === null) {
		setItem(TOKEN_KEY, DEMO_TOKEN);
	}
	showMessage('');
	await import('../src/index');

	const { DemoPanel } = await import('./Panel');
	// so the button of the demo never hides the end of the page
	document.body.style.paddingBottom = '4rem';
	// on small screens there is no space for messages next to the button: show them above it
	document.documentElement.classList.add('max-sm:[--toast-bottom:4.5rem]');
	const container = document.createElement('div');
	document.body.append(container);
	render(() => <DemoPanel isFirstVisit={getItem(VISITED_KEY) === null} />, container);
	setItem(VISITED_KEY, '1');
} catch (err) {
	console.error(err);
	showMessage(`The demo could not be started: ${String(err)}`);
}
