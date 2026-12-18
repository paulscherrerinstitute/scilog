# Tasks

Each logbook has a shared task list. Select **Tasks** in the sidebar to open it. On a phone, tap **Menu** and then **Tasks**.

## Add a task

Select **Add task** in the toolbar, type a title and press **Enter** to save. The field stays open so you can add the next task. To edit a saved task, double-click its title or choose **Edit task** from its three-dot menu.

To add notes, press **Shift+Enter** after the title. For a bullet list, start each new line with a hyphen or asterisk followed by a space. Use a subtask instead if you want to check off a step separately.

## Organize work into sections and subtasks

1. Select **Add section** at the bottom of the list. Name the section `Preparation` and press **Enter**.
2. Select **Add task** inside **Preparation** and create `Align detector`.
3. Open the three-dot menu beside **Align detector** and choose **Add subtask**. Add `Check vacuum` and `Collect dark frames`.
4. Use the same menu on **Collect dark frames** to add another level of steps.

Use the arrow beside a section or task to collapse or expand it. The count beside a parent shows how many of its direct subtasks are complete. In this example, **Check vacuum** is complete, so **Align detector** shows **1/2**.

![Preparation and Measurements sections with nested detector tasks and a bulleted scan description](img/tasks.png)

## Set a due date, tag and section while typing

With the **Preparation** section in place, select **Add task** in the toolbar and type the following line.

```text
Check optics tomorrow at 14:00 @beamline /Preparation
```

SciLog previews the due date, tag and destination below the text. The saved title is **Check optics**. If a suggestion is highlighted, **Enter** accepts it. Press **Enter** again to save.

![Quick entry showing the Preparation section, a due time of 14:00 and the beamline tag](img/task-entry.png)

- Use English date phrases such as `tomorrow at 14:00` or `in 2 hours`.
- Use `@tag` for a label and `/section` for an existing section. Quote names with spaces, as in `/"Sample preparation"`.
- Check the preview before saving. Select **×** beside a detected value to keep those words in the title. Measurements such as `Set pressure at 5 bar` and `Take 10 s exposure` stay in the text.

## Find and move tasks

Select **Display** to group, sort or filter tasks. For example, filter by **Today** and the **beamline** label to see beamline tasks due today. Select **Reset all** to clear the display settings. The eye button in the toolbar shows or hides completed tasks separately.

If you save a task that falls outside the current filter, select **Show task** in the notice to open it.

To reorder tasks, set **Group by** to **Sections** and **Sort by** to **Manual**. Drag a task by its handle to move it with its subtasks. You can also focus the handle with **Tab** and use these shortcuts.

| Shortcut | Action |
| --- | --- |
| **Alt+Up** or **Alt+Down** | Move the task among its siblings |
| **Alt+Right** | Make the task a subtask of the preceding task |
| **Alt+Left** | Move the task out one level |

## Complete, reopen or delete tasks

Choose **Task details** from a task’s three-dot menu to work on its subtasks together.

![Task details for Align detector with one completed and one open subtask](img/task-details.png)

- Check a task to complete it. If it has unfinished subtasks, SciLog asks you to confirm before completing them all.
- Uncheck a subtask to reopen it. This also reopens its completed parents. Other completed subtasks stay complete.
- Choose **Delete task** or **Delete section** from the three-dot menu to remove it and everything inside it. Check the number of affected tasks in the confirmation dialog before deleting.
