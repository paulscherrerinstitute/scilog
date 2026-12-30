<div id="set-up-scilog-with-docker-compose"></div>

# Run locally with Docker Compose

Use this setup to try SciLog or test an integration.

!!! warning "Local evaluation only"
    This setup publishes development servers on ports 3000 and 4200 with example credentials. Use an isolated development machine and sample data.

## Start the services

Install Git and Docker with a Compose plugin that supports `include`. Make sure both ports are free. From a fresh checkout, copy the example configuration files before starting the containers.

```sh
git clone https://github.com/paulscherrerinstitute/scilog.git
cd scilog
cp api/datasource.example.json api/datasource.json
cp api/functionalAccounts.example.json api/functionalAccounts.json
cp web/config.example.json web/config.json
docker compose up --build -d
docker compose ps -a
```

The first build can take several minutes. Expect `mongo`, `api-development` and `web-development` to keep running. The `mongo-seed` container creates the sample locations. Then `api-migrate` applies pending migrations. Both jobs must exit with code 0 before the API starts.

For an existing stack, see [Run database migrations with Docker Compose](migrations.md#run-with-docker-compose).

Open the [API readiness check](http://localhost:3000/api/v1/health). Wait until the response shows `"status": "pass"`. If startup fails, inspect `docker compose logs mongo mongo-seed api-migrate api-development web-development`.

## Create a test logbook

1. Open [SciLog](http://localhost:4200) and choose the functional or admin account sign-in option.
2. Use the admin email and password from `api/functionalAccounts.json`. The example Keycloak provider is unconfigured.
3. Choose **Add logbook → New logbook**. Enter **Beamline alignment** as the title, select **test** as the location and enter **admin** as the owner group.
4. Confirm, open the logbook and send a test entry. Refresh the page to check that the entry was saved.

Reuse this logbook for the [integration examples](../integrations/index.md). They expect exactly one active logbook with this title.

## Stop and restart

Run `docker compose down` from the repository root. The MongoDB volume retains your logbooks. Run `docker compose up -d` to start again.
