# ── Build stage ──────────────────────────────────────────────────────────────
FROM node:22-slim AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src/ ./src/
RUN npx tsc

# ── Runtime stage ────────────────────────────────────────────────────────────
FROM node:22-slim

WORKDIR /app

# Only install production dependencies
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Copy compiled JS from build stage
COPY --from=builder /app/build ./build

# Cloud Run provides PORT env var (default 8080)
ENV PORT=8080
ENV HOST=0.0.0.0

EXPOSE 8080

# Run in HTTP mode — Cloud Run sets PORT automatically
CMD ["node", "build/index.js", "--http"]
