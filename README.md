# <img src="./.github/assets/scilog-mark.svg" width="40" height="40" alt="" align="absmiddle"> SciLog

[![Latest release](https://img.shields.io/github/v/release/paulscherrerinstitute/scilog)](https://github.com/paulscherrerinstitute/scilog/releases/latest)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/paulscherrerinstitute/scilog/badge)](https://scorecard.dev/viewer/?uri=github.com/paulscherrerinstitute/scilog)

**SciLog is a collaborative, real-time electronic logbook for scientific experiments.** Scientists and instruments write to the same searchable timeline, keeping measurements, observations and the decisions behind them together.

Developed at the Paul Scherrer Institut (PSI) and used in production during beamtime.

[Quick start](#getting-started) · [Python example](#post-a-measurement-from-python) · [Documentation](https://paulscherrerinstitute.github.io/scilog/) · [Technology stack](#technology-stack) · [Publication](#citation)

[![SciLog dashboard with a task list, shift notes and detector scans at 295 K and 100 K](./.github/assets/scilog-dashboard.png)](./.github/assets/scilog-dashboard.png)

*In this sample experiment, the peak shifted by 0.18 mm after cooling. The handover note asks the next shift to repeat scan 42 before moving the detector.*

## Why SciLog?

A dataset can show that a peak moved. To understand why, you also need to know what changed in the setup, what the team observed and why they repeated a measurement.

Recording those details alongside the results helps others reproduce the experiment. Searchable metadata and API access support FAIR data practices by making records easier to find and reuse.

## Key features

- **Arrange your dashboard.** Drag views side by side to compare scans, group them into tabs or collapse the task list to make room for a plot.
- **Connect your instruments.** Post measurements, plots and files from acquisition scripts using the [Python SDK](./sdk/python/) or the REST API.
- **Work together in real time.** Share formatted notes, images and tasks from a desktop, tablet or phone.
- **Organize and search across experiments.** Group related logbooks in a hierarchy or filter entries by tag, author, time or metadata. A virtual logbook can collect all entries tagged `alignment` across a beamline's experiments.
- **Manage access and history.** Set permissions per entry, review edits and restore deleted entries.
- **Integrate with your facility.** Connect institutional authentication and create logbooks from proposals, as PSI does with DUO.

## Getting started

For a local trial, install Git and Docker with the Compose plugin. The [development setup](./compose.yaml) starts the web app, REST API and a seeded MongoDB database.

```sh
git clone https://github.com/paulscherrerinstitute/scilog.git
cd scilog
cp api/datasource.example.json api/datasource.json
cp api/functionalAccounts.example.json api/functionalAccounts.json
cp web/config.example.json web/config.json
docker compose up -d
```

1. Open [SciLog](http://localhost:4200) once the services have started.
2. Select **Use a functional or admin account** and sign in with the admin email and password from `api/functionalAccounts.json`.
3. Choose **Add logbook → New logbook**. Enter `Beamline alignment` as the title, select `test` for the location and enter `admin` as the owner group.
4. Select **Create logbook**, open the new logbook and add a note about the detector position.

Explore the [local REST API](http://localhost:3000/api/v1/explorer) or continue with Python below. When you're finished, run `docker compose down` from the repository root.

## Post a measurement from Python

With the local services running, install the SDK from the repository root in a Python 3.11+ virtual environment.

```sh
python -m pip install ./sdk/python
```

Enter the same local admin email and password when prompted. The example expects exactly one active logbook named **Beamline alignment**.

```python
from scilog import SciLog

log = SciLog(
    "http://localhost:3000/api/v1",
    options={"username": input("SciLog email: "), "auto_save_token": False},
)
(book,) = log.get_logbooks(name="Beamline alignment", deleted={"neq": True})
log.select_logbook(book)
log.new("Scan 42 complete at 100 K. Peak position: 0.18 mm.").send()
```

The entry appears in the open logbook. See the [SDK examples](./sdk/python/README.md) for uploading plots and querying entries.

## Technology stack

| Component | Technologies |
| --- | --- |
| Web application | Angular with zoneless change detection, TypeScript, Angular Material |
| Dashboard and editor | Dockview for resizable panels and tabs, CKEditor 5 for rich text |
| Backend | Node.js, TypeScript, LoopBack 4 |
| Storage and live updates | MongoDB, change streams, WebSockets |
| Instrument integration | REST API, OpenAPI, Python SDK |
| Testing | Vitest (web), Mocha (API), pytest (Python SDK), Playwright (browser) |
| Deployment | Docker Compose, [PSI's Kubernetes deployment configuration](https://github.com/paulscherrerinstitute/scilog-ci) |
| Continuous integration | GitHub Actions |

## Documentation and support

| I want to… | Start here |
| --- | --- |
| Record and share an experiment | [User guide](./docs/Users/index.md) |
| Connect an instrument or pipeline | [Python SDK](./sdk/python/README.md) · [Local API explorer](http://localhost:3000/api/v1/explorer) |
| Deploy SciLog at a facility | [Operator guide](./docs/Operator/index.md) |

For help, contact [scilog-help@lists.psi.ch](mailto:scilog-help@lists.psi.ch).

## Development

See the [contributing guide](./.github/CONTRIBUTING.md) and the component READMEs for the [Angular web app](./web/README.md), [LoopBack 4 API](./api/README.md) and [Python SDK](./sdk/python/README.md).

<details>
<summary>Build the documentation locally</summary>

From the repository root, use Python 3.12 or newer to preview the [documentation](./docs/) with [Zensical](https://zensical.org/).

```sh
python3 -m venv .venv-docs
. .venv-docs/bin/activate
python -m pip install -r docs/requirements.txt
zensical serve
```

Run `zensical build --strict` to validate and build the site in `site/`. Navigation and rendering settings live in [zensical.toml](./zensical.toml).

</details>

## Citation

If you use SciLog in your research, please cite the [ICALEPCS 2023 paper on SciLog](https://doi.org/10.18429/JACoW-ICALEPCS2023-THPDP073).

## License

Copyright (C) 2023 Paul Scherrer Institute and SciLog contributors.

The web application and REST API are licensed under the [GNU GPL v3.0 or later](./LICENSE). The Python SDK uses the permissive [BSD 3-Clause License](./sdk/python/LICENSE) so teams can integrate it into instrument scripts and acquisition pipelines with their own licensing requirements.

<details>
<summary>Third-party licenses</summary>

The web application uses CKEditor 5 (GPL-2.0-or-later). The API uses `ro-crate` and `ro-crate-html` (GPL-3.0-or-later). To inspect production dependencies and their licenses, run `npx license-checker --production` in `web/` or `api/`.

</details>
