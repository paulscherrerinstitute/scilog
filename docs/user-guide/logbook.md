<div id="adding-displaying-and-searching-content"></div>

# Work with entries

<div id="display-view-options"></div>

## Arrange your workspace

On a phone, [switch panels from the menu](smartphone-usage.md#switching-sections).

Select **Tasks** in the sidebar to show or hide the task list, or use **Collapse Tasks** in its header. Your personal view remembers this choice. To put recent entries first, open **Widget preferences** on the logbook panel.

See [Tasks](tasks.md) to organize work into sections, add subtasks and set due dates.

![Sidebar controls for widgets and tasks](img/logbook-enhanced.png)

- To keep an entry visible for reference, open its **…** menu and select **Name on the dashboard**. Then choose **Add widget → Single entry** and select that name.
- Each logbook has one task list. **Add widget → Tasks** is available only if the list is missing.
- Hover over a panel title and drag the six-dot handle onto another title for tabs or to an edge for a split view. Drag a divider to resize. The layout saves automatically.
- Send any drafts before closing a panel with **×**. Closing it leaves saved entries and tasks intact.

!!! tip "Send from the keyboard"
    Press **Ctrl+Enter** (**Cmd+Enter** on a Mac) to send an entry. Select **Keyboard shortcuts** in the top toolbar for more shortcuts.

![Keyboard shortcuts for the dashboard](img/help-enhanced.png)

<div id="adding-and-editing-entries"></div>

## Edit or comment

<div id="multi-user-behaviour"></div>

While you [work together](index.md#work-together), add a comment to explain a colleague’s observation without changing their words.

Point at the entry and choose **Edit** to correct the original text, **Add comment** or **Reply** at its top right. Its **…** menu holds **Delete** to remove the entry and the other actions. On a touch screen, or in a narrow widget, every action is in the **…** menu.

## When does editing expire?

The editing period gives you time to fix typos and fill in details while the experiment is fresh. You or a colleague may later rely on that observation to decide what to measure next. Recording corrections separately after the deadline preserves the original observation and helps readers understand the decisions based on it.

!!! note "Editing closes three days after posting by default"
    Each entry has its own deadline. If you post on Monday and edit on Wednesday, the deadline is still Thursday.

After the deadline, the entry stays in the logbook. You can still read, search and export it. The web app disables **Edit** and **Delete** in the entry’s **…** menu.

![Entry menu with Edit and Delete disabled after the editing period](img/edit-popup.png)

If you have write access, choose **Add comment** on the original entry or post a follow-up. For example, “Correction to scan 42 — the sample temperature was 110 K. The original entry listed 100 K.”

If **Edit** is unavailable before the deadline, check whether someone else is editing the entry and whether you have [permission to edit](sharing.md).

## History and recovery

By default, SciLog keeps the previous version when you edit an entry. If you delete one by mistake, ask your SciLog administrator about [recovery](../integrations/rest-api.md#restore-a-deleted-entry). Include the logbook, author and approximate time. Entries deleted with versioning disabled cannot be restored through SciLog.

<div id="searching-contents"></div>

## Find an entry

Select **Search this logbook**, type a query and press **Enter**. To find a logbook by name, use the [logbook overview](dashboard.md) instead.

| To find | Search for |
| --- | --- |
| Text mentioning a detector | `detector` |
| Entries tagged alignment | `#alignment` |
| Detector notes tagged alignment | `detector #alignment` |
| Detector notes without the test tag | `detector -#test` |

![Searching for entries tagged alignment](img/search-enhanced.png)

To show only the entries with a tag, select that tag on an entry. Each further tag narrows the list. An entry is shown with its comments, whatever their tags. These tags are not saved: they narrow what the widget shows under **Widget preferences**, and entry numbers are hidden while they apply. Remove a tag above the entries, or select **Clear**, to return to the widget's entries. Tags on comments still open the search.

When writing an entry, enter tags without the `#`. Press **Enter**, type a space or use a comma to finish each tag. Selected tags can carry over to the next entry. Remove any that no longer apply, or use the button beside the tag field to reuse the last entry’s tags.

<div id="defining-virtual-logbooks-inject-data"></div>

## Combine logbooks

A *virtual logbook* combines entries from several logbooks in one timeline. For example, to follow alignment work across experiments, open **Widget preferences** on the logbook panel.

![Widget preferences on the logbook panel](img/full-logbook-view-enhanced.png)

Under **Entries shown**, select the additional logbooks. Tag filters apply to all selected logbooks, including the primary one. Choose a match mode and press **Enter** after each tag.

![Selecting additional logbooks and filtering by tag](img/virtual-logbook-enhanced.png)

- **Any of** matches at least one selected tag.
- **All of** requires every selected tag.
- **Exactly one of** requires exactly one of up to five selected tags. Other tags are allowed.
- **None of** hides entries with any selected tag.

Choose **Add condition** to narrow the results. For example, combine **Any of** `alignment` and `calibration` with **None of** `test` to hide test entries. Entries must satisfy every nonempty condition. Select **Save** to apply the filters.

Check the destination logbook before posting. New entries go to that logbook alone.

!!! warning "Changes affect the original entry"
    Editing or deleting an entry in a virtual logbook changes it in the source logbook too. To hide a logbook’s entries, remove the logbook from the view instead.

<div id="exporting-a-logbook"></div>

## Export a logbook

Open **Export** and choose the format based on what you want to include.

- **Export to PDF** uses the logbooks and tag filters in **Widget preferences**. To print an alignment report across experiments, select the relevant logbooks and include only the `alignment` tag.
- **Export to ELN** creates an archive of the destination logbook that you can [import into SciLog](dashboard.md#importing-from-an-eln-archive). Additional logbooks and tag filters have no effect on the archive.

Import creates a new logbook. Check [what the archive preserves](../integrations/eln-conventions.md#importing) before moving data.
