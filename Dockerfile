# Multi-stage production Dockerfile for MoneyPrinterTurbo / LeadForge-Video (Node 22 + React + Vite)
FROM node:22-slim AS builder

WORKDIR /app

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY index.html metadata.json tsconfig.json vite.config.ts server.ts ./
COPY server ./server
COPY src ./src
COPY data ./data
COPY resource ./resource

RUN npm run build

FROM node:22-slim AS prod-deps

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

FROM node:22-slim AS runner

WORKDIR /app

# Apply all Debian security patches and remove unused bundled package managers
# (npm, npx, corepack, yarn) whose nested dependencies are not used at runtime
# and frequently trigger Trivy HIGH/CRITICAL findings in node:22-slim.
RUN apt-get update && \
    apt-get dist-upgrade -y && \
    apt-get autoremove -y && \
    rm -rf /var/lib/apt/lists/* \
           /usr/local/lib/node_modules \
           /opt/yarn* \
           /usr/local/bin/npm \
           /usr/local/bin/npx \
           /usr/local/bin/corepack \
           /usr/local/bin/yarn \
           /usr/local/bin/yarnpkg \
           /root/.npm

ENV NODE_ENV=production
ENV PORT=3000

COPY --from=prod-deps --chown=node:node /app/package.json ./package.json
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/server.ts ./server.ts
COPY --from=builder --chown=node:node /app/server ./server
COPY --from=builder --chown=node:node /app/src/lib ./src/lib
COPY --from=builder --chown=node:node /app/data ./data
COPY --from=builder --chown=node:node /app/resource ./resource

USER node

EXPOSE 3000

CMD ["node", "server.ts"]
