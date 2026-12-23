# api

REST API backend for SciLog, built with [LoopBack 4](https://loopback.io/doc/en/lb4/index.html).

## Quick start

Start the development environment (API + MongoDB with seed data):

```bash
docker compose up
```

The API will be available at `http://localhost:3000/api/v1/explorer`.

## Logbook search

Pass `fuzzy=true&logbookId=<id>` to `GET /basesnippets/search={search}` to search one readable logbook, including replies and nested comments. Literal substring search remains the default.

```http
GET /basesnippets/search=beem%20alignmnt?fuzzy=true&logbookId=64e898e65b05b2003e22c2e4
```

Every whitespace-separated search word must match the same entry, reply or comment, in any order. Words may occur in different fields (name, description or entry text). For example, `beem alignmnt` matches “alignment of the beam”. Matching uses the defaults of `fast-fuzzy`. Digits participate in fuzzy matching, so `Si111` can match `Si110`. Tag and access-list selectors remain exact. You can set `caseSensitive=true`. Combining fuzzy and regex modes returns HTTP 400.

The API follows readable `subsnippets` from the selected logbook’s timeline entries. It skips deleted records, edit history and nested logbooks. A matching comment returns its timeline entry once, even when several comments match. Quoted replies are separate timeline entries. Use `filter.include` to load comments with the results.

Before deploying fuzzy search to an existing database, ensure the MongoDB index from `createIndexCommands.txt` exists. Run `db.Basesnippet.createIndex({parentId: 1})` in the SciLog database if needed. The Compose seed and schema migration create this index. MongoDB uses this index to fetch entries and their children in batches.

## Docker Compose services

| Service           | Description                                                        | Profile      |
| ----------------- | ------------------------------------------------------------------ | ------------ |
| `mongo`           | MongoDB 8 replica set                                              | *(default)*  |
| `mongo-seed`      | Seeds the database via `init/seed.js`                              | *(default)*  |
| `api-development` | Dev server with live reload (`npm run dev`)                        | *(default)*  |
| `api-test`        | Runs the test suite                                                | `test`       |
| `api-production`  | Production image (compiled JS only), runs with the example configs | `production` |

### Running tests

```bash
docker compose up --exit-code-from api-test api-test
```

### Building the production image

```bash
docker compose up api-production
```

## Dockerfile targets

The multi-stage Dockerfile exposes the following targets:

| Target        | Purpose                                                                                                                                                           |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `development` | Source-mounted dev server with watch mode. Runs as root so `npm install` works when you exec into the running container (e.g. after attaching from VSCode).      |
| `test`        | Runs `npm run test` once and exits. Kept separate from `development` so CI can build `--target test` without duplicating env vars, user, and command overrides.  |
| `production`  | Minimal runtime image: prod-only `node_modules` plus compiled `dist/`. No source, no dev deps, no build tooling.                                                  |

## Configuration

Copy the example files and edit as needed:

```bash
cp datasource.example.json datasource.json
cp oidc.example.json oidc.json
cp functionalAccounts.example.json functionalAccounts.json
```

These files are git-ignored. `api-development` reads them from the mounted source folder; `api-production` uses the example files instead.

## Task hierarchy writes

Use `/tasks` to change tasks. Generic snippet endpoints do not enforce task
hierarchy rules. For example, deleting a parent through `/basesnippets` can
leave its subtasks unreachable.

Moves, completion, deletion, restoration and task bulk updates use MongoDB
transactions for task documents. The shared snippet history is written separately
and can retain entries if a task transaction rolls back.
A replica set is required (Compose provides one). A transaction write conflict
returns HTTP 409 without an automatic retry.

Operations in one logbook can proceed concurrently. Validation sees the tree at
the time of the read. For example, adding a subtask while another user completes
its parent can leave an open subtask under a completed parent. Inserting a child
during deletion can orphan the child. Moving two tasks under each other at the
same time can create a cycle. Orphaned and cyclic branches are unreachable
from the logbook and will disappear from its task list.

`PATCH /tasks/{id}` and `PATCH /tasks/{id}/completion` return 204 on success.
Closing a task with unfinished subtasks requires `{ "isDone": true, "confirmed": true }`
on the completion endpoint. Otherwise the API returns 409. Reopening a task
also reopens its ancestors and leaves its descendants unchanged. Bulk updates
cannot change completion or move tasks.
