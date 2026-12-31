// Talks to a Cast device on the home network: starts a receiver app and hands it a message.
import { Client, type Channel } from 'castv2';

/** A free receiver made by a third party, which opens whatever page it is given. */
export const DASHCAST = { appId: '84912283', namespace: 'urn:x-cast:com.madmod.dashcast' };
/** Google's free built-in player of videos. */
export const MEDIA_RECEIVER = { appId: 'CC1AD845', namespace: 'urn:x-cast:com.google.cast.media' };

const CONNECTION = 'urn:x-cast:com.google.cast.tp.connection';
const HEARTBEAT = 'urn:x-cast:com.google.cast.tp.heartbeat';
const RECEIVER = 'urn:x-cast:com.google.cast.receiver';

export class CastError extends Error {}

export interface ReceiverApp {
  appId: string;
  sessionId: string;
  transportId: string;
  namespaces?: { name: string }[];
}

interface Reply {
  type?: string;
  requestId?: number;
  reason?: string;
  status?: { applications?: ReceiverApp[] };
}

export class CastDevice {
  private client = new Client();
  private receiver!: Channel;
  private beat?: NodeJS.Timeout;
  private requests = 0;

  static connect(host: string, port: number, timeoutMs: number): Promise<CastDevice> {
    const device = new CastDevice();
    return new Promise((resolve, reject) => {
      const fail = (reason: string) => {
        clearTimeout(timer);
        device.close();
        reject(new CastError(`No Cast device answered at ${host}:${port} (${reason}).`));
      };
      const timer = setTimeout(() => fail(`nothing in ${Math.round(timeoutMs / 1000)} seconds`), timeoutMs);
      // Kept for the life of the connection: a later error must not stop the program.
      device.client.on('error', (error: NodeJS.ErrnoException) => fail(error.code ?? error.message));
      device.client.connect({ host, port }, () => {
        clearTimeout(timer);
        device.hello();
        resolve(device);
      });
    });
  }

  private channel(destination: string, namespace: string) {
    return this.client.createChannel('sender-0', destination, namespace, 'JSON');
  }

  private hello() {
    this.channel('receiver-0', CONNECTION).send({ type: 'CONNECT' });
    const heartbeat = this.channel('receiver-0', HEARTBEAT);
    heartbeat.on('message', (message: Reply) => {
      if (message.type === 'PING') heartbeat.send({ type: 'PONG' });
    });
    this.beat = setInterval(() => {
      try {
        heartbeat.send({ type: 'PING' });
      } catch {
        clearInterval(this.beat);
      }
    }, 5000);
    this.receiver = this.channel('receiver-0', RECEIVER);
  }

  /** Starts a receiver app, and waits until it says it is ready for messages. */
  launch(appId: string, namespace: string, timeoutMs: number): Promise<ReceiverApp> {
    const requestId = ++this.requests;
    return new Promise((resolve, reject) => {
      let started: ReceiverApp | undefined;
      const done = (error?: CastError) => {
        clearTimeout(timer);
        this.receiver.removeListener('message', listen);
        if (error) reject(error);
        else resolve(started!);
      };
      const listen = (reply: Reply) => {
        if (reply.type === 'LAUNCH_ERROR' && reply.requestId === requestId) return done(new CastError(`The device would not start the receiver (${reply.reason ?? 'no reason given'}).`));
        const app = reply.status?.applications?.find((a) => a.appId === appId);
        if (!app) return;
        started = app;
        if (app.namespaces?.some((n) => n.name === namespace)) done();
      };
      const timer = setTimeout(() => done(started ? undefined : new CastError('The device did not start the receiver.')), timeoutMs);
      this.receiver.on('message', listen);
      this.receiver.send({ type: 'LAUNCH', appId, requestId });
    });
  }

  send(app: ReceiverApp, namespace: string, message: unknown) {
    this.channel(app.transportId, CONNECTION).send({ type: 'CONNECT' });
    this.channel(app.transportId, namespace).send(message);
  }

  /** A two way line to the app the device is running. Each request sent is given a number. */
  talk<T>(app: ReceiverApp, namespace: string, listen: (message: T) => void) {
    this.channel(app.transportId, CONNECTION).send({ type: 'CONNECT' });
    const channel = this.channel(app.transportId, namespace);
    channel.on('message', listen);
    return (message: object) => channel.send({ ...message, requestId: ++this.requests });
  }

  stop(app: ReceiverApp) {
    this.receiver.send({ type: 'STOP', sessionId: app.sessionId, requestId: ++this.requests });
  }

  close() {
    clearInterval(this.beat);
    this.client.close();
  }
}
