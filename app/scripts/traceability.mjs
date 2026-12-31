// Every requirement in an Approved spec has a test whose name starts with its ID (PLAT-5).
//   node scripts/traceability.mjs [specs folder] [tests folder]
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const specs = process.argv[2] ?? fileURLToPath(new URL('../../specs', import.meta.url));
const tests = process.argv[3] ?? fileURLToPath(new URL('../tests', import.meta.url));

const required = new Map();
for (const file of readdirSync(specs).filter((f) => f.endsWith('.md'))) {
  const text = readFileSync(join(specs, file), 'utf8');
  if (!/^Status: Approved$/m.test(text)) continue;
  for (const block of text.split(/^(?=##+ )/m)) {
    const id = block.match(/^### ([A-Z]+-\d+) /)?.[1];
    if (!id) continue;
    const accepts = block.split('\n').filter((line) => line.includes('**Accept'));
    if (accepts.some((line) => !line.includes('**Accept (person)'))) required.set(id, file);
  }
}

const tested = new Set();
const problems = [];
for (const entry of readdirSync(tests, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !/\.(test|spec)\.[tj]sx?$/.test(entry.name)) continue;
  const text = readFileSync(join(entry.parentPath, entry.name), 'utf8');
  for (const match of text.matchAll(/(?<![.\w])test\(\s*['"`]([A-Z]+-\d+):/g)) tested.add(match[1]);
  if (/\b(test|it|describe)(\.describe)?\.(skip|only|todo|fixme)\b/.test(text)) problems.push(`${entry.name}: a test is skipped or singled out`);
}

for (const [id, file] of required) if (!tested.has(id)) problems.push(`${id} (${file}) has no test`);
if (problems.length) {
  console.log(problems.join('\n'));
  process.exit(1);
}
console.log(`${required.size} approved requirements, each with a test`);
