import { createApp } from './app.ts';
import { readerAt } from './share.ts';
import { Store } from './store.ts';

const store = new Store(process.env.DATA_FILE ?? '/data/holiday-planner.db');
const basemapStyleUrl = process.env.BASEMAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/positron';
const port = Number(process.env.PORT ?? 8080);
const server = createApp(store, { basemapStyleUrl, readShare: readerAt(process.env.READER_URL || 'http://reader:8090') });
server.listen(port, process.env.HOST ?? '0.0.0.0', () => console.log(`Holiday Planner is on port ${port}`));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close();
    server.closeAllConnections();
    store.close();
    process.exit(0);
  });
}
