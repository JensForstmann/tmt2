/* @refresh reload */
import { Route, Router } from '@solidjs/router';
import { render } from 'solid-js/web';
import { App } from './App';
import { BASE_PATH } from './utils/basePath';
import { AboutPage } from './pages/about';
import { CreatePage } from './pages/create';
import { GameServerPage } from './pages/gameServer';
import { GameServersPage } from './pages/gameServers';
import { LoginPage } from './pages/login';
import { LogoutPage } from './pages/logout';
import { MatchPage } from './pages/match';
import { MatchEditPage } from './pages/matchEdit';
import { MatchMapEditPage } from './pages/matchMapEdit';
import { MatchesPage } from './pages/matches';
import { NotFoundPage } from './pages/notFound';

const root = document.getElementById('root');
if (!root) {
	throw new Error('Element with id "root" not found');
}

render(
	() => (
		<Router root={App} base={BASE_PATH}>
			<Route path={['/', '/matches']} component={MatchesPage} />
			<Route path="/matches/create" component={CreatePage} />
			<Route path="/matches/:id" component={MatchPage} />
			<Route path="/matches/:id/edit" component={MatchEditPage} />
			<Route path="/matches/:id/maps/:mapNumber/edit" component={MatchMapEditPage} />
			<Route path="/gameservers/:ipPort" component={GameServerPage} />
			<Route path="/gameservers" component={GameServersPage} />
			<Route path="/login" component={LoginPage} />
			<Route path="/logout" component={LogoutPage} />
			<Route path="/about" component={AboutPage} />
			<Route path="/*" component={NotFoundPage} />
		</Router>
	),
	root
);
