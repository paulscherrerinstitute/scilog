---
render_macros: true
---

<div id="step-by-step-manual-to-set-up-scilog-without-containers"></div>

# Run without containers

Use this setup to run both development servers on one machine. For an automatic database setup, use [Docker Compose](docker-compose.md).

<div id="set-up-the-backend"></div><div id="prerequisites"></div><div id="get-code"></div>

## Before you begin

- Start with a fresh checkout of the [SciLog repository](https://github.com/paulscherrerinstitute/scilog). Start each terminal in the repository root.
- Install Node.js with npm. The API supports Node.js {{ api.engines.node | replace(" || ", " or ") }}. To match the version tested in CI, use the Node.js release pinned in `api/Dockerfile`.
- Have `mongosh` and a running MongoDB replica set available. The commands below assume a writable member on `127.0.0.1:27017` and an empty `scilog` database. Use an isolated test database.
- For PDF exports, install Chromium and set `CHROME_BIN` to its executable path in the API terminal.

<div id="mongo"></div><div id="add-mongo-indices"></div>

## Prepare the database

Create the sample locations, including `test`, then create the indexes.

```sh
mongosh mongodb://127.0.0.1:27017/scilog --file api/init/seed.js
mongosh mongodb://127.0.0.1:27017/scilog
```

In the MongoDB shell, run the `db.Basesnippet.createIndex` commands from `api/createIndexCommands.txt`, then exit the shell.

<div id="set-up-configuration"></div><div id="backend"></div><div id="frontend"></div>

## Configuration

Review the [configuration files and environment variables](index.md#configuration-reference) before starting the services.

<div id="api-server"></div><div id="start-backend"></div>

## Start the API

The API defaults to the local `scilog` database. If you have an existing `api/datasource.json`, check its settings first. The Compose example uses the container hostname `mongo`.

```sh
cd api
cp -i functionalAccounts.example.json functionalAccounts.json
npm ci
export BASE_PATH=/api/v1
export SESSION_SECRET="$(node -p "require('node:crypto').randomBytes(32).toString('hex')")"
export JWT_SECRET="$(node -p "require('node:crypto').randomBytes(32).toString('hex')")"
npm run build
npm run migrate
npm run dev
```

For subsequent upgrades, follow [Run database migrations](migrations.md) to preview and apply changes with writers stopped.

The generated values last for this shell session. Leave the API running and check that the [API explorer](http://localhost:3000/api/v1/explorer) opens.

<div id="start-frontend"></div>

## Start the web app

In a second terminal, put the configuration directly in the directory served by Angular.

```sh
cd web
cp -i config.example.json src/assets/config.json
npm ci
npm start
```

Once the build finishes, [create a test logbook](docker-compose.md#create-a-test-logbook) and [verify live updates](index.md#check-a-running-instance). Stop each development server with Ctrl+C.
