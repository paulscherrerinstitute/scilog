# Run database migrations

If SciLog stops with `Automatic migration blocked by breaking changes`, review the pending steps and run the migration command once for the database. Use the **new release** of the API and the same MongoDB configuration as the deployment.

In the default `auto` mode, SciLog initializes an empty database on first startup. Without migration history, every step counts as pending.

Before applying any steps, SciLog checks whether pending breaking migrations would change existing data. If a step confirms that nothing needs to change, SciLog records it as completed with zero modified records and continues. A breaking step that affects data or was interrupted requires an explicit upgrade.

## Run from a source checkout

From the repository root, verify that `api/datasource.json` points to the intended database. Without that file the API defaults to the local `scilog` database on port 27017. Install the dependencies and build the new release before previewing its migrations.

```sh
cd api
npm ci
npm run build
npm run migrate -- --dry-run
```

The preview lists pending steps in order. It marks breaking steps with `[BREAKING]`. The marker describes the migration itself. The preview reads history only, so it cannot tell you whether that migration would affect your data.

Stop the API and other database writers, then take a backup. From the same `api/` directory, run the upgrade and check for remaining steps.

```sh
npm run migrate
npm run migrate -- --dry-run
```

Wait for both commands to exit successfully. The second preview should list no pending steps. Restart the API and [check readiness](index.md#check-a-running-instance).

The explicit command runs independently of `MIGRATION_MODE`. It applies all pending steps, including breaking ones. Each run also updates functional account permissions and database indexes, even when no numbered steps remain.

### Changing functional account permissions

The migration command reads functional accounts from MongoDB. The API applies changes from `functionalAccounts.json` when it starts. For a new account, startup also grants access to existing entries. For an existing account with a changed group or location, let the API load the new configuration first. Then pause writers and run `npm run migrate` again to grant access to existing entries. This adds permissions and does not revoke earlier grants.

## Run with Docker Compose

The [local Compose setup](docker-compose.md) runs a migration service before starting the API in `manual` mode. For an existing development stack, stop the API and any other writers, back up MongoDB and leave MongoDB running. From the repository root, use the new release to preview and apply the upgrade.

```sh
docker compose stop api-development
docker compose build api-migrate
docker compose run --rm --no-deps api-migrate npm run migrate -- --dry-run
```

After reviewing the preview, run the normal startup sequence. Check that the migration service exits with code 0.

```sh
docker compose up --build -d
docker compose ps -a
docker compose logs api-migrate
```

## Run on Kubernetes

For a [multi-replica deployment](kubernetes.md), set `MIGRATION_MODE=manual` on the API pods. Run one Kubernetes Job with the new API image and the same database configuration and secrets as the API. Use `npm run migrate -- --dry-run` to preview the changes. Pause writers and back up the database before running the Job with `npm run migrate`. Wait for success before rolling out the new pods. The migration lock prevents competing migration runners but does not stop application writes.

## Choose a startup mode

| `MIGRATION_MODE` | Startup behaviour |
| --- | --- |
| `auto` (default) | Apply compatible steps. If a breaking step needs an explicit upgrade, stop before applying the batch. |
| `all` | Apply all pending steps, including breaking changes. Use only with a backup and a single writer. |
| `manual` | Check migration history and require a successful migration run before serving requests. |
| `skip` | Bypass checks and migrations. Reserve for isolated tests or controlled recovery. |

## Recover from a failed upgrade

- **Failed step.** Inspect the error, fix the underlying problem and repeat `npm run migrate`. Earlier writes remain. The runner skips completed steps and retries the incomplete one.
- **Migration lock held.** Check for an active migration process or Job. If it stopped unexpectedly, confirm the owner has terminated before removing the matching `MigrationLock` record using both its `_id` and observed `owner`. Then rerun the upgrade.
- **Application rollback.** An older release with compatibility checks can start against newer data only when the run succeeded and every newer step is explicitly non-breaking. Otherwise use a compatible release or restore a matching backup.

!!! warning "Rebuilding deletes data"
    `npm run migrate -- --rebuild` drops and recreates the schema and clears migration history. Never use it to retry a failed upgrade.
