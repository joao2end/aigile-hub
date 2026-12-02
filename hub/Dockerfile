# The hub as a container. Build from the repository root (the hub imports the kit's rules):
#   docker build -f hub/Dockerfile -t aigile-hub .
# Run it alone, with the embedded database kept in a volume (enough to try it or for a small team):
#   docker run -d -p 3000:3000 -v aigile-data:/data aigile-hub
# For a team, use hub/docker-compose.yml: it adds Postgres and, optionally, HTTPS.
FROM node:22-alpine AS build
WORKDIR /repo
RUN corepack enable
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY kit ./kit
COPY hub/package.json ./hub/package.json
RUN pnpm install --frozen-lockfile --filter aigile-hub...
COPY hub ./hub
RUN pnpm --filter aigile-hub build

FROM node:22-alpine
WORKDIR /app/hub
# Without DATABASE_URL the hub keeps an embedded Postgres (PGlite) under /data.
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0 AIGILE_PLAYBOOKS=/app/kit/hub/playbooks AIGILE_HARNESS_TEMPLATE=/app/kit/hub/data/harness.md AIGILE_PGLITE_DIR=/data/pglite
COPY --from=build /repo/hub/.output ./.output
COPY --from=build /repo/kit/hub/playbooks /app/kit/hub/playbooks
COPY --from=build /repo/kit/hub/data/harness.md /app/kit/hub/data/harness.md
COPY --from=build /repo/kit/hub/demo/seed /app/kit/hub/demo/seed
# The demo project's name and repository, used only when AIGILE_CONFIG=hub.demo.json.
COPY --from=build /repo/hub/hub.demo.json ./hub.demo.json
RUN mkdir -p /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", ".output/server/index.mjs"]
