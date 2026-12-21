<div id="ingesting-data-into-scilog-programmatically"></div>

# Integrations

Use the [local Docker Compose setup](../administration/docker-compose.md) to try these examples with the **Beamline alignment** test logbook. Leave the services running while you work through the examples.

- [Post a measurement from Python](python-sdk.md) to record a scan and attach a plot.
- [Find a logbook with the REST API](rest-api.md) to get its ID from another application.
- See [ELN conventions](eln-conventions.md) for how SciLog packages a logbook and its attachments for transfer.

## How entries relate to logbooks

!!! note "A logbook timeline is a filtered view"
    SciLog selects entries from a shared MongoDB collection. The same filter controls which entries appear in the timeline and its PDF export. You can combine entries from several logbooks without moving or copying them.

For example, an experiment team can follow its full timeline while a beamline scientist uses a [virtual logbook](../user-guide/logbook.md#combine-logbooks) to compare entries tagged `alignment` across several experiments and [export just those entries to PDF](../user-guide/logbook.md#export-a-logbook).

SciLog stores logbooks and entries as separate records called *snippets* in the `Basesnippet` collection. A logbook record holds its name, location and permissions. A single-logbook timeline matches `parentId` against [one logbook ID](rest-api.md#find-the-logbook-id). The alignment view matches several IDs and adds a tag filter.

```mermaid
flowchart TD
    L[Location] -->|location| B[Logbook]
    B -->|parentId| P[Paragraph]
    B -->|parentId| T[Task]
    P -->|parentId| C[Comment]
    P -->|attachments| F[Images and files]
```

Read each link from parent to child. A top-level paragraph’s `parentId` points to its logbook. A comment’s `parentId` points to the paragraph it discusses. Logbooks can also form a hierarchy through `parentId`.

Snippets record authors and timestamps, including `createdBy`, `createdAt` and `updatedAt`. Access control lists such as `readACL` and `updateACL` govern individual actions. `calculatedACLs` describes permissions for the current user.

For older *elog* migrations, the [import scripts are archived in v4.0.2](https://github.com/paulscherrerinstitute/scilog/tree/v4.0.2/importTools).
