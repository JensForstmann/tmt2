# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Add scoreboard with live stats and a timer for the current phase (freeze time, pause, tactical timeout, round, bomb) on match detail page.
- Add `.admin` ingame command: players can call an admin, the match is then marked as needing attention.
    - A notification bell in the frontend indicates how many matches need attention. New ones are also announced with a message, a marked browser tab and optionally a sound (off by default, selectable in the settings menu) while TMT is open in the browser.
    - The new `needsAttentionSince` property on the match data is set. It can also be set and reset with the HTTP endpoint which updates a match.
    - The new `NEEDS_ATTENTION` event (also sent as webhook) contains the player and the team.
- Show users who are not logged in the matches which were created or opened in the same browser in the match list of the frontend. They can be removed from the list.
- Add an about page to the frontend (replaces the info page): what TMT is, its version, commit and image build time with links to GitHub. Logged-in users also see the configuration and the WebSocket connections.
- Add `tmtVersion`, `tmtCommitSha` and `tmtImageBuildTimestamp` to the HTTP `config` endpoint (no access token needed).
- Add predefined match list filter to frontend to show all live matches which needs attention.
- Add a search for team names and the filter "All Matches" to the match list of the frontend.
- The match list of the frontend can be sorted by clicking on the title of a column.
- Add a language selection to the settings menu of the frontend. By default the language of the browser is used.
- Add a German translation to the frontend.
- Use the same column names as in game in the scoreboard, in all languages.
- The frontend can be installed as an app with the browser, if TMT is reachable via HTTPS (or on `localhost`).
- Show the CSTV connection info (join link, connect command and delay) in the game server card on the match detail and game server page.
- Show a summary of the election on the match detail page: who picked or banned which map, who chose which side, and who won the knife round and which side they chose.
- Add `election.history` to the match data in the API: one entry per map step of the election with the team which picked or banned the map and the result of the side step. Matches created before this version have an empty history.
- Add "restart this map" to the menu of the current map on the match detail page.
- Add `_restart` to the HTTP endpoint which updates a match map: it loads the current map again and resets its score. Its player stats are replaced as soon as the first round starts.
- Add `KNIFE_SIDE_CHOSEN` event (also sent as webhook): the winner of the knife round has chosen a starting side. It contains the winner, the chosen side and which team starts as CT and T. It is sent right before `MAP_START`.
- Add environment variable `TMT_DEBUG_LOG`: writes the logs of the game servers and TMT's messages into one file per match, for troubleshooting.

### Changed

