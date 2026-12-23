---
render_macros: true
---

<div id="overview"></div>

# Administer SciLog

<div id="underlying-infrastructure"></div>

Choose a setup based on what you need to run.

| Goal | Start here |
| --- | --- |
| Try SciLog or test an integration with sample data | [Run locally with Docker Compose](docker-compose.md) |
| Run the API and web app separately against a local MongoDB replica set | [Run without containers](run-without-containers.md) |
| Upgrade an existing database or retry a failed upgrade | [Run database migrations](migrations.md) |
| Run SciLog on a Kubernetes cluster | [Plan a Kubernetes deployment](kubernetes.md) |

<div id="understanding-the-components"></div><div id="backend"></div><div id="frontend"></div>

## How the services fit together

- **Web app** — SciLog uses Angular {{ web.dependencies["@angular/core"] }} with [zoneless change detection](https://angular.dev/guide/zoneless).
- **REST API** — SciLog uses LoopBack 4 on Node.js {{ api.engines.node | replace(" || ", " or ") }} to serve both the web app and the Python SDK.
- **[Python SDK](../integrations/python-sdk.md)** — Scripts can read and post entries using Python `{{ sdk["requires-python"] }}`.
- **Database** — MongoDB stores [logbooks and entries](../integrations/index.md#how-entries-relate-to-logbooks). Live updates require change streams, so use a replica set. The local Compose setup runs a single node with MongoDB {{ compose.services.mongo.image.split("@")[0].split(":")[1] }}.

When someone posts an entry, the API writes it to MongoDB. The API then forwards the change stream event to connected browsers over WebSockets. By the time the entry appears in the live timeline, MongoDB has already recorded it.

<div id="external-systems"></div>

Set up at least one location before creating logbooks. A location can represent a lab, a shared instrument or a beamline. The Compose setup creates a `test` location.

You can create logbooks manually or automate their creation. For example, the Paul Scherrer Institut (PSI) uses a [synchronization workflow](https://github.com/paulscherrerinstitute/scilog-ci/blob/main/.github/workflows/proposal-sync.yml) to create logbooks from proposals in DUO.

## Configuration reference

Use the linked templates as starting points. The API reads its configuration files at startup. The browser loads `/assets/config.json`.

| Setting | Purpose |
| --- | --- |
| [`functionalAccounts.json`](https://github.com/paulscherrerinstitute/scilog/blob/main/api/functionalAccounts.example.json) | Local accounts for administration and automation, and their roles |
| [`datasource.json`](https://github.com/paulscherrerinstitute/scilog/blob/main/api/datasource.example.json) | MongoDB connection and database |
| [`oidc.json`](https://github.com/paulscherrerinstitute/scilog/blob/main/api/oidc.example.json) | Institutional login, callback URL and group claims |
| [`config.json`](https://github.com/paulscherrerinstitute/scilog/blob/main/web/config.example.json) | Public API URL, sign-in options and branding |
| `BASE_PATH` | API route prefix, such as `/api/v1` |
| `MIGRATION_MODE` | `auto` (default) applies compatible changes and records breaking steps that would change nothing. It stops if a breaking step needs to modify existing data. In that case run `npm run migrate` explicitly. `all` runs even breaking migrations on startup. `manual` only checks the database. `skip` bypasses both and can serve incompatible data. Use `manual` with a separate migration job for multiple replicas. |
| `SESSION_SECRET` | Signs session cookies |
| `JWT_SECRET` | Signs API tokens |

The built-in SciLog logo changes on selected holidays and science days in the toolbar, on the sign-in page and in the About dialog. Set `"seasonalLogo": false` in the web configuration to keep the standard icon and wordmark year-round.

To use a custom logo, set `"logo": "assets/logo.png"` and serve the image at that path. Custom logos always take precedence and receive no seasonal decorations. Replace `favicon.png` separately for the browser tab.

Gravatar avatars are enabled by default. Set `"gravatarEnabled": false` in the web configuration to show initials throughout the app. The app then skips avatar requests, so it no longer triggers Gravatar lookups on the server. To restore avatars, remove the setting or set it to `true`. Reload the web app after changing this setting.

## Entry expiration

The [editing deadline](../user-guide/logbook.md#when-does-editing-expire) controls changes to an entry’s content. Expiration leaves the entry in the database and preserves read access. The API sets the three-day default in `api/src/repositories/autoadd.repository.base.ts` when an entry is created without [`expiresAt`](../integrations/rest-api.md#check-the-editing-deadline). Changing the default leaves existing deadlines in place.

## Check a running instance

Use the API base URL configured for your deployment. The local examples use `http://localhost:3000/api/v1`.

| Check | Expected result |
| --- | --- |
| `GET /health/live` | HTTP 200 when the API process is running |
| `GET /health` | HTTP 200 when MongoDB responds, HTTP 503 if the database check fails |
| Open the same logbook in two browser windows and send an entry in one | The entry appears in the other window without a refresh |

If the health checks pass but live updates fail, check MongoDB replica set status and WebSocket forwarding through your reverse proxy.
