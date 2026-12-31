import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { dashArray, MODE_STYLES } from '../../src/web/map/config.ts';

const path = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const node = (...args: string[]) => spawnSync(process.execPath, args, { encoding: 'utf8' });

test('PLAT-3: verify runs every check and fails if any fails', () => {
  const script = readFileSync(path('../../scripts/verify.mjs'), 'utf8');
  const names = [...script.matchAll(/^\s+\['([^']+)', '(?:python3|npx|node)'/gm)].map((m) => m[1]);
  expect(names).toEqual(['spec check', 'lint', 'type check', 'unit tests', 'API tests', 'browser tests', 'traceability', 'design check']);
  expect(script).toContain('results.every');
  expect(readFileSync(path('../../../docker-compose.yml'), 'utf8')).toMatch(/verify:[\s\S]*network_mode: none/);
});

test('PLAT-5: removing the only test for an approved requirement fails traceability', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hp-trace-'));
  mkdirSync(join(dir, 'specs'));
  mkdirSync(join(dir, 'tests'));
  writeFileSync(join(dir, 'specs/1.md'), 'Status: Approved\n\n### AB-1 One [Decided]\n\n- **Accept:** x\n\n### AB-2 Two [Decided]\n\n- **Accept (person):** y\n');
  writeFileSync(join(dir, 'tests/a.test.ts'), "test('AB-1: works', () => {});\n");
  const run = () => node(path('../../scripts/traceability.mjs'), join(dir, 'specs'), join(dir, 'tests'));
  expect(run().status).toBe(0);
  writeFileSync(join(dir, 'tests/a.test.ts'), '');
  expect(run()).toMatchObject({ status: 1, stdout: 'AB-1 (1.md) has no test\n' });
  rmSync(dir, { recursive: true });
});

test('PLAT-5: a requirement listed as not built yet needs no test, and an unknown ID on the list fails', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hp-trace-'));
  mkdirSync(join(dir, 'specs'));
  mkdirSync(join(dir, 'tests'));
  const spec = (later: string) => writeFileSync(join(dir, 'specs/1.md'), `Status: Approved\n\nNot built yet: ${later}\n\n### AB-1 One [Decided]\n\n- **Accept:** x\n\n### AB-2 Two [Decided]\n\n- **Accept:** y\n`);
  writeFileSync(join(dir, 'tests/a.test.ts'), "test('AB-1: works', () => {});\n");
  const run = () => node(path('../../scripts/traceability.mjs'), join(dir, 'specs'), join(dir, 'tests'));
  spec('AB-2');
  expect(run()).toMatchObject({ status: 0, stdout: '1 approved requirements, each with a test (1 more not built yet)\n' });
  spec('AB-2, AB-9');
  expect(run()).toMatchObject({ status: 1, stdout: '1.md: "Not built yet" names AB-9, which it does not define\n' });
  spec('');
  expect(run()).toMatchObject({ status: 1, stdout: 'AB-2 (1.md) has no test\n' });
  rmSync(dir, { recursive: true });
});

test('PLAT-6: no colour value is written in the app outside the design tokens', () => {
  const result = node(path('../../../design-system/checks/static.mjs'), '--scan', path('../../src'));
  expect(result.stdout + result.stderr).not.toContain('FAIL');
  expect(result.status).toBe(0);
});

test('MAP-3: each way of travelling has its own line pattern, and car and bus differ by icon', () => {
  const tokens = readFileSync(path('../../../design-system/tokens.css'), 'utf8');
  const value = (name: string) => tokens.match(new RegExp(`${name}: ([^;]+);`))![1];
  const pattern = (mode: keyof typeof MODE_STYLES) => JSON.stringify(dashArray(value(MODE_STYLES[mode].dash), parseFloat(value(MODE_STYLES[mode].width))) ?? 'solid');
  expect(new Set((['flight', 'train', 'car', 'boat'] as const).map(pattern)).size).toBe(4);
  expect(pattern('car')).toBe(pattern('bus'));
  expect(MODE_STYLES.car.icon).not.toBe(MODE_STYLES.bus.icon);
});
