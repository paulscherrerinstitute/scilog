<div id="use-the-rest-api-to-communicate-with-scilog"></div>

# Find a logbook with the REST API

Use the [local API explorer](http://localhost:3000/api/v1/explorer) to look up **Beamline alignment** from the [Docker Compose setup](../administration/docker-compose.md). This example reads data without creating an entry.

## Sign in

In the explorer, open `POST /users/login` and select **Try it out**. Replace the example values with the local admin email and password from `api/functionalAccounts.json`, then select **Execute**.

```json
{
  "principal": "your-email@example.org",
  "password": "your-local-password"
}
```

Copy the `token` value from the response. Select **Authorize** and enter the token in the JWT field without the `Bearer` prefix. Confirm with **Authorize** and close the dialog.

## Find the logbook ID

Open `GET /logbooks` and select **Try it out**. Paste this JSON into the `filter` field and select **Execute**.

```json
{
  "where": {
    "name": "Beamline alignment",
    "deleted": {"neq": true}
  },
  "fields": {"id": true, "name": true, "ownerGroup": true}
}
```

Expect HTTP 200 and an array of matching logbooks. An empty array means no visible active logbook matches the name. If several match, check the owner group before choosing an ID.

To retrieve entries from that logbook, use its `id` as the `parentId` in the `where` filter for `GET /paragraphs`.

## Check the editing deadline

Read the paragraph’s `expiresAt` field before editing it. The API sets this deadline to three days after creation by default. A `PATCH` can change `updatedAt` but cannot extend `expiresAt`.

After the deadline, a content change via `PATCH /paragraphs/{id}` returns HTTP 403. Record the [correction as a comment or follow-up](../user-guide/logbook.md#when-does-editing-expire) on the original observation.

## Restore a deleted entry

For a deleted, versioned paragraph, an authorized operator can call `PATCH /paragraphs/{id}/restore` with the original paragraph ID. SciLog moves the entry from its parent’s history back to the original logbook. After HTTP 204, verify that the entry appears there. This operation does not undo edits.
