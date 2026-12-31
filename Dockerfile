FROM node:24-bookworm-slim AS build
WORKDIR /repo/app
COPY app/package.json app/package-lock.json ./
RUN npm ci
COPY design-system ../design-system
COPY app ./
RUN npm run build

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /repo/app
COPY app/package.json app/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY app/src ./src
COPY --from=build /repo/app/dist ./dist
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 8080
CMD ["node", "src/server/main.ts"]

# The share link reader: the same code base with a browser, and nothing of the app's data.
# The same Playwright version as app/package.json.
FROM mcr.microsoft.com/playwright:v1.63.0-noble AS reader
ENV NODE_ENV=production
WORKDIR /repo/app
COPY app/package.json app/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY app/src/core ./src/core
COPY app/src/reader ./src/reader
USER pwuser
EXPOSE 8090
CMD ["node", "src/reader/main.ts"]

# The same Playwright version as app/package.json.
FROM mcr.microsoft.com/playwright:v1.63.0-noble AS verify
WORKDIR /repo/app
COPY app/package.json app/package-lock.json ./
RUN npm ci
COPY . /repo
RUN npm run build
CMD ["node", "scripts/verify.mjs"]
