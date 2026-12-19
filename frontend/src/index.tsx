/* @refresh reload */
import { Route, Router } from '@solidjs/router';
import { render } from 'solid-js/web';
import { App } from './App';
import { CreatePage } from './pages/create';
import { DebugPage } from './pages/debug';
import { GameServerPage } from './pages/gameServer';
import { GameServersPage } from './pages/gameServers';
import { LoginPage } from './pages/login';
import { LogoutPage } from './pages/logout';
import { MatchPage } from './pages/match';
import { MatchEditPage } from './pages/matchEdit';
import { MatchesPage } from './pages/matches';
import { NotFoundPage } from './pages/notFound';

const root = document.getElementById('root');
if (!root) {
	throw new Error('Element with id "root" not found');
}

render(
	() => (
		<Router root={App}>
			<Route path={['/', '/matches']} component={MatchesPage} />
			<Route path="/matches/create" component={CreatePage} />
			<Route path="/matches/:id" component={MatchPage} />
			<Route path="/matches/:id/edit" component={MatchEditPage} />
			<Route path="/gameservers/:ipPort" component={GameServerPage} />
			<Route path="/gameservers" component={GameServersPage} />
			<Route path="/login" component={LoginPage} />
			<Route path="/logout" component={LogoutPage} />
			<Route path="/debug" component={DebugPage} />
			<Route path="/*" component={NotFoundPage} />
		</Router>
	),
	root
);
