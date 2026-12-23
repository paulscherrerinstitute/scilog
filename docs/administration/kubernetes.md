<div id="set-up-scilog-with-kubernetes"></div>

# Plan a Kubernetes deployment

PSI maintains its deployment configuration in [scilog-ci](https://github.com/paulscherrerinstitute/scilog-ci/). Use it as a site-specific reference. The local Compose setup is intended for development.

## Adapt the configuration

- **Routing.** Set the API's `BASE_PATH` and point the web app's `lbBaseURL` at the externally reachable API, including that path. Serve the web configuration at `/assets/config.json` and allow WebSocket upgrades through the ingress.
- **Database.** Configure `datasource.json` for your MongoDB replica set. Provision persistent storage, locations and indexes. Test database recovery before accepting experimental data.
- **Accounts.** Provide stable, distinct `SESSION_SECRET` and `JWT_SECRET` values across API replicas. Supply `functionalAccounts.json` for local accounts. Keep credentials out of the web configuration.
- **Institutional login.** Adapt `api/oidc.example.json` as `oidc.json` for the API. Map the provider's group claims using `rolesClaims`. For Keycloak, set `oAuth2Endpoint.authURL` to `auth/keycloak` in the web configuration. Register the public API URL followed by `/auth/keycloak/callback` as the callback and set `successRedirect` to the web app's login page.

## Before rollout

[Run database migrations](migrations.md#run-on-kubernetes) once per database before deploying the new API pods.

[Check API readiness and live updates](index.md#check-a-running-instance) through the public routes. Sign in as a regular user and confirm that the expected locations and logbooks are visible.
