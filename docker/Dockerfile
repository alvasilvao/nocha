# Nocha in one image: Nocha, its scheduler (bin/nocha-scheduler --run) and the jobs'
# runner (Landlock confines each run: lib/runner.py). docker/README.md.
#
#   docker build -f docker/Dockerfile -t nocha .
#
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
    org.opencontainers.image.licenses=Apache-2.0 \
    nocha.keys=volume
# pi (MIT), the harness for jobs and conversations.
ARG PI_VERSION=1.11.0
ARG FD_VERSION=10.3.0
# python3 (bin/, lib/: 3.11 has tomllib), git (the data folder and the vault are git repos), curl (jobs
# use it), tini (reaps the runs it starts), sqlite3 (bin/nocha-backup's nightly dump),
# ripgrep and fd (pi's grep and find; Debian's fd is too old for it: no --no-require-git).
# tzdata: jobs run at local times (TZ, e.g. Europe/Stockholm: docker/README.md).
RUN apt-get update && apt-get install -y --no-install-recommends python3 git curl ca-certificates tini procps tzdata sqlite3 ripgrep \
    && rm -rf /var/lib/apt/lists/* \
    && case "$(dpkg --print-architecture)" in \
      amd64) fd_arch=amd64 fd_sum=160ec53409e2af8faf3ef06171b777cb2c060c75bad6f2babecce7f3301bcedc ;; \
      arm64) fd_arch=arm64 fd_sum=d03c150facd1dac83333ab7a5ed64dcca9438d24b433cad9584ffcf07cb3c2f4 ;; \
      *) echo "no fd for this architecture" >&2; exit 1 ;; esac \
    && curl -fsSL -o /tmp/fd.deb "https://github.com/sharkdp/fd/releases/download/v${FD_VERSION}/fd-musl_${FD_VERSION}_${fd_arch}.deb" \
    && echo "$fd_sum  /tmp/fd.deb" | sha256sum -c - && dpkg -i /tmp/fd.deb && rm /tmp/fd.deb \
    && npm install -g --ignore-scripts "@earendil-works/pi-coding-agent@${PI_VERSION}" --no-audit --no-fund \
    && npm cache clean --force
ENV HOME=/home/node \
    NOCHA_CODE=/app \
    NOCHA_HOME=/data \
    NOCHA_BROWSE_ROOTS=/notes \
    PORT=8787 HOST=0.0.0.0 NODE_ENV=production \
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
RUN mkdir -p /data /notes && chown node:node /data /notes
# Docker seeds the named Pi volume here. Root owns configuration while Pi can create auth.json.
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
# may not be node's 1000: docker/start then adds you to /etc/passwd (Node and Pi need a name for
# the uid), and HOME is for anyone to add to, like /tmp. A writable passwd can't make anyone root:
# nothing in the image is setuid any more, and compose.yml adds no-new-privileges.
RUN chmod 1777 /home/node && chmod 0666 /etc/passwd /etc/group \
    && find / -xdev -type f -perm /6000 -exec chmod a-s {} +
USER node
VOLUME ["/data", "/notes", "/home/node/.pi/agent"]
EXPOSE 8787
ENTRYPOINT ["/usr/bin/tini", "--", "/app/docker/start"]

# The updater (compose.yml, bin/nocha-updater): Nocha's image and Docker's own commands, to run bin/nocha update
# when Settings → About asks. Published as <version>-updater. Nocha itself never has these, nor Docker's socket.
FROM docker:29.10.2-cli AS docker-cli
FROM app AS updater
COPY --from=docker-cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=docker-cli /usr/local/libexec/docker/cli-plugins/ /usr/local/libexec/docker/cli-plugins/

# A plain docker build must never include the updater's Docker CLI.
FROM app AS runtime
