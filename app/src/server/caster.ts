// "Cast to TV" (specs/0009, SHOW-12): the computer finds the screens at home by name, and asks the one
// picked to open the TV page. It stays connected until the presentation is stopped.
import { CastDevice, DASHCAST, type ReceiverApp } from '../cast/device.ts';
import { CAST_PORT, findCastDevices, INFO_PORT, nameOf } from '../cast/find.ts';
import { ActionError } from './errors.ts';
import type { Store } from './store.ts';

/** The setting that holds the screen cast to last. */
export const LAST = 'cast_screen';

/** How screens are found and asked. Tests point these at stand-in devices. */
export interface Screens {
  scan?: (ownAddress: string, port: number) => Promise<string[]>;
  castPort?: number;
  infoPort?: number;
  connectMs?: number;
  /** How long the screen gets to open the page. */
  loadMs?: number;
}

export interface Settings extends Screens {
  /** This computer's address on the home network, when sharing is on. */
  ownAddress: () => string | null;
  /** The address the TV opens, which is also the one to type into its browser. */
  tvPage: () => string;
}

export function createCaster(store: Store, settings: Settings) {
  const { scan = findCastDevices, castPort = CAST_PORT, infoPort = INFO_PORT, connectMs = 10_000, loadMs = 40_000 } = settings;
  /** The screens found last time they were looked for, each name with its address. */
  let found = new Map<string, string>();
  let on: { name: string; device: CastDevice; app: ReceiverApp } | null = null;
  /** Called when the TV page is opened. */
  let opened: (() => void) | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  /** One thing at a time, so that a stop cannot overtake the cast it is meant to end. */
  const inTurn = <T>(work: () => Promise<T>) => {
    const next = queue.then(work, work);
    queue = next.catch(() => {});
    return next;
  };

  async function look() {
    const own = settings.ownAddress();
    if (!own) throw new ActionError('Home network sharing is off, so no TV can reach this computer. The README says how to turn it on, under "Present from your phone".', 409);
    const addresses = await scan(own, castPort);
    const names = await Promise.all(addresses.map((address) => nameOf(address, infoPort)));
    found = new Map(addresses.map((address, i) => {
      const name = names[i] ?? address;
      return [names.indexOf(names[i]) === i || !names[i] ? name : `${name} (${address})`, address];
    }));
  }

  async function end() {
    if (!on) return;
    const { device, app } = on;
    on = null;
    try {
      device.stop(app);
      await new Promise((resolve) => setTimeout(resolve, 200));
    } catch {
      // The screen has already gone.
    }
    device.close();
  }

  async function open(name: string) {
    if (!found.has(name)) await look();
    const address = found.get(name);
    const page = settings.tvPage();
    const instead = `Open ${page} in the TV's web browser instead.`;
    if (!address) throw new ActionError(`${name} did not answer. ${instead}`, 502);
    await end();
    let device: CastDevice | undefined;
    let timer: NodeJS.Timeout | undefined;
    try {
      device = await CastDevice.connect(address, castPort, connectMs);
      const app = await device.launch(DASHCAST.appId, DASHCAST.namespace, 20_000);
      const loaded = new Promise<boolean>((resolve) => {
        opened = () => resolve(true);
        const asked = Date.now();
        // A receiver that has only just started can miss the first request.
        let sent = 0;
        const ask = () => {
          if (Date.now() - asked >= loadMs) return resolve(false);
          if (sent < 3 && Date.now() - asked >= sent * (loadMs / 4)) {
            device!.send(app, DASHCAST.namespace, { url: page, force: true, reload: false, reload_time: 0 });
            sent += 1;
          }
          timer = setTimeout(ask, Math.min(250, loadMs / 8));
        };
        ask();
      });
      if (!await loaded) {
        device.stop(app);
        device.close();
        throw new ActionError(`${name} took the cast but never opened the page. Check that Windows Firewall allows Docker. ${instead}`, 502);
      }
      on = { name, device, app };
      store.setSetting(LAST, name);
    } catch (error) {
      if (error instanceof ActionError) throw error;
      device?.close();
      throw new ActionError(`${name} did not answer. ${instead}`, 502);
    } finally {
      opened = null;
      clearTimeout(timer);
    }
  }

  return {
    list: () => inTurn(async () => {
      await look();
      return { screens: [...found.keys()].sort((a, b) => a.localeCompare(b)), last: store.setting(LAST) ?? null, casting: on?.name ?? null };
    }),
    start: (name: string) => inTurn(async () => {
      await open(name);
      return { casting: name };
    }),
    stop: () => inTurn(end),
    /** The TV page was opened. */
    pageOpened: () => opened?.(),
  };
}

export type Caster = ReturnType<typeof createCaster>;
