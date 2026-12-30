FROM node:24-bookworm-slim AS build
WORKDIR /build
RUN apt-get update \
    && apt-get install -y --no-install-recommends fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --include=dev --no-audit --no-fund
COPY cloudflare/ ./cloudflare/
COPY worker/ ./worker/
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=build /build/dist/worker.mjs ./dist/worker.mjs
COPY scripts/serve.mjs scripts/sqlite.mjs ./scripts/
RUN install -d -o node -g node -m 0700 /var/lib/atlas /var/lib/atlas/server
ENV NODE_ENV=production ATLAS_CONTAINER=1 ATLAS_DATA_DIR=/var/lib/atlas/server
USER node
CMD ["node", "scripts/serve.mjs"]
