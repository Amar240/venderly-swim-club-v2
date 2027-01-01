FROM node:20-bookworm-slim AS base
WORKDIR /app
ENV NODE_ENV=production
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*

FROM base AS frontend-deps
ENV NODE_ENV=development
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci

FROM frontend-deps AS frontend-build
COPY frontend/ ./
RUN npm run build

FROM base AS member-site-build
ENV NODE_ENV=development
WORKDIR /app/member-site
COPY member-site/package*.json ./
RUN npm ci
COPY member-site/ ./
RUN npm run build

FROM base AS backend-deps
ENV NODE_ENV=development
WORKDIR /app
COPY package*.json ./
RUN npm ci

FROM backend-deps AS builder
COPY prisma ./prisma
COPY scripts ./scripts
COPY src ./src
COPY tsconfig.json tsconfig.scripts.json ./
COPY --from=frontend-build /app/frontend/dist ./frontend/dist
COPY frontend/package*.json ./frontend/
RUN npx prisma generate
RUN npx tsc
RUN npm prune --omit=dev

FROM base AS runtime
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/frontend/dist ./frontend/dist
COPY --from=member-site-build /app/member-site/dist ./member-site/dist
COPY assets ./assets
EXPOSE 3000
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/server.js"]
