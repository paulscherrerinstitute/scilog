---
title: SciLog documentation
hide:
  - toc
  - navigation
---

<div id="scilog-electronic-logbook-overview"></div><div id="why-scilog"></div>

<div class="sl-hero" markdown="1">

# SciLog

The modern electronic logbook for science. Capture the story behind your data.

[Get started →](Users/index.md) [Inside a logbook](#inside-a-logbook)

<canvas aria-hidden="true"></canvas>
<div><button type="button" aria-label="Pause animation" hidden></button></div>

</div>

<div id="structure-of-documentation"></div>

<div class="sl-guides" markdown="1">

- **[User guide](Users/index.md)**

    Record observations, track tasks and share your work.

    [Logbooks](Users/Dashboard.md) · [Search](Users/Logbook.md#find-an-entry) · [Sharing](Users/Sharing.md)

- **[Integrations](Ingestor/index.md)**

    Post a measurement from a script or query a logbook by ID.

    [Python SDK](Ingestor/PythonSDK.md) · [REST API](Ingestor/RestAPI.md) · [ELN format](Ingestor/eln-conventions.md)

- **[Administration](Operator/index.md)**

    Try SciLog locally or deploy it for your team.

    [Docker Compose](Operator/Step_by_Step_Setup_Docker.md) · [Kubernetes](Operator/Step_by_Step_Setup_Kubernetes.md)

</div>

<div id="important-concepts"></div>

<div class="sl-inside" markdown="1">

## Inside a logbook

![SciLog workspace with a task list and a timeline of entries](Users/img/logbook.png)

Your data shows a sudden change in temperature. Your logbook explains that you moved the sensor and repeated the measurement. That context helps others reproduce your experiment and reuse the data, a goal of the [FAIR principles](https://www.go-fair.org/fair-principles/).

Each **logbook** belongs to a location, such as a lab or a shared instrument. You can create a logbook or open one your team already uses.

Each **entry** records who wrote it and when. Use tags to find related observations or [combine several logbooks](Users/Logbook.md#combine-logbooks) in one view.

<div id="talks-and-posters"></div>

[Export a logbook](Users/Logbook.md#export-a-logbook) · [SciLog at NOBUGS 2022 (PDF)](assets/scilog_poster.pdf)

</div>

## Licensing

SciLog is open-source software. The web app and REST API use the [GNU GPL v3.0 or later](https://github.com/paulscherrerinstitute/scilog/blob/main/LICENSE). The Python SDK uses the [BSD 3-Clause License](https://github.com/paulscherrerinstitute/scilog/blob/main/sdk/python/LICENSE).
