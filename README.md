# TMT2 - Tournament Match Tracker 2

[![GitHub Actions Workflow Status](https://img.shields.io/github/actions/workflow/status/JensForstmann/tmt2/docker.yml?label=docker%20build)](https://github.com/JensForstmann/tmt2/actions/workflows/docker.yml)
[![Docker Pulls](https://img.shields.io/docker/pulls/jensforstmann/tmt2)](https://hub.docker.com/r/jensforstmann/tmt2)
[![Docker Image Size](https://img.shields.io/docker/image-size/jensforstmann/tmt2/latest?label=docker%20image%20size)](https://hub.docker.com/r/jensforstmann/tmt2)



TMT is a tool that tracks/watches/observes a Counter-Strike 2 match.

It will keep track of matches and can interact with 3rd party applications like tournament systems,
websites or others via a REST API and webhooks to send real time notifications.

**FEATURES**

- Fully configure the tournament match beforehand (and edit it after it's created)
- Play as many maps as you want in a series (BO1, BO2, BO3, BO*...)
- Configure how to ban and pick maps & sides, even knife-for-side is supported
- Support for workshop maps
- Automatic map changes & side switches
- Ingame chat commands for the players (see section [Ingame Chat Commands](#ingame-chat-commands))
- Integrated support for round backups and rollbacks
- REST API to fully control TMT from another system
- Webhooks to receive real time updates (see section [Webhooks](#webhooks))
- Loop Mode (TMT starts over after the match ends, useful for public servers)
- Web frontend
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

_Example screenshot: Banning a map from the map pool:_
![Ban a map (screenshot)](docs/screenshot-ban-map.png)



---



Table of Contents:

- [TMT2 - Tournament Match Tracker 2](#tmt2---tournament-match-tracker-2)
  - [Getting Started](#getting-started)
    - [Docker Tags](#docker-tags)
    - [Create your first Match](#create-your-first-match)
    - [Ingame Chat Commands](#ingame-chat-commands)
  - [Configuration](#configuration)
  - [Integrate TMT into another System](#integrate-tmt-into-another-system)
    - [1. Get an Access Token](#1-get-an-access-token)
    - [2. Create a Match](#2-create-a-match)
    - [3. Follow the Match](#3-follow-the-match)
    - [4. Update a Match](#4-update-a-match)
    - [5. Stop a Match](#5-stop-a-match)
  - [API](#api)
    - [Webhooks](#webhooks)
  - [Security / Authentication](#security--authentication)
    - [global access tokens](#global-access-tokens)
    - [match specific access tokens](#match-specific-access-tokens)
- [Development](#development)
  - [Docker](#docker)
  - [Install dependencies and run application in development mode](#install-dependencies-and-run-application-in-development-mode)
  - [Build docker image](#build-docker-image)



## Getting Started

TMT2 is available on docker hub: https://hub.docker.com/r/jensforstmann/tmt2

TMT and the game server must be able to reach each other:

- TMT connects to the game server via RCON (TCP, same port as the game server), so `rcon_password` must be set there.
- The game server sends its logs to TMT via HTTP. The address for this is the log address (`TMT_LOG_ADDRESS`).
  It must be reachable **from the game server**, so `localhost` or `127.0.0.1` usually only work
  if both run directly on the same machine (and not in separate docker containers).

You can either use a [docker compose file (compose.yaml)](compose.yaml) or run it directly with `docker run`
(replace `192.168.1.10` with the address of the machine TMT is running on):

```sh
docker run --name tmt2 -d -p 8080:8080 -e TMT_LOG_ADDRESS=http://192.168.1.10:8080 jensforstmann/tmt2
```

With docker compose add the log address to the `tmt2` service:

```yaml
environment:
  - TMT_LOG_ADDRESS=http://192.168.1.10:8080
```

Data will be written within the container to `/app/backend/storage`.
To keep the files with different containers
you can either specify a docker volume or a path on the local system:

```sh
# docker volume
docker run --name tmt2 -d -p 8080:8080 -e TMT_LOG_ADDRESS=http://192.168.1.10:8080 -v dockerVolumeName:/app/backend/storage jensforstmann/tmt2

# local host directory
docker run --name tmt2 -d -p 8080:8080 -e TMT_LOG_ADDRESS=http://192.168.1.10:8080 -v /home/tmt2/storage:/app/backend/storage jensforstmann/tmt2
```

The matches which are neither finished nor stopped will be loaded on application start.



### Docker Tags

| Tag | Description |
| --- | --- |
| `latest` | latest release (used if no tag is specified) |
| `2`, `2.9`, `2.9.1` | specific release, `2` and `2.9` are updated with each new matching release (e.g. `2.9.2`) |
| `dev` | latest commit on the `main` branch, contains unreleased changes and might be unstable |
| `<commit hash>` | specific push to the `main` branch (full hash of its last commit) |

For tournaments it's recommended to use a specific version (e.g. `jensforstmann/tmt2:2.9.1`),
so that TMT is not updated unexpectedly. See the [changelog](CHANGELOG.md) before updating to a new major version.



### Create your first Match

After running the container you can open the web frontend: http://192.168.1.10:8080
(replace `192.168.1.10` with the address of the machine TMT is running on)

Check the "TMT Log Address" when creating a match: if `TMT_LOG_ADDRESS` is not set,
the address from your browser is prefilled.
It might not be reachable from the game server, especially if you have opened the web frontend via `localhost`.



_Example screenshot: Create a new match from the web frontend (both dark and light mode available):_
![Create a new match (screenshot)](docs/screenshot-create-match.png)



Even without an admin token you can create and manage matches (but only your own ones).
If you want to know your admin token (a random one is generated at the first startup)
take a look at the `access_tokens.json` file in the storage folder.
It is also printed in the first lines of the log output (`docker logs tmt2`),
but only at the startup which generated it.



### Ingame Chat Commands

While TMT watches a match the players can use ingame chat commands to communicate with TMT.
Every command can be used with `.` or `!` as prefix (e.g. `.ready` or `!ready`):

- `.team a` or `.team b` - you need to choose a team before you can execute most of the other commands
  (not needed for `.pause`, `.tac`, `.admin` and `.version`, or if your Steam ID is already configured for a team),
  check the response in the chat to be sure you've joined the right one,
  also check the scoreboard (team names are visible there) if you're on the right side (CT/T)
- at any time:
  - `.help` - show the currently available commands
  - `.admin` - call an admin (the match will be marked as needing attention in the web frontend)
  - `.version` - show the version of TMT
- during the map election process:
  - `.ban` - ban a map from the map pool
  - `.pick` - pick a map to be played
  - `.agree` - agree on a map together with the opponent (alias `.map`)
  - `.ct`/`.t` - select CT/T as your starting side
  - `.restart` - restart the election process
- during and after the knife round (if one takes place)
  - `.restart` - restart the knife round
  - `.ct`/`.t` - select CT/T as your starting side
  - `.stay` - stay on your side
  - `.switch` - switch the sides (alias `.swap`)
- during the warmup
  - `.ready` - set your team as ready (alias `.rdy`)
  - `.unready` - set your team as not ready (alias `.unrdy`)
- during the match
  - `.pause` - pause the match at the next freezetime (alias `.tech`)
  - `.unpause` - set your team as ready to continue (alias `.ready` & `.rdy`),
    the match continues when both teams are ready
  - `.unready` - set your team as not ready to continue (alias `.unrdy`)
  - `.tac` - like pause, but uses up a tactical timeout for that team
    (same as calling an ingame vote for a tactical timeout)



## Configuration

Just use these environment variables:

```sh
# http port that tmt listens on
TMT_PORT=8080

# the address the game server must send the logs to (from the pov of the game server)
# if not set a tmtLogAddress must be set for every match
TMT_LOG_ADDRESS=http://192.168.1.10:8080

# where tmt will store match data
TMT_STORAGE_FOLDER=storage

# ingame prefix to every chat message sent by this application
TMT_SAY_PREFIX="[TMT] "
```



## Integrate TMT into another System

This guide shows how a 3rd party system (e.g. a tournament system) can control TMT with the HTTP API.
The examples use `curl`. TMT is running at `192.168.1.10` and the game server at `192.168.1.20`,
replace them with your own addresses.
All endpoints and properties are described in the [API](#api) section.



### 1. Get an Access Token

Add an own global access token for your system to the `access_tokens.json` file and restart TMT
(see [global access tokens](#global-access-tokens)). Send it with every request in the `Authorization` header.

Check if the token is valid (responds with `204`, or `401` if the token is invalid):

```sh
curl -i -X POST http://192.168.1.10:8080/api/login -H "Authorization: Bearer <token>"
```

Keep the token secret: requests should be sent by the backend of your system, not by the browser of your users.



### 2. Create a Match

The easiest way to get the JSON payload is the web frontend:

1. Open the page to create a match and fill in the form.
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

- `passthrough`: ids of your own system for the match and the teams, they are part of the responses and webhooks.
- `gameServer`: use `null` to let TMT choose a free game server from its pool of managed game servers.
- See the [`examples`](examples) folder for more templates and an explanation of the election steps.

```sh
curl -X POST http://192.168.1.10:8080/api/matches \
    -H "Authorization: Bearer <token>" \
    -H "Content-Type: application/json" \
    -d @match.json
```

TMT connects to the game server and responds with `201` and the created match. Store these properties:

- `id`: needed for all further requests
- `tmtSecret`: access token for this match only (see [match specific access tokens](#match-specific-access-tokens)).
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

# find matches by your own id (failed attempts to create a match might be included as stopped matches)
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

See also the [`examples`](examples) folder.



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

Events are sent only once: the response is ignored and failed requests are not repeated.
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



### global access tokens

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



### match specific access tokens

Every match will have a `tmtSecret` property. This can be used in the same way as a global access token.



---



# Development

After starting the dev processes you can reach the backend & frontend at:

- Backend: http://localhost:8080
- Frontend: http://localhost:5173



## Docker

Docker is recommended as it's easy to use and doesn't require any other software to be installed
(if docker is already set up).

> *Note for Windows users:*
> 
> For better performance it's recommended to have docker (and this repo)
> installed **directly within** WSL (not using Windows Docker from WSL) or to run a Linux VM.

```shell
# Linux:
./dev-container.sh
```

```powershell
# Windows
.\dev-container.ps1
```



## Install dependencies and run application in development mode

Install dependencies (backend and frontend are npm workspaces, so one install in the root folder is enough):

```sh
npm install
```

Run backend with hot reloading:

```sh
npm run dev -w backend
```

Run frontend with hot reloading:

```sh
npm run dev -w frontend
```

Run both backend and frontend with hot reloading:

```sh
npm run dev
```



## Build docker image

To build a docker image locally:

```sh
docker build -t tmt2 .
```



---



> This project is a complete rewrite of the former [TMT](https://github.com/JensForstmann/CSGO-PHP-TournamentMatchTracker).
