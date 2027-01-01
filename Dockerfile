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
# The colours, for the cast test's page.
COPY design-system/tokens.css ../design-system/tokens.css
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

# A browser and ffmpeg, which make the 4K videos of a presentation and, in verify, check them.
# The same Playwright version as app/package.json.
FROM mcr.microsoft.com/playwright:v1.63.0-noble AS filming
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*

# Makes the videos, with nothing of the app's data.
FROM filming AS recorder
ENV NODE_ENV=production
WORKDIR /repo/app
COPY app/package.json app/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY app/src/core ./src/core
COPY app/src/recorder ./src/recorder
USER pwuser
EXPOSE 8091
CMD ["node", "src/recorder/main.ts"]

FROM filming AS verify
WORKDIR /repo/app
COPY app/package.json app/package-lock.json ./
RUN npm ci
# Chromium 68, the engine of a 2020 LG TV's browser, to run the TV page in (specs/0009, SHOW-12).
RUN curl -fsSL -o /tmp/tv.zip https://commondatastorage.googleapis.com/chromium-browser-snapshots/Linux_x64/561732/chrome-linux.zip \
  && echo "6933d0afce6e17304b62029fbbd246cbe9e130eb0d90d7682d3765d3dbc8e1c8  /tmp/tv.zip" | sha256sum -c - \
  && python3 -m zipfile -e /tmp/tv.zip /opt/tv && chmod +x /opt/tv/chrome-linux/chrome && rm /tmp/tv.zip
ENV CHROMIUM68=/opt/tv/chrome-linux/chrome
COPY . /repo
RUN npm run build
CMD ["node", "scripts/verify.mjs"]
