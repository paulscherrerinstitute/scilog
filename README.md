# <img src="https://paulscherrerinstitute.github.io/scilog/assets/scilog-mark.svg" width="36" height="36" alt="" align="absbottom"> SciLog

**A real-time electronic logbook for scientific experiments.** Your team writes observations and your instruments post measurements to the same searchable timeline.

[![Latest release](https://img.shields.io/github/v/release/paulscherrerinstitute/scilog)](https://github.com/paulscherrerinstitute/scilog/releases/latest)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/paulscherrerinstitute/scilog/badge)](https://scorecard.dev/viewer/?uri=github.com/paulscherrerinstitute/scilog)

[Try locally](https://paulscherrerinstitute.github.io/scilog/administration/docker-compose/) · [Python example](https://paulscherrerinstitute.github.io/scilog/integrations/python-sdk/) · [Documentation](https://paulscherrerinstitute.github.io/scilog/) · [Contribute](#development) · [Cite SciLog](#citation)

[![Beamline alignment on desktop and phone, with shift notes and detector scans at 295 K and 100 K](./.github/assets/scilog-dashboard.png)](./.github/assets/scilog-dashboard.png)

## From one shift to the next

- **Capture a run.** Send plots and measurements from an acquisition script. Add notes and tasks or [post a photo from your phone](https://paulscherrerinstitute.github.io/scilog/user-guide/smartphone-usage/).
- **Compare results.** Arrange scans and notes side by side. Everyone with access sees updates as they arrive.
- **Find earlier work.** Group related logbooks in a hierarchy or [combine logbooks](https://paulscherrerinstitute.github.io/scilog/user-guide/logbook/#combine-logbooks) to see entries tagged `alignment` across experiments.
- **Share the record.** Set permissions per entry, review edits and [export a report or an ELN archive](https://paulscherrerinstitute.github.io/scilog/user-guide/logbook/#export-a-logbook).

## Try SciLog

Already have access? [Record your first observation](https://paulscherrerinstitute.github.io/scilog/user-guide/) in your team's logbook.

To try the beamline example with sample data on an isolated development machine, follow these guides in order.

1. [Run SciLog with Docker Compose](https://paulscherrerinstitute.github.io/scilog/administration/docker-compose/) and create a **Beamline alignment** logbook.
2. [Post scan 42 from Python](https://paulscherrerinstitute.github.io/scilog/integrations/python-sdk/) and watch the entry appear with the `alignment` tag.
3. [Find the logbook with the REST API](https://paulscherrerinstitute.github.io/scilog/integrations/rest-api/) and look up its ID.

For team deployments, see the [administration guide](https://paulscherrerinstitute.github.io/scilog/administration/). For help, contact [scilog-help@lists.psi.ch](mailto:scilog-help@lists.psi.ch).

## Development

Start with the [contributing guide](./.github/CONTRIBUTING.md).

| Component | Implementation | Tests |
| --- | --- | --- |
| [Web app](./web/README.md) | Angular, TypeScript, Angular Material, Dockview, CKEditor 5 | Vitest, Playwright |
| [REST API](./api/README.md) | Node.js, LoopBack 4, MongoDB change streams, WebSockets | Mocha |
| [Python SDK](./sdk/python/README.md) | Python client for the core REST endpoints | pytest |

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

SciLog was developed at the Paul Scherrer Institut (PSI). If you use SciLog in your research, please cite the [ICALEPCS 2023 paper on SciLog](https://doi.org/10.18429/JACoW-ICALEPCS2023-THPDP073).

## License

Copyright (C) 2023 Paul Scherrer Institute and SciLog contributors.

The web application and REST API are licensed under the [GNU GPL v3.0 or later](./LICENSE). The Python SDK uses the permissive [BSD 3-Clause License](./sdk/python/LICENSE) so teams can integrate it into instrument scripts and acquisition pipelines with their own licensing requirements.

<details>
<summary>Third-party licenses</summary>

The web application uses CKEditor 5 (GPL-2.0-or-later). The API uses `ro-crate` and `ro-crate-html` (GPL-3.0-or-later). To inspect production dependencies and their licenses, run `npx license-checker --production` in `web/` or `api/`.

</details>