- **BREAKING:** Remove `logs` field from match data API responses. It was never used but an empty array instead.
- **BREAKING:** Remove HTTP `logs` endpoint for a specific match in favor of the `events` endpoint (which also contains logs).
- **BREAKING:** All optional fields in API responses are now always present and might be `null` instead of being not there at all.
- **BREAKING:** The HTTP `rcon` endpoint for a specific match now returns `null` instead of an empty string for commands which failed (e.g. no connection to the game server or timeout).
- **BREAKING:** The HTTP API rejects values which could inject rcon commands with `400`:
    - Map names (`mapPool`, fixed maps in `electionSteps` and the `name` of a match map) may only contain letters, digits, `_`, `.` and `-`. The friendly name after a `/` must not contain `/`, `"`, `;`, spaces or line breaks.
    - `logSecret` may only contain letters, digits, `_` and `-`.
    - Only round backups of the match itself can be loaded (file name starts with `round_backup_<match id>_`, no `"`, `;`, line breaks, `/` or `\`).
- **BREAKING:** Matches can no longer be created without an access token by default (neither with the HTTP API nor in the frontend), also public presets are only available with one. Set the new environment variable `TMT_ALLOW_ANONYMOUS` to `true` to allow it again. A wrong access token is now always rejected with `401`, even if anonymous access is allowed.
- **BREAKING:** The HTTP `config` endpoint only returns the `tmtLogAddress` with a global access token or if anonymous access is allowed, otherwise it is `null`. The new field `allowAnonymous` tells whether anonymous access is allowed.
- **BREAKING:** The HTTP `debug` endpoint no longer returns `tmtVersion`, `tmtCommitSha`, `tmtImageBuildTimestamp` and `tmtLogAddress`, they are part of the HTTP `config` endpoint.
- **BREAKING:** Remove the HTTP `debug/webSockets` endpoint, the WebSocket connections are part of the HTTP `debug` endpoint.
- **BREAKING:** The HTTP `debug` endpoint only returns the useful information about the WebSocket connections (`ip`, `port`, `forwardedFor`, `userAgent`, `connectedAt`, `isGlobalAdmin`, `matchIds` and `bufferedAmount`) instead of the internal WebSocket objects.
- **BREAKING:** HTTP endpoints now respond with a fitting status code (`400`, `403`, `404` or `409`) instead of `500` if the request cannot be fulfilled (e.g. invalid election steps, game server already in use or no free game server available). Error messages no longer start with `Error: `.
- Move some navbar buttons to a new settings menu in the frontend: Login/logout, theme selection and hyperlink to info page.
- Improve WebSocket connection between browser and TMT.
- Improve accessibility of the frontend: buttons which only have an icon and the chat and RCON fields now have a name for screen readers, and the settings menu can be used with the keyboard.
- Some data is now saved in a SQLite database: `match`, `matchMap`, `matchPlayer`, `event`, `managedGameServer`. Existing data will be migrated from JSON files.
- Clearer error messages of the HTTP API for invalid election steps, e.g. `"map.who" is required for map mode BAN (one of TEAM_A, TEAM_B, TEAM_X, TEAM_Y)`. When updating a match, each invalid step is reported separately (e.g. `requestBody.electionSteps.$0`) instead of all steps together.
- Changes of a match are now saved to the database immediately. Before, they were collected and saved every 2 seconds, so the latest changes were lost if TMT crashed or was killed.
- Webhook requests are now canceled if there is no response within 10 seconds. Like all failed webhook requests, they are not repeated.
- Add indexes to the event tables of the database, so TMT does not get slower with every stored match (e.g. at the start of each round or when opening a match in the frontend).
- Load the list of all matches much faster if many matches are stored (e.g. 30 instead of 590 milliseconds with 1,000 matches), and no longer load all matches when a single match is opened in the frontend. TMT cannot do anything else during that time.
- The match list of the frontend no longer shows a map score (0:0) before the current map goes live (e.g. during the election or the warmup), and no map state during the election.

### Fixed

- Fix rcon command injection: map names, the log secret and round backup file names were sent to the game server unescaped. Everybody who could create or change a match (also without an admin token, e.g. on a managed game server) could execute any rcon command, including changing `rcon_password`. Now they are escaped, also for matches which were saved before.
- Fix TMT crashing if a client sent an invalid or too large (more than 100 MB) WebSocket message, which was possible without an access token. Now only the connection of this client is closed. The maximum size of a message sent to TMT is now 100 KB.
- Fix TMT crashing or running out of memory if somebody sent it a huge `text/plain` request, which was possible without an access token. Now such requests are only read by the log endpoint for the game servers, only with the correct log secret and only up to 10 MiB. Larger ones are ignored.
- Fix the match page of the frontend sending thousands of requests per second to TMT if the secret in the link was wrong, and loading forever if the link had no secret. Now it shows an error message.
- Fix the match list of the frontend not showing all matches after logging in, if matches were loaded before without a login, and still showing all matches after logging out.
- Fix the theme "System" of the frontend not following the system until the page was reloaded.
- Fix the match being finished by changing `canClinch` during the election.
- Fix matches being saved although they could not be created (e.g. because the game server was already in use or not reachable). They were returned by the HTTP API as stopped matches, e.g. when searching by `passthrough`. Now a match is only saved and returned after it was created successfully. Failed attempts of previous versions stay in the database.
- Fix changing the match `mode` (`SINGLE` or `LOOP`) being ignored by the HTTP endpoint which updates a match (and the edit page of the frontend). The new mode is used at the end of the current match.
- Fix a game server being used by two matches at the same time: if both matches were created at the same time, or if the game server of a match was changed to one which is in use. The HTTP endpoint which updates a match now responds with `409` in this case. A managed game server whose address is used by a match is no longer chosen for a new match (before, it was disabled then).
- Fix the `.pick` ingame command doing nothing in an election step with the map mode `AGREE`, although it was listed as an available command. Now it suggests a map like `.agree`.
- Fix new presets never being public: `isPublic` was ignored when a preset was created, so it was only available for logged in users. Presets created before this version must be made public again (e.g. by saving them again in the frontend).
- Fix the frontend sending empty entries from the text areas (map pool, rcon commands and player steam ids of the teams), e.g. `[""]` for an empty text area. Now empty lines are removed when a match or a preset is created or updated.
- Fix the log of the game server not being processed during the delays when a map goes live (11 seconds), before a map change (15 seconds or more) and after the match end (60 seconds or more). Ingame commands (e.g. `.pause`), chat messages, player stats and the corresponding events were delayed until the end of the wait. Also the HTTP endpoint which updates a match now responds right away when it restarts or changes the map, instead of after the map change delay.
- Fix the number of rounds (`mp_maxrounds`) and the overtime settings (`mp_overtime_enable`, `mp_overtime_maxrounds`) of a map being reset to 30 rounds with overtime (6 rounds) when TMT restarted. Until they were read from the game server again (after 30 seconds, or after the pause for a paused map), the half-time was wrong, e.g. in Wingman, and rounds could be credited to the wrong team. Now they are saved, and read from the game server right after TMT reconnected and after a round backup was loaded.
- Fix TMT exiting with exit code 0 when it fails to start (e.g. because of an invalid `presets.json`). Now it exits with code 1, so Docker (`restart: on-failure`) and other process managers notice the error.
- Fix the `passthrough` of a match not being removable with the HTTP endpoint which updates a match (also not in the frontend): `null` was rejected (400) and an empty string was ignored. The same endpoint also rejected `null` for `webhookUrl`, so the webhook url could not be removed either.
- Fix match map being in wrong (`PAUSED`) state when ingame vote for tactical timeout (or the `.tac` command) is used together with TMT's `.pause` command.
- Fix the election being broken by switching the map, renaming the current map or loading a round backup during the election. During the election the HTTP endpoint which updates a match now responds with `409` if `currentMap` is changed, the HTTP endpoint which updates a match map responds with `409` if the name of the current map is changed, and the HTTP endpoint which loads a round backup responds with `409`. The frontend no longer offers "switch to this map" and "load round backup" then.
- Fix "switch team internals" (`_switchTeamInternals`) not switching the winner of the knife round. Before, the wrong team could choose the starting side after the knife round.
- Fix long responses of RCON commands (e.g. `cvarlist`) being cut off.
- Fix the side pick being skipped in the election if the map of this step is fixed, and the map and side of the step before are fixed, too. The side of the step before was used instead.
- Fix the map never being changed if TMT was restarted during the delay before the map change.
- Fix the app icons of the frontend not being found (used when it is added to the home screen of a phone), and the black browser bar on phones.

## [2.9.1] - 2024-10-08

### Fixed

- Re-add previous docker tag schema with leading "v" for backwards compatibility (e.g. v2).

## [2.9.0] - 2024-10-08

### Added

- Make presets usable for logged in or all users (configurable per preset).
- Update 2on2 wingman default preset (active duty map pool & election steps).
- Add docker compose file.
- Add `MATCH_STOP` webhook (sent when TMT stops supervising a match).
- Improve (rcon and log) connections between game server and TMT, especially when game server has crashed/changed.
- Add workaround for CS2 getting stuck after loading round backup.

### Changed

- Tag docker container with a correct semver version (2.9.0, 2.9, 2 instead of v2.8, v2)

### Fixed

- Fix copy to clipboard not always working.
- Fix redirect from edit match page back to match page.

## [2.8.0] - 2024-09-20

### Added

- Add `.tac` command for tactical timeouts (will send `timeout_ct_start`/`timeout_terrorist_start` commands to the CS2 server).
- Improve team joining process (`.team a`/`.team b`): send various ingame chat message to help the players to pick the right team.
- Add support for workshop maps.
- Dynamic map change delay: wait for `mp_match_restart_delay` seconds before loading the next map (to not cut off casters/specatators on the CSTV server).
- Custom headers can be added to all webhook requests (e.g. for auth).
- Add separate page to send rcon commands to managed game servers (independent of a match).
- Improve detection and handling of dangling matches.
  A dangling match is currently not being supervised (not tracked by TMT) and has not been stopped properly.
  A match must be either stopped via the UI ("stop") or the API (`DELETE`).
  This can happen if the game server goes offline and TMT quits.
  Next time TMT starts it tries to resume unfinished matches, if the match cannot be continued (game server is still offline) the match is dangling.

## [2.7.0] - 2023-11-15

### Added

- Track online state for each player.
- Make displayed columns in match list configurable.

### Fixed

- Fix copy to clipboard not working in some cases

## [2.6.0] - 2023-10-20

### Added

- Add color support for chat messages.
- Track team sides for each player (CT/T) and display them in the frontend.
- Add preset system to save and reuse match creation payload data.

## [2.5.0] - 2023-10-09

### Fixed

- Fix that the game server does not pause after loading a round backup despite `mp_backup_restore_load_autopause = true`.

## [2.4.0] - 2023-10-08

### Added

- Add support for Counter-Strike 2.

## [2.3.0] - 2023-04-21

### Added

- Game servers managed by TMT: If game server property is `null` when match is created a game server managed by TMT will be assigned.
- Loop mode: If enabled (for a match) and after the match has ended or if there are no players left on the server, the match will restart from the beginning (starting with the election process).
- Add pages to frontend to create and update matches.

## [2.2.0] - 2022-08-27

### Added

- Add method to switch the internal team assignments (in case the teams are already playing, but are in the wrong teams).
- Print auto generated access token to console.
- Live sync match state via WebSocket to the frontend.
- Add dark mode to the frontend.

### Changed

- Environment variable `TMT_LOG_ADDRESS` is now optional, if omitted one must be set in match creation payload (`tmtLogAddress`).
