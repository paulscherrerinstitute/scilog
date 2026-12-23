# api

REST API backend for SciLog, built with [LoopBack 4](https://loopback.io/doc/en/lb4/index.html).

## Quick start

Set up the [configuration files](#configuration) first. Then start the development environment with sample data.

```bash
docker compose up --build
```

The API will be available at `http://localhost:3000/api/v1/explorer`.

## Docker Compose services

| Service           | Description                                                        | Profile      |
| ----------------- | ------------------------------------------------------------------ | ------------ |
| `mongo`           | MongoDB 8 replica set                                              | *(default)*  |
| `mongo-seed`      | Seeds the database via `init/seed.js`                              | *(default)*  |
| `api-migrate` | Applies pending migrations after the seed job | *(default)* |
| `api-development` | Dev server with live reload (`npm run dev`)                        | *(default)*  |
| `api-test`        | Runs the test suite                                                | `test`       |
| `api-migrate-production` | Migrates the example database before the production API starts | `production` |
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

## Database migrations

See [Run database migrations](../docs/administration/migrations.md) for upgrade and recovery steps for source, Compose and Kubernetes deployments.

Set `MIGRATION_MODE` on the server or pass `migrationMode` to `SciLogDbApplication`. The application option takes precedence. Unknown modes stop startup. The explicit `npm run migrate` command works independently of this setting.

| Mode | Behaviour before opening the HTTP listener |
| --- | --- |
| `manual` | Read the migration history and lock. Refuse startup if the database is fresh, behind, incompatible or locked. |
| `auto` (default) | Apply compatible migrations and run ACL and schema updates. Record breaking steps that would change nothing as completed. Stop before the first step if a breaking change needs an explicit upgrade. Use with a single instance and no other writers. |
| `all` | Run all pending migrations at startup, including breaking changes, just like `npm run migrate`. Stop other writers and back up the database first. |
| `skip` | Bypass both checks and migrations. This can serve incompatible data. Reserve for isolated tests or controlled recovery. |

Automatic startup checks the entire pending sequence under the migration lock. Without migration history, SciLog treats all steps as pending. Each breaking step must confirm that it would change nothing before automatic startup can proceed. An interrupted breaking step requires an explicit retry. The dry run marks breaking steps with `[BREAKING]`.

Compose sets the API to `manual` and waits for a separate migration job to succeed. For other deployments, run the following from `api/` with the intended `datasource.json` before starting any API instances. Back up the database and stop all application writers before applying changes. The migration lock excludes other runners only.

```bash
npm run build
npm run migrate -- --dry-run
npm run migrate
```

The dry run lists pending numbered steps without scanning or writing application data. On first use, an existing database has no history, so all numbered backfills run against the existing data. MongoDB's `Migration` collection stores one record per numeric ID with the latest status, timestamps, and result. The processed count measures modified snippets. `MigrationState` records the outcome of the whole run. Manual startup requires a successful run, including the recurring ACL and index updates. Each migration run, including automatic migration at startup, also applies functional account groups from the database to existing snippet ACLs before the LoopBack schema update. This runs even when all numbered steps are complete. Dry runs skip it.

- On rollback, manual and automatic startup warn and allow a newer database only if every newer step completed with `breaking: false` and the whole run succeeded. The older runner skips ACL and schema updates in this case. Missing or inconsistent compatibility flags block startup. A breaking migration requires a compatible release or a database restore.
- Steps run sequentially. Completed steps cannot be selected for another run. The runner rejects gaps or mismatched entries in the recorded sequence.
- A failure stops the run with a nonzero exit code. Earlier writes remain. Repair the cause, such as a missing GridFS file, and rerun the command. The failed step starts again.
- A runner holds the `MigrationLock` document with `_id: "schema"`. After a hard stop, confirm the owning process has terminated before deleting that document by its ID and observed owner. Then rerun the command. Locks do not expire automatically.
- **Destructive** — `--rebuild` asks LoopBack to drop and recreate the schema, clears migration history and runs all steps on the rebuilt database.

### Adding a migration

Create one file in `src/migrations/` named `NNN-short-name.ts` with the next consecutive three-digit ID. Start it with a JSDoc header explaining why it is needed and how it transforms existing data. Default-export a class with a no-argument constructor that implements `Migration` and provides `async migrate(db: Db): Promise<number>`. Declare `readonly breaking = true` if older releases cannot safely read or write the migrated data, otherwise declare `readonly breaking = false`. MongoDB stores this flag with the migration. Keep it stable after release. Return the number of modified records, throw on failure and make writes safe to retry after partial completion.

Every migration must implement `wouldChange(db: Db): Promise<boolean>` alongside `migrate`. Reuse the same selection and transformation rules without writing data. Return `false` only when it is safe to skip the step, including after earlier pending steps run. Automatic startup checks only breaking migrations. A negative check records the step as completed with `processed: 0` and preserves the declared breaking flag for rollback checks.

`npm run build` and `npm run typecheck` generate the typed registry from source filenames. Restart `npm run dev` after adding or renaming files. Keep published filenames stable because MongoDB stores their IDs and names.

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

## WebSocket subscriptions

Upgrade the API, web client and Python SDK together. WebSocket authentication
requires protocol version 2, even on databases with no saved views to migrate.
Run `npm run migrate` before starting the new API if legacy views are present.

When saving a dashboard, use `filter.tagConditions` in each widget. The API
rejects legacy `filter.tags` and `filter.excludeTags` with HTTP 422, even if
empty. Refresh any tabs left open during the upgrade before saving again.

Subscriptions use `filter.tagConditions`. All nonempty groups must match.
Each group supports `any`, `all`, `none` or `exactlyOne`. Saved views and
subscriptions accept at most five distinct tags per `exactlyOne` group.
The Python SDK translates `tags=` into an `any` group. The server rejects
flat `tags` and
`excludeTags` fields. Clients should recheck updated entries because tag
changes are delivered even when an entry leaves the matching set.
