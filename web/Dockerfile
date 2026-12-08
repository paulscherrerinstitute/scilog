# syntax=docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183

# Full dependency install. Shared by the build and test stages, and used
# directly as the dev compose target (source is bind-mounted there).
FROM node:24.23.0-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f AS deps

WORKDIR /frontend

RUN --mount=type=bind,source=package.json,target=package.json \
    --mount=type=bind,source=package-lock.json,target=package-lock.json \
    --mount=type=cache,target=/root/.npm,sharing=locked \
    npm ci --no-audit --no-fund

# The application builder places the browser bundle in dist/browser/.
FROM deps AS build

COPY . .

RUN npm run build -- --configuration production --output-path=dist

# Unit tests. Chromium is only needed by karma, so it lives in
# this leaf stage instead of slowing down every production build.
FROM deps AS test

RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        chromium && \
    rm -rf /var/lib/apt/lists/*

ENV CHROME_BIN=/usr/bin/chromium

COPY . .

CMD ["npm", "run", "test"]

# Static file server for the compiled bundle. The unprivileged image runs
# as uid 101 and listens on 8080 instead of 80.
FROM nginxinc/nginx-unprivileged:1.31-alpine@sha256:b5047b9b76845eac124358373c6852377c52e4b05834a47647e955dd91cb8f1e AS production

COPY --from=build /frontend/dist/browser/ /usr/share/nginx/html/
COPY --from=build /frontend/dist/3rdpartylicenses.txt /usr/share/nginx/html/
COPY nginx/default.conf /etc/nginx/conf.d/default.conf

USER nginx

# Checks that nginx serves the app's start page.
HEALTHCHECK --start-period=30s --start-interval=2s \
    CMD ["curl", "--fail", "--silent", "--show-error", \
         "--output", "/dev/null", "http://localhost:8080/"]

EXPOSE 8080
