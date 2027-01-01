import { createRecorder } from './record.ts';
import { createRecorderServer } from './server.ts';
import { trimClip } from './trim.ts';

const recorder = createRecorder();
const server = createRecorderServer(recorder.record, trimClip);
const port = Number(process.env.PORT ?? 8091);
server.listen(port, '0.0.0.0', () => console.log(`The recorder is on port ${port}`));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close();
    server.closeAllConnections();
    void recorder.close().finally(() => process.exit(0));
  });
}
