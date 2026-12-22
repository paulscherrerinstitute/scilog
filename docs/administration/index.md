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
| `SESSION_SECRET` | Signs session cookies |
| `JWT_SECRET` | Signs API tokens |

The built-in SciLog logo changes on selected holidays and science days in the toolbar, on the sign-in page and in the About dialog. Set `"seasonalLogo": false` in the web configuration to keep the standard icon and wordmark year-round.

To use a custom logo, set `"logo": "assets/logo.png"` and serve the image at that path. Custom logos always take precedence and receive no seasonal decorations. Replace `favicon.png` separately for the browser tab.

Gravatar avatars are enabled by default. Set `"gravatarEnabled": false` in the web configuration to show initials throughout the app. The app then skips avatar requests, so it no longer triggers Gravatar lookups on the server. To restore avatars, remove the setting or set it to `true`. Reload the web app after changing this setting.

## Entry expiration

The [editing deadline](../user-guide/logbook.md#when-does-editing-expire) controls changes to an entry’s content. Expiration leaves the entry in the database and preserves read access. The API sets the three-day default in `api/src/repositories/autoadd.repository.base.ts` when an entry is created without [`expiresAt`](../integrations/rest-api.md#check-the-editing-deadline). Changing the default leaves existing deadlines in place.

## Upgrade saved dashboard views

The `/views` endpoints now enforce snippet permissions. Existing views keep their stored ACLs. A view without a matching `readACL` disappears from the user's dashboard, even if the user can open its parent logbook. The record remains available to administrators.

Before users resume saving layouts, sign in as an administrator and review `GET /views` for missing or empty `readACL`, `updateACL` and `deleteACL` fields. Verify the intended owner and sharing groups independently. Earlier versions accepted `ownerGroup` and other metadata from anonymous clients.

For a verified personal view, send `PATCH /views/{id}` with the owner's actual sign-in email in the missing ACLs. For example, a layout without any permissions could use this body.

```json
{
  "readACL": ["alice@example.org"],
  "updateACL": ["alice@example.org"],
  "deleteACL": ["alice@example.org"]
}
```

Preserve the existing name, `ownerGroup` and configuration. For shared views, confirm the groups allowed to read, edit and delete separately. Keep intentionally restricted permissions in place. Verify that the owner can reopen and save the layout and that unrelated accounts cannot see it.

## Check a running instance

Use the API base URL configured for your deployment. The local examples use `http://localhost:3000/api/v1`.

| Check | Expected result |
| --- | --- |
| `GET /health/live` | HTTP 200 when the API process is running |
| `GET /health` | HTTP 200 when MongoDB responds, HTTP 503 if the database check fails |
| Open the same logbook in two browser windows and send an entry in one | The entry appears in the other window without a refresh |

If the health checks pass but live updates fail, check MongoDB replica set status and WebSocket forwarding through your reverse proxy.
