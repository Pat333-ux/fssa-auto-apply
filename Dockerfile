# syntax=docker/dockerfile:1.7

FROM node:22-bookworm-slim AS base
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*

FROM base AS deps
WORKDIR /app

COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci && npx prisma generate

FROM deps AS build
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM base AS runtime
ENV NODE_ENV=production \
    PORT=8080 \
    HOST=0.0.0.0
WORKDIR /app

RUN groupadd --system --gid 1001 nodejs \
    && useradd --system --uid 1001 --gid nodejs fastify

COPY --from=deps --chown=fastify:nodejs /app/node_modules ./node_modules
COPY --from=build --chown=fastify:nodejs /app/dist ./dist
COPY --from=build --chown=fastify:nodejs /app/package.json ./package.json
COPY --from=deps --chown=fastify:nodejs /app/prisma ./prisma

USER fastify
EXPOSE 8080
CMD ["node", "dist/index.js"]
