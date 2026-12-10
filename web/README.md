# Scilog

This project was generated with [Angular CLI](https://github.com/angular/angular-cli) version 10.0.2.

## Configuration

Copy the example config and edit as needed:

```bash
cp config.example.json config.json
```

`config.json` is git-ignored and bind-mounted by `web-development` to `src/assets/config.json`, which the app fetches at runtime. `web-production` uses `config.example.json` instead.

## Development server

Run `ng serve` for a dev server. Navigate to `http://localhost:4200/`. The app will automatically reload if you change any of the source files.

## Code scaffolding

Run `ng generate component component-name` to generate a new component. You can also use `ng generate directive|pipe|service|class|guard|interface|enum|module`.

## Build

Run `npm run build` for a development build, or
`npm run build -- --configuration production` for a production build.
Build artifacts are written to `dist/scilog/`. The deployable browser bundle,
including `index.html`, is in `dist/scilog/browser/`. Serve that browser directory;
extracted third-party licenses are written to `dist/scilog/3rdpartylicenses.txt`.

Production builds suppress browser `console.log`, `console.debug`, and
`console.info` output before application bootstrap. Warnings and errors
remain visible. Development builds keep the normal console methods.
Suppression preserves argument evaluation, so existing log calls keep any
application side effects without passing their objects to the console.

## Running unit tests

Run `ng test` to execute the unit tests with [Vitest](https://vitest.dev/) in Node.js
using jsdom. Real browser workflows are covered by Playwright.

## Further help

To get more help on the Angular CLI use `ng help` or go check out the [Angular CLI README](https://github.com/angular/angular-cli/blob/master/README.md).

## Task quick entry

Tasks and subtasks use the same inline composer. Dates and times are recognised
in English by [chrono-node](https://github.com/wanasit/chrono). For example:

```text
Align detector tomorrow at 14:00 @beamline /Preparation p2
```

Use `@tag` for tags, `/section` for an existing section, and `p1`–`p4` for priority.
Suggestions support arrow keys, Enter and Tab. Names containing spaces can be
quoted, such as `@"dark frames"` or `/"Reference scans"`. The preview shows the
metadata that will be saved. Removing a parsed field from the preview keeps its
words as ordinary task text.

Enter accepts an active suggestion; otherwise it saves and leaves the composer
ready for another task. Shift+Enter inserts a line break. Double-click a task
to edit its text inline; Enter saves, Shift+Enter adds a line, and Escape cancels.
Task details are available from the task menu. Escape closes the composer. Failed saves keep the draft.
Date ranges and recurring schedules remain ordinary text; this version stores
one-off due dates only. Dates without a time are displayed without a time.

Sections are collapsible headings. Drag a task by its grip to reorder it, drag
right onto another task to nest it, or drop into a section's Add task area to
move it there. Dropping into the top-level Add task area unnests it. Moving a
parent moves its descendants too. The preview describes the destination before
the drop is saved. Alt + arrow keys on a focused grip provide keyboard ordering,
indent and outdent controls. Click a task tag to filter the list while keeping
its ancestors visible.

Each task widget has its own **Display** preferences, saved locally for that
logbook and widget. Group by section, date, creation date, priority or label,
or choose an ungrouped list. Independently sort by manual order, name, date,
creation date or priority, in either direction. Missing dates stay last.

Combine text, due-date and creation-date presets, priorities and labels.
Selected priorities or labels match any selected value; different filters apply
together. Show completed is independent. Computed groups show each task's
section/parent context; a task with multiple labels appears in each label group.
Filtering and grouping never modify the stored hierarchy or order. Switch to
sections with manual sorting to reorder or nest by dragging. **Reset all**
restores the default open-task section view. Unsaved quick-entry drafts survive
view changes. These controls do not implement Todoist's advanced query language.
