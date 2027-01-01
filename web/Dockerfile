# Build from the isolated directory produced by web/prepare-cloud.ps1.
FROM node:22-bookworm-slim AS release
WORKDIR /unpack
COPY adaptive-replication-engine-0.1.1-linux-x64.tar.gz cli.tar.gz
RUN echo "ff73c6b59865f517b6e6b48952266f62350e255e3a2eefd9a60ebcfd0b837817  cli.tar.gz" | sha256sum -c - \
 && mkdir app \
 && tar -xzf cli.tar.gz -C app --strip-components=1 \
      --exclude='adaptive-replication-engine/examples/scores' \
      --exclude='adaptive-replication-engine/examples/django' \
      --exclude='adaptive-replication-engine/docs'

FROM node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates libicu72 libssl3 libgssapi-krb5-2 zlib1g \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/adaptive
COPY --from=release /unpack/app/ ./
COPY web/server.mjs web/engine.mjs web/gemini.mjs web/paper.mjs ./web/
COPY web/dist/ ./web/dist/
ENV NODE_ENV=production ARE_HOSTED=1 PORT=8080 ARE_CLI=/opt/adaptive/are
USER node
# Confirm that the unprivileged runtime can launch the real, embedded WASI worker.
RUN node --check web/server.mjs \
 && node --input-type=module -e 'import {runComparison} from "./web/engine.mjs"; import {readTable} from "./web/paper.mjs"; const cli = process.env.ARE_CLI; await readTable(cli); const {changed} = await runComparison({cli, endpoint: 49}); if (changed.readings[0].rawDelta !== "0.3236") throw Error("Unexpected CLI result");'
EXPOSE 8080
CMD ["node", "web/server.mjs"]
