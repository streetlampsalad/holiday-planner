// Usage: node scripts/build.mjs
import { writeFileSync } from 'node:fs';
import { generated, root } from './tokens.mjs';

for (const [file, content] of Object.entries(generated())) {
  writeFileSync(root + file, content);
  console.log(`wrote ${file}`);
}
