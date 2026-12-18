# Adding, Displaying and Searching Content

## Display View Options
On desktop, the logbook opens alongside the task list. Select **Tasks** in the left sidebar to hide the list or show it again. You can also select **Collapse Tasks** in the panel header. The task list stays in the sidebar and your personal view remembers whether it is open.

See [Tasks](Tasks.md) to organize work into sections, add subtasks and set due dates.

![Logbook with Tasks open](img/logbook-enhanced.png)

Select **Add widget** in the sidebar and choose a widget type. For **Single entry**, choose a named entry and confirm. Each logbook has one task list, so **Tasks** is available here only if the widget is missing.

To remove a widget from the main area, select **×** in its header and confirm. Saved entries and tasks stay in the logbook. Send any drafts in that widget first.

Hover briefly over a widget title to reveal its six-dot handle. Drag the handle onto another title to group the widgets into tabs. Drag the dots to the edge of a panel to split the space. Drag a divider to resize panels. Your layout saves automatically.

Via the configuration dialog of the logbook (top right corner) you can also configure whether you want to see the logbook entries in normal or reverse chronological order and whether timestamps should be shown.

## Adding and editing entries

You add entries via the WYSIWYG editor at the bottom of the logbook widget. This includes options for adding tables, images and more.
![Editing contents](img/edit.png)

You can also add tags to each new entry in the tag line below the edit window. Please separate the individual tags by a space character (also needed for the first tag). The selected tags will automatically apply to all future entries, until you decide to delete them again.

An entry is added to the logbook by either clicking the send icon (triangle) in the bottom-right corner or by pressing Ctrl+Enter (Cmd+Enter on a Mac). After saving the entry in this way, it appears in the upper logbook view.

With the *three-dot* menu on the right of entries you can decide to edit, comment on, or delete existing entries.
![Editing existing contents](img/edit-popup.png)

Please note that editing entries will be permitted only for a certain predefined time, the default being 3 days. After that time the entries can no longer be modified. In the screenshot above, this period has passed, so the edit functionality is greyed out.

Descriptions of the keyboard shortcuts are available via the help icon at the top right:
![Keyboard Shortcut Help](img/help-enhanced.png)


## Exporting a logbook

Use the **Export** button in the logbook's toolbar to open the export dialog:

- **Export to PDF** downloads a printable snapshot of the logbook contents.
- **Export to ELN** downloads the logbook as an `.eln` archive (a zipped RO-Crate following the [ELN file format](https://github.com/TheELNConsortium/TheELNFileFormat)). Such an archive can later be re-imported into SciLog — see [Importing from an `.eln` archive](Dashboard.md#importing-from-an-eln-archive) — which is useful for backup or for moving content between SciLog instances.

For the details of the ELN format SciLog produces, see [ELN Conventions](../Ingestor/eln-conventions.md).


## Multi-user Behaviour

It may well be that several people make entries to the same logbook at the same time. The view is always kept up-to-date automatically with entries from all participants.

## Searching contents
Use the text entry field at the top center to start a search. The search syntax is explained via examples. The search results are displayed within the search popup dialog ![search popup widget](img/search-enhanced.png).

The search happens only within the current logbook. With the *:global* flag, the search is extended to all logbooks for which one has read access.

## Defining Virtual Logbooks (inject data)
Open **Widget preferences → Entries shown** to include entries from additional logbooks.
Tag filters apply to the primary logbook and all additional logbooks.

Choose a match mode and enter tags. Press Enter after each tag.

- **Any of** matches at least one selected tag.
- **All of** requires every selected tag.
- **Exactly one of** lets you select up to five tags per condition. An entry must have exactly one of them. Other, unselected tags are allowed.
- **None of** hides entries with any selected tag.

Use **Add condition** to narrow the results. Entries must satisfy every condition.
For example, choose **Exactly one of** `motor` and `detector`, then **None of** `test`
to hide test entries and entries with both device tags. Empty conditions have no effect.
Choose **Save** to apply the conditions.

![definition of virtual logbooks](img/virtual-logbook-enhanced.png)

Please note that any change you apply to these injected snippets is also made in the original logbook from which the snippets were added. The reason for this behaviour is that no copies of the snippet data are produced; the original snippet instances are simply made visible (and editable) in your current logbook.

