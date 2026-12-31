// The cast test (specs/0009, SHOW-14): put a page served by this computer on the TV, check that it
// loads and stays, and say in plain words what happened.
import { randomBytes } from 'node:crypto';
import { CastDevice, CastError, DASHCAST, type ReceiverApp } from './device.ts';
import { CAST_PORT, clues, findCastDevices, nameOf } from './find.ts';
import { testPageServer, type PageReport } from './server.ts';

export interface CastTest {
  /** This computer's address on the home network, which the TV loads the page from. */
  ownAddress: string;
  /** The TV's address. Found by asking around when not given. */
  tvAddress?: string;
  log: (line: string) => void;
  stop?: AbortSignal;
  port?: number;
  castPort?: number;
  /** Where devices are asked their names, and how they are found. */
  infoPort?: number;
  scan?: typeof findCastDevices;
  stayMs?: number;
  connectMs?: number;
  loadMs?: number;
  reportEveryMs?: number;
}

const minutes = (ms: number) => `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;

async function chooseDevice({ ownAddress, tvAddress, castPort = CAST_PORT, infoPort, scan = findCastDevices, log }: CastTest) {
  if (tvAddress) return tvAddress;
  log(`Looking for Cast devices near ${ownAddress}...`);
  const found = await scan(ownAddress, castPort);
  if (found.length === 1) return found[0];
  if (!found.length) throw new CastError("No Cast device answered. Turn the TV on, find its address in its network settings, set TV_ADDRESS to it and run again.");
  const names = await Promise.all(found.map((address) => nameOf(address, infoPort)));
  throw new CastError(`More than one Cast device answered:
${found.map((address, i) => `  ${address}  ${names[i] ?? '(no name given)'}`).join('\n')}
Run again with the TV's address, for example:
  docker compose run --rm -e TV_ADDRESS=${found[0]} --service-ports cast
If you cannot tell which is the TV, its network settings show its address.`);
}

export async function runCastTest(test: CastTest): Promise<boolean> {
  const { ownAddress, log, stop, port = 8082, castPort = CAST_PORT, stayMs = 600_000, connectMs = 10_000, loadMs = 60_000, reportEveryMs = 10_000 } = test;
  const code = randomBytes(6).toString('hex');
  let first: PageReport | undefined;
  let lastReport = 0;
  const server = testPageServer(code, reportEveryMs, (report) => {
    first ??= report;
    lastReport = Date.now();
  });
  let device: CastDevice | undefined;
  let app: ReceiverApp | undefined;
  let tv = test.tvAddress;

  const wait = (ms: number) => new Promise<void>((resolve, reject) => {
    const stopped = () => reject(new CastError('Stopped before the test finished.'));
    if (stop?.aborted) return stopped();
    const done = () => {
      stop?.removeEventListener('abort', stopped);
      resolve();
    };
    setTimeout(done, ms);
    stop?.addEventListener('abort', stopped, { once: true });
  });

  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '0.0.0.0', () => resolve());
    });
    const listening = server.address();
    const url = `http://${ownAddress}:${typeof listening === 'object' && listening ? listening.port : port}/t/${code}`;

    tv = await chooseDevice(test);
    device = await CastDevice.connect(tv, castPort, connectMs);
    log(`Connected to the Cast device at ${tv}.`);
    app = await device.launch(DASHCAST.appId, DASHCAST.namespace, 20_000);
    log(`It started the free receiver (DashCast). Asking it to open ${url}`);

    // "force" replaces the receiver's own secure page, which may not frame a plain home address.
    const open = { url, force: true, reload: false, reload_time: 0 };
    const asked = Date.now();
    let sent = 0;
    while (!first) {
      if (Date.now() - asked >= loadMs) {
        throw new CastError('The TV took the cast but never loaded the page. Check that the TV and this computer are on the same network, that Windows Firewall allows Docker, and that the command had --service-ports.');
      }
      // A receiver that has only just started can miss the first request.
      if (Date.now() - asked >= sent * (loadMs / 4) && sent < 3) {
        device.send(app, DASHCAST.namespace, open);
        sent += 1;
      }
      await wait(100);
    }
    const loaded = Date.now();
    log(`The page is on the TV. Screen ${first.width} x ${first.height} (pixel ratio ${first.ratio}).`);
    log(`Browser engine: ${first.agent}`);
    log(`Leave it showing for ${minutes(stayMs)}. Press Ctrl+C to stop sooner.`);

    let told = 0;
    while (Date.now() - loaded < stayMs) {
      await wait(Math.min(250, reportEveryMs));
      if (Date.now() - lastReport > reportEveryMs * 4) {
        throw new CastError(`The page stopped answering after ${minutes(lastReport - loaded)}. Look at what the TV shows now.`);
      }
      const passed = Math.floor((Date.now() - loaded) / 60_000);
      if (passed > told) log(`Still there after ${(told = passed)} min.`);
    }
    log(`PASS: the page stayed on the TV for ${minutes(stayMs)}.`);
    return true;
  } catch (error) {
    if (stop?.aborted && first) {
      log('Stopped early, so whether the page stays was not tested.');
      return false;
    }
    const known = error instanceof CastError;
    log(`FAIL: ${known ? (error as Error).message : `something unexpected went wrong: ${(error as Error).message}`}`);
    if (!device && tv) {
      const offers = await clues(tv);
      log(offers.length ? `That address does offer: ${offers.join(', ')}.` : 'Nothing at that address answered on the ports a TV usually has open. Check the address.');
    }
    return false;
  } finally {
    if (device && app) {
      device.stop(app);
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    device?.close();
    server.close();
    server.closeAllConnections();
  }
}
