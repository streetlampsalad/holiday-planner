import { createReader } from './server.ts';

const server = createReader();
server.listen(Number(process.env.PORT ?? 8090), '0.0.0.0', () => console.log('The share link reader is ready'));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit(0));
