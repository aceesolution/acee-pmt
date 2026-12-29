FROM node:24-alpine AS base
# Corepack installs the pnpm version named in package.json, in a folder every user can read.
ENV COREPACK_HOME=/usr/local/share/corepack COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

# Needs no settings or secrets. It downloads the fonts from Google Fonts.
FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm build

# Web server: Next.js standalone output.
FROM node:24-alpine AS web
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]

# Worker and one-off tasks (migrations, create-admin): source and all dependencies.
FROM deps AS worker
COPY tsconfig.json ./
COPY drizzle ./drizzle
COPY scripts ./scripts
COPY src ./src
ENV NODE_ENV=production COREPACK_ENABLE_NETWORK=0
USER node
# Node itself, not `pnpm worker`: pnpm may not pass SIGTERM on.
CMD ["node", "--import", "tsx", "src/worker/index.ts"]
