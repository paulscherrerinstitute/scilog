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

## Static checks

`npm run typecheck` also checks the templates (`strictTemplates`).

Problems that were there before a lint rule was added are counted per file in
`eslint-suppressions.json`; any new one fails `npm run lint`. After fixing some, run
`npx eslint --prune-suppressions "src/**/*.ts" "src/**/*.html"` to lower the counts.

## Running unit tests

Run `ng test` to execute the unit tests with [Vitest](https://vitest.dev/) in Node.js
using jsdom. Real browser workflows are covered by Playwright.

## Further help

To get more help on the Angular CLI use `ng help` or go check out the [Angular CLI README](https://github.com/angular/angular-cli/blob/master/README.md).
