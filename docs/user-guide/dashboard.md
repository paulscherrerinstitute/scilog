<div id="dashboard"></div>

# Find or create a logbook

<div id="searching"></div><div id="view-details"></div>

Search the logbook overview for part of a title or description. If several logbooks have similar names, check the owner group before opening one.

![Logbook overview](img/dashboard.png)

If you can’t find the logbook, clear the search and [check your access](sharing.md) before creating another one.

<div id="adding-a-logbook"></div>

## Create a logbook

1. Select **Add logbook → New logbook**.
2. Enter a title, such as `Sample preparation`, and choose a location from the list.
3. Choose a group you belong to as the owner group. Add any other groups that need [read access](sharing.md).
4. Confirm the form, then open the new logbook to [add an entry](index.md#add-a-note).

If there are no locations to choose from, ask your SciLog administrator to set one up.

## Importing from an ELN archive

You can import a SciLog `.eln` file or an openBIS `.zip` export up to 100 MB. Each import creates a new logbook.

1. Select **Add logbook → Import from ELN**.
2. Drop the archive into the dialog or browse for it.
3. Choose the destination location and select **Import**.

SciLog opens the new logbook when the import finishes. Where available, tags show the original author and creation date in UTC. The date tag omits the time of day.

If an import fails, check the overview for a partially imported logbook before trying again. See [ELN import details](../integrations/eln-conventions.md#importing) for validation and recovery limits.
