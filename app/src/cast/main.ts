// The cast tests: docker compose run --rm --build --service-ports cast (or cast4k, or cast4k-switch)
import { isHomeAddress } from './find.ts';
import { runCastTest } from './run.ts';
import { runSwitchTest } from './switch.ts';
import { runVideoTest } from './video.ts';

const ownAddress = (process.env.PRESENT_BIND ?? '').trim();
const kind = process.argv[2] === '4k' ? 'cast4k' : process.argv[2] === 'switch' ? 'cast4k-switch' : 'cast';
const tvAddress = (process.env.TV_ADDRESS ?? '').trim() || undefined;
const tvName = (process.env.TV_NAME ?? '').trim() || undefined;

if (!isHomeAddress(ownAddress)) {
  console.log(`FAIL: set PRESENT_BIND to this computer's address on your home network first.
In PowerShell, find it with ipconfig (the "IPv4 Address" line, often 192.168.x.x), then run:
  $env:PRESENT_BIND = "192.168.x.x"
  docker compose run --rm --build --service-ports ${kind}`);
  process.exit(1);
}

const stop = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => stop.abort());

const run = { cast: runCastTest, cast4k: runVideoTest, 'cast4k-switch': runSwitchTest }[kind];
const passed = await run({ ownAddress, tvAddress, tvName, log: (line) => console.log(line), stop: stop.signal });
process.exit(passed ? 0 : 1);
