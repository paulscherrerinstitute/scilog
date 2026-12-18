# Documentation screenshots

Capture the production app with Chromium (1440 × 1000) and Playwright's
built-in **iPhone 17** descriptor using WebKit, touch, mobile viewport,
device scale factor, and user agent. No production credentials are used.

From the repository root:

```sh
export COMPOSE_PROJECT_NAME=scilog-docs
export COMPOSE_FILE=compose.yaml:compose.e2e.yaml:compose.docs.yaml
docker compose up --build -d --wait --wait-timeout 180 api-production web-production
npm --prefix web ci
cd web
npx playwright install chromium webkit
npm run docs:screenshots
cd ..
docker compose down
```

The separate stack uses ports **8082** and **3301**, a disposable in-memory
MongoDB database, and the checked-in functional-account example. Tests
create sample logbooks, a synthetic reference scan, and a dashboard via
the real API, then exercise the UI and clean up their own records.

Images overwrite `docs/user-guide/img/` using the existing documentation names.
To review captures without changing documentation assets, set
`DOCS_SCREENSHOT_DIR` to an absolute output directory. Callouts in the
`*-enhanced.png` images are DOM overlays positioned from Playwright
locators; no manual image editing is required.

The mobile captures show the app viewport. Browser chrome, the operating
system's keyboard, and native photo pickers are outside Playwright's
screenshot surface. The photo screenshot shows the app's photo action.
These are device emulations, not captures from a physical iPhone.

CI calls `.github/workflows/docs-screenshots.yaml` for relevant docs, app,
and API changes. It uploads the full image set as `docs-screenshots` and
retains traces on failure. The Pages workflow downloads those fresh images
before building the documentation, so published screenshots track the app.
CI never commits generated assets back to the repository.

## Preserve the documented state

When updating captures, preserve the original instruction rather than
highlighting a different control that happens to perform a similar action:

| Capture                          | Required state and highlighted controls                                                  |
| -------------------------------- | ---------------------------------------------------------------------------------------- |
| `logbook-enhanced.png`           | Dashboard; highlight both sidebar widget buttons (logbook and tasks).                    |
| `full-logbook-view-enhanced.png` | Single logbook widget; highlight dashboard navigation and widget preferences.            |
| `tasks.png`                      | Narrow Tasks panel with two sections, expanded subtasks and a bulleted description.      |
| `task-date.png`                  | Manual due date and optional time picker.                                                 |
| `task-entry.png`                 | Quick entry with a recognized due time, tag and destination section.                     |
| `task-details.png`               | Detector alignment with one completed and one open subtask.                              |
| `edit-popup.png`                 | Entry actions menu on an expired entry; Edit and Delete disabled.                        |
| `help-enhanced.png`              | Help opened from the dashboard, including dashboard shortcuts; highlight Help.           |
| `search-enhanced.png`            | Dashboard search with a real seeded tag query in the input.                              |
| `virtual-logbook-enhanced.png`   | Widget filters with selected logbooks and tags; outline the complete selection controls. |

The capture assertions check these states, including expiration, query text,
and viewport visibility. Callout labels must remain inside the viewport.
