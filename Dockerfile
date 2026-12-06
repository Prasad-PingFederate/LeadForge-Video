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

FROM node:22-slim AS runner

WORKDIR /app

# Apply latest OS security patches so container security scans stay clean
RUN apt-get update && \
    apt-get upgrade -y && \
    rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
ENV PORT=3000

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/server ./server
COPY --from=builder /app/src/lib ./src/lib
COPY --from=builder /app/data ./data
COPY --from=builder /app/resource ./resource

EXPOSE 3000

CMD ["node", "server.ts"]
