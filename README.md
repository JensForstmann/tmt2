# TMT - Tournament Match Tracker

[![GitHub Actions Workflow Status](https://img.shields.io/github/actions/workflow/status/JensForstmann/tmt2/docker.yml?label=docker%20build)](https://github.com/JensForstmann/tmt2/actions/workflows/docker.yml)
[![Docker Pulls](https://img.shields.io/docker/pulls/jensforstmann/tmt2)](https://hub.docker.com/r/jensforstmann/tmt2)
[![Docker Image Size](https://img.shields.io/docker/image-size/jensforstmann/tmt2/latest?label=docker%20image%20size)](https://hub.docker.com/r/jensforstmann/tmt2)



TMT is a tool that tracks/watches/observes a Counter-Strike 2 match.

It will keep track of matches and can interact with 3rd party applications like tournament systems,
websites or others via a REST API and webhooks to send real time notifications.

**Try the [demo](https://jensforstmann.github.io/tmt2/)**: it runs completely in your browser, with simulated matches.

**FEATURES**

- Fully configure the tournament match beforehand (and edit it after it's created)
- Play as many maps as you want in a series (BO1, BO2, BO3, BO*...)
- Configure how to ban and pick maps & sides, even knife-for-side is supported (see section [Election Steps](#election-steps))
- Support for workshop maps
- Automatic map changes & side switches
- Ingame chat commands for the players (see section [Ingame Chat Commands](#ingame-chat-commands))
- Integrated support for round backups and rollbacks
- REST API to fully control TMT from another system
- Webhooks to receive real time updates (see section [Webhooks](#webhooks))
- Loop Mode (TMT starts over after the match ends, useful for public servers)
- Web frontend (available in English, German and French)
  - create new matches
  - create presets for common match configurations
  - list all matches
  - live scoreboard with player stats and a timer for the current phase (e.g. freeze time, round, bomb, pause)
  - summary of the election (picked & banned maps, chosen sides, knife round)
  - notification when players call an admin (`.admin`)
  - show logs
  - read and use ingame chat
  - see players & teams
  - connection info for the game server and CSTV (join link, connect command, CSTV delay)
  - rcon console
  - manage pool of game servers (can be used for new matches)
- **No server side plugin or mod needed**

_Example screenshot: The match page in dark and light mode:_
![Match page in dark and light mode (screenshot)](docs/screenshot-dark-light.png)

_Example screenshot: Live scoreboard of a running map with player stats, weapons, kill feed and the bomb timer:_
![Live scoreboard (screenshot)](docs/screenshot-live-scoreboard.png)

_Example screenshot: Banning a map from the map pool in the ingame chat:_
![Ban a map (screenshot)](docs/screenshot-ban-map.png)

_Example screenshot: Matches and a running map on a phone:_<br>
<img src="docs/screenshot-phone.png" alt="Matches and a running map on a phone (screenshot)" width="500">



---



## Getting Started

TMT2 is available on docker hub: https://hub.docker.com/r/jensforstmann/tmt2

The examples use `192.168.1.10` as the address of the machine TMT runs on
and `192.168.1.20` as the address of the game server, replace them with your own.



### Prerequisites

- Docker with docker compose (also possible without, see [Run without Docker Compose](#run-without-docker-compose)).
- A CS2 game server with an RCON password (`rcon_password`). No plugin or mod is needed.
- TMT and the game server must be able to reach each other:
  - TMT connects to the game server via RCON (TCP, same port as the game server, e.g. `27015`).
  - The game server sends its logs to TMT via HTTP (port `8080`). The address for this is the log address (`TMT_LOG_ADDRESS`).
    It must be reachable **from the game server**, so `localhost` or `127.0.0.1` usually only work
    if both run directly on the same machine (and not in separate docker containers).



### 1. Start TMT

Create a folder for TMT with a file `compose.yaml` (same as [compose.yaml](compose.yaml) in this repository):

```yaml
services:
  tmt2:
    image: jensforstmann/tmt2:latest
    # environment variables with their default values, see "Configuration" in the README
    # environment:
    #   # address of TMT from the point of view of the game server (no default, example)
    #   - TMT_LOG_ADDRESS=http://192.168.1.10:8080
    #   - TMT_ALLOW_ANONYMOUS=false
    #   - TMT_PORT=8080 # change the container port in "ports" too
    #   - TMT_STORAGE_FOLDER=storage # relative to /app/backend, change "volumes" too
    #   - "TMT_SAY_PREFIX=[TMT] " # quoted, because of the space at the end
    #   - TMT_DEBUG_LOG=false # true: one log file per match in storage/debug-logs
    #   - PUID=1000 # user and group TMT runs as, the storage folder will belong to them
    #   - PGID=1000
    volumes:
      - ./storage:/app/backend/storage
    restart: unless-stopped
    ports:
      - 8080:8080/tcp
```

Set the log address: remove the `#` in front of `environment:` and `TMT_LOG_ADDRESS`
and replace `192.168.1.10` with the address of the machine TMT runs on, as the game server reaches it.
Without `TMT_LOG_ADDRESS` the log address must be entered for every match
(see [3. Create Your First Match](#3-create-your-first-match)).

Start TMT in this folder:

```sh
docker compose up -d
```

TMT keeps its data (e.g. matches, access tokens and game servers) in the `storage` folder next to the `compose.yaml`.
The matches which are neither finished nor stopped will be loaded again when TMT starts.

For tournaments use a specific version instead of `latest`, see [Docker Tags](#docker-tags).
To update TMT run `docker compose pull` and `docker compose up -d`.

More settings are described in [Configuration](#configuration).



### 2. Log in with the Admin Token

At the first start TMT generates a random admin token. You can find it

- in the log output, but only of the start which generated it:
  `docker compose logs tmt2` shows a line like `First auto generated access token: 2Mgog6ATqAs495NtUQUsph`
- in the file `storage/access_tokens.json` (the key of the JSON object, see [Global Access Tokens](#global-access-tokens))

Open the web frontend (http://192.168.1.10:8080),
choose "Login" in the settings menu in the upper right corner and enter the token.



### 3. Create Your First Match

Click "Create new Match" on the matches page and enter:

- the names of both teams
- the IP address, port and RCON password of the game server (e.g. `192.168.1.20` and `27015`)

The map pool and the election steps are prefilled for a best of 1 ("Quick Load" switches to a best of 3),
see [Match Configuration](#match-configuration) to change them.

_Example screenshot: Creating a best of 1 match on your own game server:_
![Create a match (screenshot)](docs/screenshot-create-match.png)

The "TMT Log Address" (in the advanced settings) is prefilled with `TMT_LOG_ADDRESS`.
If `TMT_LOG_ADDRESS` is not set, the address from your browser is prefilled.
It might not be reachable from the game server, especially if you have opened the web frontend via `localhost`.

About 2 seconds after the match was created TMT writes `TMT IS ONLINE` in the ingame chat.
From then on the players can use the [Ingame Chat Commands](#ingame-chat-commands), e.g. `.help`.
If TMT doesn't react to them see [Troubleshooting](#troubleshooting).

The match page shows everything about the match, e.g. the scores, the election, the players and the connection info.
Below that you can read and write in the ingame chat, see the logs and send RCON commands to the game server.

_Example screenshot: Chat, logs and RCON console on the match page:_
![Chat, logs and RCON console (screenshot)](docs/screenshot-chat-logs-rcon.png)

The matches page shows all live matches. Use the filter to see finished matches too, and the search to find a team.

_Example screenshot: All matches, one of them needs the attention of an admin:_
![Match list (screenshot)](docs/screenshot-match-list.png)

Instead of entering the game server for every match, you can add your game servers under "Game Servers" in the navigation bar (on phones in the settings menu).
If "Use Own Game Server" is not checked when creating a match, TMT chooses a free one.

_Example screenshot: Managed game servers, four of them are used by matches and one is disabled:_
![Managed game servers (screenshot)](docs/screenshot-game-servers.png)



To let others create matches without an admin token see [Anonymous Access](#anonymous-access).
Without a login the match list only shows the matches which were created or opened (with their link) in the same browser.



### Ingame Chat Commands

While TMT watches a match the players can use ingame chat commands to communicate with TMT.
Every command can be used with `.` or `!` as prefix (e.g. `.ready` or `!ready`).

| Command | Alias | Phase | Description |
| --- | --- | --- | --- |
| `.team a`, `.team b` | | any time | Join team A or B. |
| `.help` | | any time | Show the currently available commands. |
| `.admin` | | any time | Call an admin (the match will be marked as needing attention in the web frontend). |
| `.version` | | any time | Show the version of TMT. |
| `.ban <map>` | | map election | Ban a map from the map pool. |
| `.pick <map>` | | map election | Pick a map to be played. |
| `.agree <map>` | `.map` | map election | Suggest a map, or agree on the map suggested by the opponent. |
| `.ct`, `.t` | | map election, after the knife round | Select CT/T as your starting side. |
| `.restart` | | map election | Restart the election process (both teams must agree). |
| `.ready` | `.rdy`, `.unpause` | warmup, pause | Set your team as ready. The match starts or continues when both teams are ready. |
| `.unready` | `.unrdy` | warmup, pause | Set your team as not ready. |
| `.restart` | | during and after the knife round | Restart the knife round (both teams must agree, afterwards the winner can also do it alone). |
| `.stay` | | after the knife round | Stay on your side. |
| `.switch` | `.swap` | after the knife round | Switch the sides. |
| `.pause` | `.tech` | during the match | Pause the match at the next freezetime. |
| `.tac` | | during the match | Like `.pause`, but uses up a tactical timeout of your team (same as calling an ingame vote for a tactical timeout). |

After the knife round only its winner can select the side.

`.admin` alerts everybody who has the web frontend open in a browser tab, no matter on which page: with a message, a marked tab and optionally a sound.
Logged-in users are alerted for all matches, others only for the matches which were created or opened in their browser.
The tab must stay open. The sound is off by default, select one in the settings menu (saved per browser).
Browsers usually block it until you click or press a key on the page once after loading it.

_Example screenshot: A player has used `.admin`:_
![Alert after a player used .admin (screenshot)](docs/screenshot-admin-alert.png)

Players need to choose a team with `.team` before they can execute most of the other commands.
It's not needed for `.pause`, `.tac`, `.admin` and `.version`, or if the Steam ID of the player is already configured for a team.
Check the response in the chat to be sure you've joined the right team,
also check the scoreboard (team names are visible there) if you're on the right side (CT/T).



### Docker Tags

| Tag | Description |
| --- | --- |
| `latest` | latest release (used if no tag is specified) |
| `2`, `2.9`, `2.9.1` | specific release, `2` and `2.9` are updated with each new matching release (e.g. `2.9.2`) |
| `dev` | latest commit on the `main` branch, contains unreleased changes and might be unstable |
| `<commit hash>` | specific push to the `main` branch (full hash of its last commit) |

For tournaments it's recommended to use a specific version (e.g. `jensforstmann/tmt2:2.9.1`),
so that TMT is not updated unexpectedly. See the [changelog](CHANGELOG.md) before updating to a new major version.



### Run without Docker Compose

TMT can also be started directly with `docker run`:

```sh
docker run --name tmt2 -d -p 8080:8080 -e TMT_LOG_ADDRESS=http://192.168.1.10:8080 -v /home/tmt2/storage:/app/backend/storage jensforstmann/tmt2
```

The data is written within the container to `/app/backend/storage`.
To keep it when the container is replaced, use a path on the local system (as above) or a docker volume
(e.g. `-v tmt2-storage:/app/backend/storage`).

The log output with the first admin token is shown with `docker logs tmt2`.



## Configuration

TMT is configured with environment variables
(`environment` in the `compose.yaml` or `-e` for `docker run`, see [1. Start TMT](#1-start-tmt)):

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `TMT_LOG_ADDRESS` | no, but recommended | | Address the game server must send the logs to, from the point of view of the game server (e.g. `http://192.168.1.10:8080`). If it's not set, `tmtLogAddress` must be set for every match. |
| `TMT_ALLOW_ANONYMOUS` | no | `false` | `true`: matches can be created without an access token, see [Anonymous Access](#anonymous-access). |
| `TMT_PORT` | no | `8080` | HTTP port that TMT listens on. |
| `TMT_STORAGE_FOLDER` | no | `storage` | Folder where TMT stores its data. A relative path starts at the working directory (docker: `/app/backend`). |
| `TMT_SAY_PREFIX` | no | `[TMT] ` (with a space at the end) | Ingame prefix of every chat message sent by TMT. |
| `TMT_DEBUG_LOG` | no | `false` | `true`: writes everything the game servers send to TMT, and TMT's own messages for each match, into `<TMT_STORAGE_FOLDER>/debug-logs/<match id>.log`. For troubleshooting and development. The files are never deleted and can get large (several MB per match). They contain chat messages, Steam IDs and every RCON command, including passwords and the secret of the log address. |



### User of the Docker Container

These variables only exist in the docker image:

| Variable | Default | Description |
| --- | --- | --- |
| `PUID` | `1000` | ID of the user TMT runs as. |
| `PGID` | `1000` | ID of the group TMT runs as. |

At every start the storage folder and everything in it is given to this user and group.
To access the files without `sudo`, use the IDs of your own user (`id -u` and `id -g`).

- `PUID=0` runs TMT as root and doesn't change the owner,
  e.g. if the storage folder is on a network drive which doesn't allow that.
- `user:` in the `compose.yaml` (or `--user` for `docker run`) works, too. `PUID` and `PGID` are ignored then,
  and the storage folder must already be writable for this user.



## Match Configuration

This section describes all properties you can set when creating a match, either in the web frontend or with the API.
See [Create a Match](#2-create-a-match) for a small example payload and how to send it.



### Match Properties

| Property | Required | Default | Description |
| --- | --- | --- | --- |
| `mapPool` | yes | | List of maps the teams can pick or ban, see [Maps](#maps). Can be empty (`[]`) if only fixed maps are played. |
| `electionSteps` | yes | | How the maps and starting sides are chosen, see [Election Steps](#election-steps). |
| `teamA`, `teamB` | yes | | The two teams, see the next table. |
| `gameServer` | yes | | Game server with `ip`, `port` and `rconPassword`. Use `null` to let TMT choose a free one from its pool of managed game servers. |
| `passthrough` | no | `null` | Id of the match in your own system. It is part of all responses and webhooks. |
| `rconCommands` | no | no commands | Commands TMT executes on the game server, see [RCON Commands](#rcon-commands). |
| `canClinch` | no | `true` | `true`: the match ends as soon as a team cannot be overtaken (e.g. after 2:0 in a BO3). `false`: all maps are played. |
| `matchEndAction` | no | `NONE` | What happens some time (at least 60 seconds) after the match end: `NONE`, `KICK_ALL` (kick all players) or `QUIT_SERVER` (shut down the game server). |
| `mode` | no | `SINGLE` | `SINGLE`: TMT stops the match after its end. `LOOP`: the match starts again with the election. |
| `tmtLogAddress` | no | `TMT_LOG_ADDRESS` | Address the game server sends its logs to. Required if `TMT_LOG_ADDRESS` is not set (see [Configuration](#configuration)). |
| `webhookUrl` | no | `null` | Address TMT sends events to, see [Webhooks](#webhooks). |
| `webhookHeaders` | no | no headers | Additional headers for each webhook request, e.g. for authentication. |

`teamA` and `teamB` have these properties:

| Property | Required | Default | Description |
| --- | --- | --- | --- |
| `name` | yes | | Name of the team. |
| `passthrough` | no | `null` | Id of the team in your own system. It is part of all responses and webhooks. |
| `advantage` | no | `0` | Number of maps the team has already won when the match starts, e.g. `1` for the winner of the upper bracket in a final. |
| `playerSteamIds64` | no | `[]` | Steam IDs (Steam ID 64) of the players. They are assigned to the team automatically and cannot change it. All other players choose their team with `.team`. |



### Maps

The names in `mapPool` and of fixed maps can have these formats:

| Format | Example | Description |
| --- | --- | --- |
| `<map>` | `de_ancient` | Map which is installed on the game server. |
| `<workshop id>` | `3070923343` | Workshop map, the name consists of digits only. |
| `<map or workshop id>/<friendly name>` | `3070923343/fy_pool_day` | The players see and type the friendly name (e.g. `.ban fy_pool_day`). Recommended for workshop maps. It must not contain spaces, `/`, `"` or `;`. |



### Election Steps

The election decides which maps are played and which team starts on which side.
It takes place in the ingame chat (see [Ingame Chat Commands](#ingame-chat-commands)) before the first map.

`electionSteps` is a list of steps which are executed from top to bottom. There are two kinds of steps:

- **Remove a map:** a map is banned from the map pool. The step only has a `map` property.
- **Add a map:** a map is chosen and will be played. The step also needs a `side` property for the starting sides.

The maps are played in the same order in which they were added.
So the number of steps which add a map is the number of maps in the series (e.g. three for a BO3).

Example with the map pool `de_ancient`, `de_inferno` and `de_nuke` (BO1):

| Step | What happens | Remaining map pool |
| --- | --- | --- |
| `{ "map": { "mode": "BAN", "who": "TEAM_A" } }` | Team A writes `.ban de_nuke` | `de_ancient`, `de_inferno` |
| `{ "map": { "mode": "BAN", "who": "TEAM_B" } }` | Team B writes `.ban de_ancient` | `de_inferno` |
| `{ "map": { "mode": "RANDOM_PICK" }, "side": { "mode": "KNIFE" } }` | Only `de_inferno` is left, so it will be played. The winner of a knife round chooses the starting side. | |

A `RANDOM_PICK` with only one map left is the usual way to play the last remaining map (decider).

_Example screenshot: The match page shows the result of the election (BO3 from [Common Election Steps](#common-election-steps)):_
![Election summary (screenshot)](docs/screenshot-election.png)



#### Map Modes

| `map.mode` | Who decides | Map is played | Map is removed from the map pool | Additional properties |
| --- | --- | --- | --- | --- |
| `BAN` | one team | no | yes | `map.who` |
| `RANDOM_BAN` | TMT (random) | no | yes | |
| `PICK` | one team | yes | yes | `map.who`, `side` |
| `AGREE` | both teams must agree on the same map | yes | yes | `side` |
| `RANDOM_PICK` | TMT (random) | yes | yes | `side` |
| `FIXED` | you, with `map.fixed` (e.g. `de_ancient`) | yes | no, the map pool is ignored | `map.fixed`, `side` |



#### Side Modes

| `side.mode` | Who decides | Additional properties |
| --- | --- | --- |
| `KNIFE` | the winner of a knife round, which is played directly before the map | |
| `PICK` | one team during the election | `side.who` |
| `RANDOM` | TMT (random) | |
| `FIXED` | you, with `side.fixed` (e.g. `TEAM_A_CT`) | `side.fixed` |

`side.fixed` consists of a team and its starting side:
`TEAM_A_CT`, `TEAM_A_T`, `TEAM_B_CT`, `TEAM_B_T`, `TEAM_X_CT`, `TEAM_X_T`, `TEAM_Y_CT` or `TEAM_Y_T`.
The other team starts on the other side, so `TEAM_A_CT` and `TEAM_B_T` have the same meaning.



#### Teams (`who`)

| `who` | Description |
| --- | --- |
| `TEAM_A`, `TEAM_B` | The teams `teamA` and `teamB` of the match. Use them if it is already known which team begins. |
| `TEAM_X`, `TEAM_Y` | Not known beforehand: the first team which acts in a step of `TEAM_X` becomes `TEAM_X` for the rest of the election, the other team becomes `TEAM_Y` (and vice versa if the first step is for `TEAM_Y`). |

With `TEAM_X` and `TEAM_Y` the teams can decide on their own who begins (e.g. with a coin toss).
Both kinds can be combined in the same election.



#### Rules

TMT rejects the match with status `400` if one of these rules is violated:

- At least one step must add a map.
- The map pool must contain at least as many maps as there are steps, not counting steps with a `FIXED` map.
- A side can only be fixed to `TEAM_X` or `TEAM_Y` if there is a previous pick or ban by one of them.



#### Common Election Steps

The examples expect a map pool with seven maps, unless stated otherwise.

**BO1:** the teams ban alternately, the last remaining map is played.

```json
{
    "electionSteps": [
        { "map": { "mode": "BAN", "who": "TEAM_A" } },
        { "map": { "mode": "BAN", "who": "TEAM_B" } },
        { "map": { "mode": "BAN", "who": "TEAM_A" } },
        { "map": { "mode": "BAN", "who": "TEAM_B" } },
        { "map": { "mode": "BAN", "who": "TEAM_A" } },
        { "map": { "mode": "BAN", "who": "TEAM_B" } },
        { "map": { "mode": "RANDOM_PICK" }, "side": { "mode": "KNIFE" } }
    ]
}
```

**BO3:** ban, ban, pick, pick, ban, ban and the last remaining map as decider.
If a team picks a map, the other team chooses its starting side.

```json
{
    "electionSteps": [
        { "map": { "mode": "BAN", "who": "TEAM_A" } },
        { "map": { "mode": "BAN", "who": "TEAM_B" } },
        { "map": { "mode": "PICK", "who": "TEAM_A" }, "side": { "mode": "PICK", "who": "TEAM_B" } },
        { "map": { "mode": "PICK", "who": "TEAM_B" }, "side": { "mode": "PICK", "who": "TEAM_A" } },
        { "map": { "mode": "BAN", "who": "TEAM_A" } },
        { "map": { "mode": "BAN", "who": "TEAM_B" } },
        { "map": { "mode": "RANDOM_PICK" }, "side": { "mode": "KNIFE" } }
    ]
}
```

**Like the Premier mode of Counter-Strike 2 (BO1):** the team which begins bans two maps, the other team bans three maps,
then the first team bans one more map. The other team chooses its starting side on the last remaining map.
The teams decide on their own who begins (`TEAM_X`).

```json
{
    "electionSteps": [
        { "map": { "mode": "BAN", "who": "TEAM_X" } },
        { "map": { "mode": "BAN", "who": "TEAM_X" } },
        { "map": { "mode": "BAN", "who": "TEAM_Y" } },
        { "map": { "mode": "BAN", "who": "TEAM_Y" } },
        { "map": { "mode": "BAN", "who": "TEAM_Y" } },
        { "map": { "mode": "BAN", "who": "TEAM_X" } },
        { "map": { "mode": "RANDOM_PICK" }, "side": { "mode": "PICK", "who": "TEAM_Y" } }
    ]
}
```

**Double elimination final:** a BO3 in which one team starts with a 1:0 lead because of its `advantage`.
So only two maps are elected: team A needs to win one of them, team B needs to win both.

```json
{
    "teamA": { "name": "Alpha", "advantage": 1 },
    "teamB": { "name": "Bravo" },
    "electionSteps": [
        { "map": { "mode": "BAN", "who": "TEAM_A" } },
        { "map": { "mode": "BAN", "who": "TEAM_B" } },
        { "map": { "mode": "PICK", "who": "TEAM_A" }, "side": { "mode": "PICK", "who": "TEAM_B" } },
        { "map": { "mode": "PICK", "who": "TEAM_B" }, "side": { "mode": "PICK", "who": "TEAM_A" } }
    ]
}
```

**No election:** the maps and sides are already known, e.g. because they were elected in your own system.
The map pool is not needed.

```json
{
    "mapPool": [],
    "electionSteps": [
        { "map": { "mode": "FIXED", "fixed": "de_ancient" }, "side": { "mode": "FIXED", "fixed": "TEAM_A_CT" } },
        { "map": { "mode": "FIXED", "fixed": "de_nuke" }, "side": { "mode": "FIXED", "fixed": "TEAM_B_CT" } },
        { "map": { "mode": "FIXED", "fixed": "de_inferno" }, "side": { "mode": "KNIFE" } }
    ]
}
```



### RCON Commands

`rconCommands` contains up to four lists of commands which TMT executes on the game server:

| Property | Executed |
| --- | --- |
| `init` | When the match is created, and again if the game server was restarted or changed in the meantime. |
| `knife` | Before every knife round. |
| `match` | Before every map goes live (after the warmup or the knife round). Must also revert the settings made in `knife`. |
| `end` | When TMT stops the match: some time after the match end (not in loop mode) or if it is stopped manually. |

These placeholders are replaced before the commands are executed:

| Placeholder | Description |
| --- | --- |
| `%TMT_TEAM_A_NAME%`, `%TMT_TEAM_B_NAME%` | Names of the teams. |
| `%TMT_MAP_NAME%` | Name of the current map (the friendly name if there is one). Empty in `init` when the match is created. |
| `%TMT_MAP_NUMBER%` | Number of the current map, starting with 1. Empty in `init` when the match is created. |

Example:

```json
{
    "rconCommands": {
        "init": [
            "game_type 0; game_mode 1; sv_game_mode_flags 0; sv_skirmish_id 0",
            "hostname Match: %TMT_TEAM_A_NAME% - %TMT_TEAM_B_NAME%"
        ],
        "knife": [
            "mp_give_player_c4 0; mp_startmoney 0; mp_ct_default_secondary \"\"; mp_t_default_secondary \"\""
        ],
        "match": [
            "mp_give_player_c4 1; mp_startmoney 800; mp_ct_default_secondary \"weapon_hkp2000\"; mp_t_default_secondary \"weapon_glock\"",
            "mp_overtime_enable 1",
            "say > HF & GL - %TMT_MAP_NUMBER%. map: %TMT_MAP_NAME% <"
        ],
        "end": ["say > MATCH END <"]
    }
}
```

The game mode should be set in `init`. It becomes active when the next map is loaded, which TMT does after the election:

| Game mode | Commands |
| --- | --- |
| Competitive | `game_type 0; game_mode 1; sv_game_mode_flags 0; sv_skirmish_id 0` |
| Short competitive | `game_type 0; game_mode 1; sv_game_mode_flags 32; sv_skirmish_id 0` |
| Wingman (2on2) | `game_type 0; game_mode 2; sv_game_mode_flags 0; sv_skirmish_id 0` |

See also [Game Modes](https://developer.valvesoftware.com/wiki/Counter-Strike:_Global_Offensive/Game_Modes) on Valve's wiki.



## Integrate TMT into Another System

This guide shows how a 3rd party system (e.g. a tournament system) can control TMT with the HTTP API.
The examples use `curl`. TMT is running at `192.168.1.10` and the game server at `192.168.1.20`,
replace them with your own addresses.
All endpoints and properties are described in the [API](#api) section.



### 1. Get an Access Token

Add an own global access token for your system to the `access_tokens.json` file and restart TMT
(see [Global Access Tokens](#global-access-tokens)). Send it with every request in the `Authorization` header.

Check if the token is valid (responds with `204`, or `401` if the token is invalid):

```sh
curl -i -X POST http://192.168.1.10:8080/api/login -H "Authorization: Bearer <token>"
```

Keep the token secret: requests should be sent by the backend of your system, not by the browser of your users.



### 2. Create a Match

The easiest way to get the JSON payload is the web frontend:

1. Log in, open the page to create a match and fill in the form.
2. Copy the content of the "JSON Payload" field at the end of the advanced settings.
   It always contains the current values of the form, the match doesn't have to be created.
3. Use it as a template in your system and replace the values which are different for every match
   (e.g. team names, `passthrough` and `gameServer`).

Check the `tmtLogAddress` in the payload: it must be reachable from the game server.
It can be removed if `TMT_LOG_ADDRESS` is set (see [Configuration](#configuration)).

A small example (`match.json`):

```json
{
    "passthrough": "match-42",
    "mapPool": ["de_ancient", "de_inferno", "de_nuke"],
    "teamA": { "name": "Alpha", "passthrough": "team-1" },
    "teamB": { "name": "Bravo", "passthrough": "team-2" },
    "electionSteps": [
        { "map": { "mode": "BAN", "who": "TEAM_A" } },
        { "map": { "mode": "BAN", "who": "TEAM_B" } },
        { "map": { "mode": "RANDOM_PICK" }, "side": { "mode": "KNIFE" } }
    ],
    "gameServer": { "ip": "192.168.1.20", "port": 27015, "rconPassword": "secret" },
    "webhookUrl": "https://example.com/tmt-webhook",
    "webhookHeaders": { "Authorization": "Bearer my-secret" }
}
```

All properties are described in [Match Configuration](#match-configuration),
including templates for the [election steps](#common-election-steps).

```sh
curl -X POST http://192.168.1.10:8080/api/matches \
    -H "Authorization: Bearer <token>" \
    -H "Content-Type: application/json" \
    -d @match.json
```

TMT connects to the game server and responds with `201` and the created match. Store these properties:

- `id`: needed for all further requests
- `tmtSecret`: access token for this match only (see [Match Specific Access Tokens](#match-specific-access-tokens)).
  Use it to give somebody full access to only this match in the web frontend:
  `http://192.168.1.10:8080/matches/<id>?secret=<tmtSecret>`

If the match cannot be created the response contains an error message,
e.g. with status `400` (invalid payload), `409` (game server already in use or no free game server available)
or `500` (e.g. no connection to the game server).



### 3. Follow the Match

Set `webhookUrl` when creating the match to get informed about its progress (see [Webhooks](#webhooks)).
The endpoint in your system should:

1. Check the header you have set in `webhookHeaders`, so nobody else can send fake results.
2. Find the match in your system with `matchPassthrough` (or `matchId`).
3. Handle the `type`s you need and ignore all others (new ones might be added), for example:
   - `MAP_START`: show the match as live
   - `ROUND_END`: update the live score
   - `MAP_END`: save the result of the map
   - `MATCH_END`: save the final result (`winnerTeam`, `wonMapsTeamA`, `wonMapsTeamB` and `mapResults`)

Failed webhook requests are not repeated. So don't rely on them alone for important data like the final result:
you can request the current state of the match at any time.

```sh
# a specific match
curl http://192.168.1.10:8080/api/matches/<id> -H "Authorization: Bearer <token>"

# find matches by your own id
curl "http://192.168.1.10:8080/api/matches?passthrough=match-42" -H "Authorization: Bearer <token>"
```



### 4. Update a Match

Send only the properties you want to change:

```sh
curl -X PATCH http://192.168.1.10:8080/api/matches/<id> \
    -H "Authorization: Bearer <token>" \
    -H "Content-Type: application/json" \
    -d '{ "webhookUrl": "https://example.com/new-webhook" }'
```

The web frontend helps here, too: choose "Edit Match" in the menu of a match and change the values.
The "JSON Payload" field then contains only the changed properties.

- `teamA` and `teamB` are always replaced completely,
  so also send the values which should stay the same (e.g. `passthrough`).
- Changes of `mapPool` and `electionSteps` should be sent together with `"_restartElection": true`.
  **This starts the match from the beginning**, already played maps are lost.



### 5. Stop a Match

To cancel a match, or to stop it early:

```sh
curl -X DELETE http://192.168.1.10:8080/api/matches/<id> -H "Authorization: Bearer <token>"
```

TMT executes the `end` rcon commands, disconnects from the game server and sends the `MATCH_STOP` webhook.
The game server can be used for another match afterwards.
The data of the match is not deleted and can still be requested.

This is not needed after a regular match end: TMT stops the match automatically a short time after `MATCH_END`
(at least 60 seconds). Only matches in loop mode run until they are stopped.

A match which was stopped by mistake can be continued:

```sh
curl -X PATCH http://192.168.1.10:8080/api/matches/<id>/revive -H "Authorization: Bearer <token>"
```



## API

See [`backend/swagger.json`](backend/swagger.json).
You might want to copy its content and paste it into https://editor.swagger.io/.
A running TMT instance provides the same file at `/api` (e.g. http://192.168.1.10:8080/api).



### Webhooks

TMT can send events of a match to another system in real time.
Webhooks are configured per match, either in the web frontend or with these properties
when creating or updating a match via the API:

```json
{
    "webhookUrl": "https://example.com/tmt-webhook",
    "webhookHeaders": {
        "Authorization": "Bearer my-secret"
    }
}
```

The `webhookHeaders` are optional and will be added to each webhook request (e.g. for authentication).

Each event is sent as a separate HTTP POST request with a JSON body:

| Event type          | Sent when |
| ------------------- | --- |
| `MAP_ELECTION_END`  | all maps and sides are elected |
| `KNIFE_END`         | the knife round is over |
| `KNIFE_SIDE_CHOSEN` | the winner of the knife round has chosen a starting side |
| `MAP_START`         | a map goes live (after the warmup or the knife round) |
| `ROUND_END`         | a round is over (except knife rounds) |
| `MAP_END`           | a map is over |
| `MATCH_END`         | the match is over, contains the results of all finished maps |
| `MATCH_STOP`        | TMT stops supervising the match (stopped manually, or some time after `MATCH_END` if loop mode is not used) |
| `NEEDS_ATTENTION`   | a player calls an admin with `.admin`, or `needsAttentionSince` is set via the API. Not sent again until it is reset. Contains the player and the team (both `null` if set via the API, the team is also `null` if the player has not joined one) |
| `CHAT`              | a chat message is written by a player (including ingame commands) or the server console |

Example (`ROUND_END`):

```json
{
    "timestamp": "2026-01-31T18:30:00.000Z",
    "matchId": "mhvXdrZT4jP5T8vBxuvm75",
    "matchPassthrough": "match-42",
    "type": "ROUND_END",
    "mapIndex": 0,
    "mapName": "de_ancient",
    "matchMapCount": 3,
    "winnerTeam": {
        "passthrough": "team-1",
        "name": "Alpha",
        "advantage": 0,
        "playerSteamIds64": []
    },
    "scoreTeamA": 5,
    "scoreTeamB": 3
}
```

The first four properties are part of every event. Use the `passthrough` properties of the match and the teams
to store the ids of your own system, so you can assign the events to your data.
All events are described in [`common/types/events.ts`](common/types/events.ts).

Events are sent only once: the response is ignored and failed requests
(e.g. connection errors, error status codes or no response within 10 seconds) are not repeated.
Missed events can be requested with `GET /api/matches/{id}/events` (returns the last 1000 events of the match,
including types which are not sent as webhook).



## Security / Authentication

There are two types of authentication:

- global access
- match specific access

Global access tokens have full permissions. Match specific ones can only access their own match.

Both are used in client requests in the Authorization header with a "Bearer "-prefix:

    ...
    Authorization: Bearer 2Mgog6ATqAs495NtUQUsph
    ...



### Global Access Tokens

Global access tokens are persisted in the storage folder in the file `access_tokens.json`.

Example:

```json
{
    "2Mgog6ATqAs495NtUQUsph": {
        "comment": "first auto generated access token"
    },
    "knRRkV41yLBUw1eVwRD9VF": {
        "comment": "Jens"
    },
    "vZQjPZBXRAK6yhCwoboxWk": {
        "comment": "tournament system"
    }
}
```

The keys are the tokens. Multiple tokens are possible.
The `comment` is optional and might be used in logging.

The file must be valid JSON (no comments or trailing commas), otherwise its tokens are ignored.
It is only read at startup, so restart TMT after changing it.

If the file does not exist at startup a new one with a single auto generated global access token will be created.



### Match Specific Access Tokens

Every match will have a `tmtSecret` property. This can be used in the same way as a global access token.



### Anonymous Access

By default an access token is required to create a match.
Set the environment variable `TMT_ALLOW_ANONYMOUS` to `true` to allow everybody who can reach TMT to:

- create matches, also on your managed game servers
- manage their own matches (with the `tmtSecret`), including executing rcon commands on the game server
- use the presets which are public ("Can be used by: Everybody")

Everything else still requires a global access token. Requests with a wrong token are always rejected.

> [!WARNING]
> Only allow anonymous access if you trust everybody who can reach TMT, e.g. in a local network.



## Troubleshooting

**TMT doesn't react to chat commands**

The game server cannot send its logs to TMT, check the log address (see [Prerequisites](#prerequisites)):

- About 2 seconds after the match was created, TMT writes `TMT IS ONLINE` in the chat via RCON.
  If you see this message but TMT doesn't answer `.help`, the RCON connection works, but the logs don't arrive.
- Enter `logaddress_list_http` in the console of the game server to see the address TMT has registered.
  It must be reachable from the game server (not `localhost` if TMT and the game server run in separate docker containers).
  Test it on the game server machine, e.g. `curl http://192.168.1.10:8080/api` must return the API description.
- Each match keeps the log address it was created with, so changing `TMT_LOG_ADDRESS` doesn't fix existing matches.
  Change the "TMT Log Address" of the match on its edit page (or `tmtLogAddress` with the API) instead,
  TMT registers the new address within 30 seconds.

**The match cannot be created (no connection to the game server)**

TMT connects to the game server via RCON (TCP, same port as the game server):
check the IP address, the port and the RCON password, and that `rcon_password` is set on the game server.

**TMT answers "PLAYER ... NOT ASSIGNED!"**

The player must choose a team with `.team a` or `.team b` first,
or add the Steam IDs of the players to the teams (`playerSteamIds64`, see [Match Properties](#match-properties)).

**The match is not live any more**

E.g. because the game server was not reachable when TMT started.
Click "Start Supervising" on the match page (or use the `revive` endpoint, see [5. Stop a Match](#5-stop-a-match)).

**Reporting a bug**

Set `TMT_DEBUG_LOG` to `true` (see [Configuration](#configuration)), restart TMT and reproduce the problem.
Then attach the file of the match from `debug-logs` in the storage folder (named after the match id) to the bug report.
Remove the passwords and secrets first: the file contains every RCON command TMT sent to the game server.



---



# Development

You need Node.js 26. Install the dependencies once with `npm ci` in the root folder
(backend and frontend are npm workspaces, so one install is enough). Run all commands there, too.

| Command | Description |
| --- | --- |
| `npm run dev` | Start the backend (http://localhost:8080) and the frontend (http://localhost:5173) with hot reloading. |
| `npm test` | Run the backend tests. |
| `npm run test:e2e` | Run the browser tests, need Chrome or Chromium. |
| `npm run check` | Check the code: formatting, types and lint rules. |
| `npm run format` | Format the code. |
| `npm run dev:demo` | Start the [demo](frontend/demo/README.md), which runs completely in the browser. |
| `docker build -t tmt2 .` | Build the docker image. |



---



# Project Status

TMT is feature complete: it does what it was made for, and no bigger changes are planned.

- **Found a bug?** Please [open an issue](https://github.com/JensForstmann/tmt2/issues),
  see "Reporting a bug" in [Troubleshooting](#troubleshooting).
- **Have an idea for a feature?** You're welcome to open an issue for it, too,
  but there is no guarantee that it will be added.
- **Want to build your own ideas?** Fork the repository and make it your own, the [MIT license](LICENSE) allows that.



---



> This project is a complete rewrite of the former [TMT](https://github.com/JensForstmann/CSGO-PHP-TournamentMatchTracker).
