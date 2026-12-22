# Tasks

Each logbook has a shared task list. Select **Tasks** in the sidebar to open it. On a phone, tap **Menu** and then **Tasks**.

## Add a task

Select **Add task** in the toolbar, type a title and press **Enter** to save. The field stays open so you can add the next task. To edit a saved task, double-click its title or choose **Edit task** from its three-dot menu.

To add notes, select the **Description** line below the title or press **Shift+Enter** after the title. For a bullet list, start each new line with a hyphen or asterisk followed by a space. Use a subtask instead if you want to check off a step separately.

## Organize work into sections and subtasks

1. Select **Add section** at the bottom of the list. Name the section `Preparation` and press **Enter**.
2. Select **Add task** inside **Preparation** and create `Align detector`.
3. Open the three-dot menu beside **Align detector** and choose **Add subtask**. Add `Check vacuum` and `Collect dark frames`.
4. Use the same menu on **Collect dark frames** to add another level of steps.

Use the arrow beside a section or task to collapse or expand it. The count beside a parent shows how many of its direct subtasks are complete. In this example, **Check vacuum** is complete, so **Align detector** shows **1/2**.

![Preparation and Measurements sections with nested detector tasks and a bulleted scan description](img/tasks.png)

## Set a due date, tags and section

Use the controls below the title when adding or editing a task. Select **Add task** or **Save** to keep your changes. You can also open **Task details** from the three-dot menu. In that dialog, applying a date or tags and choosing a section update the task immediately.

- Select the **clock** icon (**Due date**) to open a small calendar next to it. Pick a day with the mouse, or move to it with the arrow keys and press **Enter**, or select **Today**, **Tomorrow** or **Next week** (seven days from today). Optionally type a local time such as `14:35` or pick one from the time menu. Select **Apply**. To keep the day without the time, clear the time field and apply. Select **×** beside the date to remove it.
- Select the **tag** icon to choose from the tags of all entries and tasks in the logbook, or enter a new name, with or without `#`, and select **Add**. Select **Apply** to keep your choices.
- Select the **section** icon to choose a section or **No section**. Moving a subtask to a section or the top level takes it out of its current parent and moves its own subtasks with it.

![Due date calendar with quick choices and an optional time](img/task-date.png)

### Shortcuts while typing

With the **Preparation** section in place, select **Add task** in the toolbar and type the following line.

```text
Check optics tomorrow at 14:00 #beamline /Preparation
```

SciLog underlines the date phrase and shows a suggestion below the text. Keep typing to add more detail. If the tag or section menu is open, finish the selection first.

![Quick entry suggesting tomorrow at 14:00, with the Preparation section and beamline tag selected](img/task-entry.png)

- **Set the date** by clicking or tapping the suggestion. With the keyboard, press **Down arrow** to highlight it and **Enter** or **Tab** to accept. **Up arrow** and **Down arrow** move through all open suggestions, tags and sections first, and back to the text. The underlined words move out of the title and the due date appears beside the tag. Press **Enter** in the text field to save **Check optics**.
- **Keep the words** by pressing **Enter** in the text field or selecting **Add task** without accepting the date. For example, a dilution ratio such as `1:20` stays in the title. Press **Esc** or select **×** to dismiss the suggestion and keep typing.
- **Change a date** by removing the confirmed date with **×** and typing a new one. Removing a date you just accepted restores the date words. If you edited the title in the meantime, SciLog appends them to preserve your edits.

Try English date phrases such as `tomorrow at 14:00`, `at 14.00`, `2 pm` or `in 2 hours`. Use `#tag` for a label and `/section` for an existing section. Quote names with spaces, as in `/"Sample preparation"`. A tag starts with a letter, so `#12` stays in the title. Quote it to use a number as a tag, as in `#"2026"`.

## Find and move tasks

Select **Display** to group, sort or filter tasks. For example, filter by **Today** and the **beamline** label to see beamline tasks due today. Select **Reset all** to clear the display settings. The eye button in the toolbar shows or hides completed tasks separately.

If you save a task that falls outside the current filter, select **Show task** in the notice to open it.

To reorder tasks, set **Group by** to **Sections** and **Sort by** to **Manual**. Drag a task by its handle to move it with its subtasks. You can also focus the handle with **Tab** and use these shortcuts.

| Shortcut                   | Action                                        |
| -------------------------- | --------------------------------------------- |
| **Alt+Up** or **Alt+Down** | Move the task among its siblings              |
| **Alt+Right**              | Make the task a subtask of the preceding task |
| **Alt+Left**               | Move the task out one level                   |

## Complete, reopen or delete tasks

Choose **Task details** from a task’s three-dot menu to work on its subtasks together.

![Task details for Align detector with one completed and one open subtask](img/task-details.png)

- Check a task to complete it. If it has unfinished subtasks, SciLog asks you to confirm before completing them all.
- Uncheck a subtask to reopen it. This also reopens its completed parents. Other completed subtasks stay complete.
- Choose **Delete task** or **Delete section** from the three-dot menu to remove it and everything inside it. Check the number of affected tasks in the confirmation dialog before deleting.
