# TMT Demo

The web frontend with everything it needs in the browser: no backend, no game servers, only static files. It can be hosted on GitHub Pages or any other web server.

## Commands

Run them in the root folder of the repository:

- `npm run dev:demo`: start the demo with hot reload
- `npm run build:demo`: build the demo into `frontend/demo/dist`

Set `TMT_DEMO_BASE` when building if the demo isn't hosted at the root of the domain, e.g. `TMT_DEMO_BASE=/tmt2/ npm run build:demo` for `https://<user>.github.io/tmt2/`.

The web server must answer unknown paths with `404.html` (GitHub Pages does that by default) or `index.html`, otherwise reloading a page like `/matches/<id>` doesn't work.

Every push to `main` builds and deploys the demo with the workflow "Demo (GitHub Pages)", if the tests pass. It can also be started manually. "GitHub Actions" must be selected as source in the Pages settings of the repository.

## How it works

- **The real backend runs in the browser.** Only the parts which need Node.js are replaced (`shims/`, see the list in `vite.demo.config.mts`): the database is SQLite as WebAssembly, `storage` is in memory, and the RCON client talks to the simulated game servers. `backend.ts` answers the `fetch` and WebSocket calls of the frontend with the routes of the backend.
- **The game servers are simulated** (`sim/server.ts`). They answer RCON commands and send the same log lines as a CS2 server. TMT doesn't know the difference.
- **The players** (`sim/ai.ts`, `sim/chat.ts`) can influence TMT only via the ingame chat, like real players.
- **The director** (`director.ts`) creates new matches, so there is always something to see.
- **The clock is virtual** (`clock.ts`), for the backend and the game servers. That allows to skip rounds, and to play the matches of the first visit in fast motion.
- **The state is saved** in the IndexedDB of the browser (`snapshot.ts`). Loading it is a restart of TMT. It is dropped after 12 hours, with a new build of the demo, or with "Reset demo".
- **"Reset demo" keeps nothing.** It also removes everything of TMT from the local storage: login, theme, language, columns, window positions, ... These items have the prefix `TMT_`, because the local storage is shared by all pages of the same domain, e.g. all projects of `https://<user>.github.io`.

## Good to know

- The login token is `demo`. Visitors are logged in automatically at the first visit.
- Any address can be used as own game server, a simulated server is created for it.
- Webhooks are not sent, only written to the console of the browser.
- Every visitor (even every browser tab) has their own world. Tabs share the saved state, the last one wins.
- A change in the backend is automatically part of the demo. If the backend uses a new RCON command, log line or Node.js module, the simulation or the shims may have to be extended.
