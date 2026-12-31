// Every check, one result line each (specs/0001, PLAT-3). Run with: docker compose run --rm verify
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const app = fileURLToPath(new URL('..', import.meta.url));
const steps = [
  ['spec check', 'python3', ['../specs/check.py']],
  ['lint', 'npx', ['--no-install', 'eslint', '.']],
  ['type check', 'npx', ['--no-install', 'tsc', '--noEmit']],
  ['unit tests', 'npx', ['--no-install', 'vitest', 'run', 'tests/unit']],
  ['API tests', 'npx', ['--no-install', 'vitest', 'run', 'tests/api']],
  ['browser tests', 'npx', ['--no-install', 'playwright', 'test', '--trace', 'off']],
  ['traceability', 'node', ['scripts/traceability.mjs']],
  ['design check', 'node', ['../design-system/checks/static.mjs', '--scan', 'src']],
];

const results = [];
for (const [name, command, args] of steps) {
  console.log(`\n== ${name}`);
  const { status } = spawnSync(command, args, { cwd: app, stdio: 'inherit', env: { ...process.env, NODE_NO_WARNINGS: '1' } });
  results.push([name, status === 0]);
}
console.log('');
for (const [name, passed] of results) console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}`);
process.exit(results.every(([, passed]) => passed) ? 0 : 1);
