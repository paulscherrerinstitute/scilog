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

Run `ng build` to build the project. The build artifacts will be stored in the `dist/` directory. Use the `--prod` flag for a production build.

## Rendering updates

The application uses Angular's default OnPush change detection with explicit zoneless configuration. Zone.js is not loaded by the application build.

Publish rendering state through signals, use the async pipe for observable values, or call `markForCheck()` when asynchronous code updates ordinary fields. Keep ordered events, including WebSocket notifications and search selections, as observable streams. Replace signal values instead of mutating them in place.

Karma retains its Zone.js testing harness. Browser tests exercise the production application without Zone.js.

## Running unit tests

Run `ng test` to execute the unit tests via [Karma](https://karma-runner.github.io).

## Further help

To get more help on the Angular CLI use `ng help` or go check out the [Angular CLI README](https://github.com/angular/angular-cli/blob/master/README.md).
