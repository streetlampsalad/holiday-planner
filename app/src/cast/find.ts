// Looks for Cast devices on the home network. The usual way of finding them (mDNS) does not reach
// out of Docker, so this asks each address in turn.
import { connect as tcp } from 'node:net';
import { connect as tls } from 'node:tls';

export const CAST_PORT = 8009;

/** Whether the address is one that only a home or office network uses. */
export function isHomeAddress(address: string) {
  const parts = address.split('.').map(Number);
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(address) || parts.some((p) => p > 255)) return false;
  return parts[0] === 10 || (parts[0] === 192 && parts[1] === 168) || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31);
}

export function neighbours(address: string) {
  const start = address.slice(0, address.lastIndexOf('.') + 1);
  return Array.from({ length: 254 }, (_, i) => `${start}${i + 1}`).filter((other) => other !== address);
}

/** A full secure handshake, which an address with nothing behind it cannot fake. */
function answersAsCast(host: string, port: number, timeoutMs: number) {
  return new Promise<boolean>((resolve) => {
    const socket = tls({ host, port, rejectUnauthorized: false });
    const done = (answer: boolean) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(answer);
    };
    const timer = setTimeout(() => done(false), timeoutMs);
    socket.once('secureConnect', () => done(true));
    socket.once('error', () => done(false));
  });
}

export async function findCastDevices(ownAddress: string, port = CAST_PORT, timeoutMs = 3000) {
  const hosts = neighbours(ownAddress);
  const answers = await Promise.all(hosts.map((host) => answersAsCast(host, port, timeoutMs)));
  return hosts.filter((_, i) => answers[i]);
}

/** Where a Cast device says what it is called, over plain HTTP. */
export const INFO_PORT = 8008;

/** A name as it was sent, made safe to print. */
const printable = (name: string) =>
  name.replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim().slice(0, 60);

/** The name a Cast device gives itself. Not every one does, so there are two places to ask. */
export async function nameOf(host: string, port = INFO_PORT, timeoutMs = 2000): Promise<string | undefined> {
  const ask = async (path: string) => {
    try {
      const answer = await fetch(`http://${host}:${port}${path}`, { signal: AbortSignal.timeout(timeoutMs) });
      return answer.ok ? await answer.text() : '';
    } catch {
      return '';
    }
  };
  let name: unknown;
  try {
    name = (JSON.parse(await ask('/setup/eureka_info?params=name')) as { name?: unknown }).name;
  } catch {
    name = undefined;
  }
  if (typeof name !== 'string' || !name) name = /<friendlyName>([^<]+)<\/friendlyName>/.exec(await ask('/ssdp/device-desc.xml'))?.[1];
  return typeof name === 'string' ? printable(name) || undefined : undefined;
}

const CLUES: [number, string][] = [[8008, 'Cast information'], [8009, 'Cast'], [7000, 'AirPlay'], [3001, 'LG remote control']];

/** What else an address offers, to say something useful when it does not answer as a Cast device. */
export async function clues(host: string, timeoutMs = 2000) {
  const open = await Promise.all(CLUES.map(([port]) => new Promise<boolean>((resolve) => {
    const socket = tcp({ host, port });
    const done = (answer: boolean) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(answer);
    };
    const timer = setTimeout(() => done(false), timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  })));
  return CLUES.filter((_, i) => open[i]).map(([port, name]) => `${name} (port ${port})`);
}
