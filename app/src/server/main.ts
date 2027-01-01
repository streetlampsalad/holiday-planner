import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createApp } from './app.ts';
import { RATES_URL, ratesFrom } from './rates.ts';
import { createPresentingApp } from './present-app.ts';
import { standIn, wikimedia } from './photos/wikimedia.ts';
import { recorderAt, trimmerAt } from './recorder.ts';
import { readerAt } from './share.ts';
import { Store } from './store.ts';

const dataFile = process.env.DATA_FILE ?? '/data/holiday-planner.db';
const store = new Store(dataFile);
// The recording page is built with the app, so what it holds changes when what it draws does.
const recordPage = new URL('../../dist/web/record.html', import.meta.url);
const basemapStyleUrl = process.env.BASEMAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/positron';
const port = Number(process.env.PORT ?? 8080);
const server = createApp(store, {
  basemapStyleUrl,
  readShare: readerAt(process.env.READER_URL || 'http://reader:8090'),
  photos: process.env.PHOTO_LOOKUP === 'off' ? null : wikimedia({ contact: process.env.PHOTO_CONTACT, ...(process.env.PHOTO_STAND_IN ? { fetch: standIn(process.env.PHOTO_STAND_IN) } : {}) }),
  photoRetry: Number(process.env.PHOTO_RETRY_MS) || undefined,
  trimClip: process.env.RECORDER_URL ? trimmerAt(process.env.RECORDER_URL) : undefined,
  rates: ratesFrom(process.env.RATES_URL || RATES_URL),
  presentBind: process.env.PRESENT_BIND,
  presentPort: Number(process.env.PRESENT_PORT || 8081),
  restMs: Number(process.env.TV_REST_MS) || undefined,
  videos: process.env.RECORDER_URL && existsSync(recordPage) ? {
    record: recorderAt(process.env.RECORDER_URL),
    dir: join(dirname(dataFile), 'videos'),
    appUrl: process.env.RECORDER_APP_URL || 'http://app:8081',
    build: createHash('sha256').update(readFileSync(recordPage)).digest('hex'),
  } : undefined,
});
const presenting = createPresentingApp(store, server);
server.listen(port, process.env.HOST ?? '0.0.0.0', () => console.log(`Holiday Planner is on port ${port}`));
// Inside Docker this is always 8081, and PRESENT_PORT is where it is published.
const presentListen = Number(process.env.PRESENT_LISTEN || 8081);
presenting.listen(presentListen, process.env.HOST ?? '0.0.0.0', () => console.log(`The presenting port is on ${presentListen}`));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close();
    server.closeAllConnections();
    presenting.close();
    presenting.closeAllConnections();
    store.close();
    process.exit(0);
  });
}
