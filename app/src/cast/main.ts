// The cast test command: docker compose run --rm --build --service-ports cast
import { isHomeAddress } from './find.ts';
import { runCastTest } from './run.ts';

const ownAddress = (process.env.PRESENT_BIND ?? '').trim();
const tvAddress = (process.argv[2] ?? process.env.TV_ADDRESS ?? '').trim() || undefined;

if (!isHomeAddress(ownAddress)) {
  console.log(`FAIL: set PRESENT_BIND to this computer's address on your home network first.
In PowerShell, find it with ipconfig (the "IPv4 Address" line, often 192.168.x.x), then run:
  $env:PRESENT_BIND = "192.168.x.x"
  docker compose run --rm --build --service-ports cast`);
  process.exit(1);
}

const stop = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => stop.abort());

const passed = await runCastTest({ ownAddress, tvAddress, log: (line) => console.log(line), stop: stop.signal });
process.exit(passed ? 0 : 1);
