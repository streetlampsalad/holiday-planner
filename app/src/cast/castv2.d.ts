// The parts of the castv2 library used here. It ships no types.
declare module 'castv2' {
  import type { EventEmitter } from 'node:events';
  export class Channel extends EventEmitter {
    send(data: unknown): void;
  }
  export class Client extends EventEmitter {
    connect(options: { host: string; port: number }, callback: () => void): void;
    createChannel(source: string, destination: string, namespace: string, encoding: 'JSON'): Channel;
    close(): void;
  }
  export class Server extends EventEmitter {
    constructor(options: { key: Buffer; cert: Buffer });
    listen(port: number, host: string, callback: () => void): void;
    send(client: string, source: string, destination: string, namespace: string, data: string): void;
    close(): void;
    server: import('node:tls').Server;
  }
}
