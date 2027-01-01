# Nocha in one image: Nocha, its scheduler (bin/nocha-scheduler --run) and the jobs'
# runner (Landlock confines each run: lib/claude_run.py). docker/README.md.
#
#   docker build -f docker/Dockerfile -t nocha .
#
# Two images: `app` is Nocha without Claude Code, and the last stage adds it. Only `app` is published
# (.github/workflows/release.yml): Claude Code is Anthropic's, all rights reserved, so each computer gets
# it from npm itself. bin/nocha update does that, on top of a release's image (NOCHA_BASE) or a build of `app`.
ARG NOCHA_BASE=app

FROM node:22-bookworm-slim AS build
WORKDIR /app/web
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY web/package.json web/package-lock.json web/.npmrc ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim AS app
LABEL org.opencontainers.image.title=nocha \
    org.opencontainers.image.source=https://github.com/alvasilvao/nocha \
    org.opencontainers.image.licenses=Apache-2.0
# pi (MIT), the second engine a job can run on (lib/pi_run.py), pinned too.
ARG PI_VERSION=1.11.0
# python3 (bin/, lib/: 3.11 has tomllib), git (the data folder and the vault are git repos), curl (jobs
# use it), tini (reaps the runs it starts), sqlite3 (bin/nocha-backup's nightly dump).
# tzdata: jobs run at local times (TZ, e.g. Europe/Stockholm: docker/README.md).
RUN apt-get update && apt-get install -y --no-install-recommends python3 git curl ca-certificates tini procps tzdata sqlite3 \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g --ignore-scripts "@earendil-works/pi-coding-agent@${PI_VERSION}" --no-audit --no-fund \
    && npm cache clean --force
ENV HOME=/home/node \
    NOCHA_CODE=/app \
    NOCHA_HOME=/data \
    NOCHA_BROWSE_ROOTS=/notes \
    PORT=8787 HOST=0.0.0.0 NODE_ENV=production \
    CLAUDE_BIN=/usr/local/bin/claude \
    DISABLE_AUTOUPDATER=1 \
    PI_CODING_AGENT_DIR=/home/node/.pi/agent PI_OFFLINE=1 PI_TELEMETRY=0 \
    PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
# The code is root's, read-only for Nocha: what Nocha runs unconfined (a job's prepare and after,
# the housekeeping) can't rewrite it until the next update. Python writes no bytecode next to it.
COPY bin/ bin/
COPY lib/ lib/
COPY templates/ templates/
COPY docker/ docker/
# What an installed Nocha keeps on its computer is taken from here (bin/nocha, fetch): these and bin/.
COPY compose.yml ./
ARG NOCHA_RELEASE=""
RUN printf '%s\n' "$NOCHA_RELEASE" > RELEASE
COPY --from=build /app/web/.output web/.output
COPY --from=build /app/web/node_modules web/node_modules
COPY --from=build /app/web/package.json web/package.json
# Settings → About: which version this is (web/src/server/version.server.ts reads .output/version.json).
# bin/nocha passes it (the commit, when, its subject); a build without it says so.
ARG NOCHA_VERSION_JSON=""
RUN [ -z "$NOCHA_VERSION_JSON" ] || printf '%s\n' "$NOCHA_VERSION_JSON" > web/.output/version.json
# Claude's folder: runs may add files there (the sign-in, lock files, sessions), never change its
# config. Landlock can't make a part of a writable folder read-only, so ownership does: the folder is
# like /tmp (1777: anyone adds, only an entry's owner replaces or removes it) and the config entries are
# root's. A new volume starts as a copy of this. docs/what-a-job-can-do.md.
# Sessions and Claude's memory per project (projects/) are kept apart from it: a link, root's, to
# /home/node/.claude-projects, which docker/start points into the data folder (state/claude-projects).
# Landlock goes by where a path really is, so a run writes only its own project folder there, never
# another job's sessions or memory (lib/claude_run.py, landlocked).
# Two more that Claude Code obeys when they're there: remote-settings.json (an organization's settings, hooks
# among them) and .config.json (read instead of ~/.claude.json, its `env` too): a link to the file docker/start
# keeps that in, so it's the same one, and runs can't write it.
RUN mkdir -p /data /notes /home/node/.claude \
    && cd /home/node/.claude \
    && mkdir -p agents commands hooks output-styles rules skills plugins \
    && echo '{}' > settings.json && echo '{}' > settings.local.json && echo '{}' > remote-settings.json && : > CLAUDE.md \
    && ln -s /home/node/.claude-projects projects && ln -s /data/state/claude.json .config.json \
    && chown -R root:root agents commands hooks output-styles rules skills plugins settings.json settings.local.json remote-settings.json CLAUDE.md \
    && chmod 0755 agents commands hooks output-styles rules skills plugins && chmod 0644 settings.json settings.local.json remote-settings.json CLAUDE.md \
    && chown root:root /home/node/.claude && chmod 1777 /home/node/.claude \
    && chown node:node /data /notes
# pi's folder, the same way: its sign-in (auth.json) is added to it, its config is root's.
RUN mkdir -p /home/node/.pi/agent \
    && cd /home/node/.pi/agent \
    && mkdir -p extensions skills prompts themes bin npm git \
    && echo '{"transport": "sse"}' > settings.json && echo '{"providers": {}}' > models.json \
    && : > AGENTS.md && : > APPEND_SYSTEM.md && echo '{}' > trust.json \
    && chmod 0755 extensions skills prompts themes bin npm git && chmod 0644 settings.json models.json AGENTS.md APPEND_SYSTEM.md trust.json \
    && chmod 1777 /home/node/.pi/agent
# Docker seeds the private request volume from this directory. The host uid varies.
RUN mkdir -p /run/nocha-management/requests /recovery && chmod 1777 /run/nocha-management/requests /recovery
# Nocha runs as you (compose.yml's user: your uid, so what it writes in your folders is yours), which
# may not be node's 1000: docker/start then adds you to /etc/passwd (Node and Claude need a name for
# the uid), and HOME is for anyone to add to, like /tmp. A writable passwd can't make anyone root:
# nothing in the image is setuid any more, and compose.yml adds no-new-privileges.
RUN chmod 1777 /home/node && chmod 0666 /etc/passwd /etc/group \
    && find / -xdev -type f -perm /6000 -exec chmod a-s {} +
USER node
VOLUME ["/data", "/notes", "/home/node/.claude", "/home/node/.pi/agent"]
EXPOSE 8787
ENTRYPOINT ["/usr/bin/tini", "--", "/app/docker/start"]

# The updater (compose.yml, bin/nocha-updater): Nocha's image and Docker's own commands, to run bin/nocha update
# when Settings → About asks. Published as <version>-updater. Nocha itself never has these, nor Docker's socket.
FROM docker:29.10.2-cli AS docker-cli
FROM app AS updater
COPY --from=docker-cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=docker-cli /usr/local/libexec/docker/cli-plugins/ /usr/local/libexec/docker/cli-plugins/

# Claude Code, pinned so two builds are the same image; a new one: --build-arg CLAUDE_CODE_VERSION=x.y.z.
FROM ${NOCHA_BASE}
ARG CLAUDE_CODE_VERSION=2.1.353
USER root
# A home of its own for the install: npm and claude leave nothing in Nocha's (whose .claude must stay as it is).
RUN export HOME=/tmp/install && mkdir "$HOME" \
    && npm install -g "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" --no-audit --no-fund \
    && claude --version && rm -rf "$HOME" && find /usr/local -xdev -type f -perm /6000 -exec chmod a-s {} +
USER node
