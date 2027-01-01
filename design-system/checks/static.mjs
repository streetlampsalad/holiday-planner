// Usage: node checks/static.mjs [--scan <app source folder>]...
// Checks DS-1 to DS-8, DS-13 and DS-17 of SPEC.md. No dependencies.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve as resolvePath } from 'node:path';
import { load, read, root, resolve, hexOf, generated, iconNames } from '../scripts/tokens.mjs';
import { contrast, difference, validValue, colourLiterals, lengthLiterals, undefinedVariables, newerThanChromium68 } from './rules.mjs';

const results = [];
const check = (id, title, failures, note = '') => results.push({ id, title, failures, note });

const tokens = load();

// DS-1
const invalid = [];
for (const [name, token] of tokens) {
  try {
    if (!validValue(token.type, resolve(tokens, token.value))) invalid.push(`${name}: not a valid ${token.type ?? 'token with no type'}`);
  } catch (error) {
    invalid.push(`${name}: ${error.message}`);
  }
}
check('DS-1', 'tokens are valid', invalid, `${tokens.size} tokens`);

// DS-2
const stale = Object.entries(generated()).filter(([file, content]) => !existsSync(root + file) || read(file) !== content)
  .map(([file]) => `${file} is out of date: run node scripts/build.mjs`);
check('DS-2', 'generated files are up to date', stale);

// DS-3
const declared = new Set([...read('tokens.css').matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
declared.add('--icon');
const componentCss = read('components.css');
const modeVars = [...componentCss.matchAll(/(--mode[\w-]*)\s*:/g)].map((m) => m[1]);
modeVars.forEach((name) => declared.add(name));
const cssProblems = ['components.css', 'reference.css', 'story.css', 'looks.css'].flatMap((file) => [
  ...colourLiterals(read(file), true).map((v) => `${file}: literal colour ${v}`),
  ...lengthLiterals(read(file)).map((v) => `${file}: literal length ${v}`),
  ...undefinedVariables(read(file), declared).map((v) => `${file}: undefined variable ${v}`),
]);
check('DS-3', 'stylesheets use only tokens', cssProblems);

// DS-4 and DS-5
const pairs = JSON.parse(read('checks/pairs.json'));
const accents = ['', ...Object.keys(JSON.parse(read('tokens/tokens.json')).option).filter((k) => !k.startsWith('$'))];
const colourName = (name, accent) => (accent && name.startsWith('accent.') ? `option.${accent}.${name.slice(7)}` : `color.${name}`);
function ratios(table, minimum, accent = '') {
  const failures = [];
  let lowest = Infinity, count = 0;
  for (const [fg, backgrounds] of Object.entries(table)) {
    for (const bg of backgrounds) {
      const ratio = contrast(hexOf(tokens, colourName(fg, accent)), hexOf(tokens, colourName(bg, accent)));
      lowest = Math.min(lowest, ratio);
      count += 1;
      if (ratio < minimum) failures.push(`${accent ? `[${accent}] ` : ''}${fg} on ${bg}: ${ratio.toFixed(2)}, needs ${minimum}`);
    }
  }
  return { failures, lowest, count };
}
const text = [ratios(pairs.text, 4.5), ...accents.map((a) => ratios(pairs.accents, 4.5, a))];
check('DS-4', 'text contrast', text.flatMap((r) => r.failures),
  `${text.reduce((n, r) => n + r.count, 0)} pairs, lowest ${Math.min(...text.map((r) => r.lowest)).toFixed(2)}`);
const graphics = ratios(pairs.graphics, 3);
check('DS-5', 'non-text contrast', graphics.failures, `${graphics.count} pairs, lowest ${graphics.lowest.toFixed(2)}`);

// DS-6
const modes = Object.keys(JSON.parse(read('tokens/tokens.json')).line).filter((k) => !k.startsWith('$') && k !== 'casing');
const sharesLine = (a, b) => [a, b].sort().join() === 'bus,car';
const close = [];
let worstCvd = Infinity, worstNormal = Infinity;
for (let i = 0; i < modes.length; i += 1) {
  for (let j = i + 1; j < modes.length; j += 1) {
    if (sharesLine(modes[i], modes[j])) continue;
    const [a, b] = [modes[i], modes[j]].map((m) => hexOf(tokens, `color.mode.${m}`));
    const cvd = Math.min(difference(a, b, 'protanopia'), difference(a, b, 'deuteranopia'));
    const normal = difference(a, b);
    worstCvd = Math.min(worstCvd, cvd);
    worstNormal = Math.min(worstNormal, normal);
    if (cvd < 8 || normal < 15) close.push(`${modes[i]} and ${modes[j]}: ${cvd.toFixed(1)} colour blind, ${normal.toFixed(1)} normal`);
  }
}
check('DS-6', 'mode colours stay apart', close, `worst ${worstCvd.toFixed(1)} colour blind (needs 8), ${worstNormal.toFixed(1)} normal (needs 15)`);

// DS-7
const source = JSON.parse(read('tokens/tokens.json')).line;
const icons = new Set(iconNames());
const seenIcons = new Map(), seenLines = new Map();
const same = [];
for (const mode of modes) {
  const icon = source[mode].$extensions?.['app.holiday-planner']?.icon;
  if (!icons.has(icon)) same.push(`${mode}: no icon file for "${icon}"`);
  else if (seenIcons.has(icon)) same.push(`${mode} and ${seenIcons.get(icon)} share an icon`);
  seenIcons.set(icon, mode);
  const style = JSON.stringify(resolve(tokens, tokens.get(`line.${mode}.style`).value));
  const other = seenLines.get(style);
  if (other && !sharesLine(mode, other)) same.push(`${mode} and ${other} share a line pattern`);
  seenLines.set(style, mode);
}
check('DS-7', 'every mode is distinct', same, `${modes.length} modes`);

// DS-8
const inventory = read('SPEC.md').split('## Element inventory')[1].split('\n## ')[0].match(/`([\w-]+)`/g).map((s) => s.slice(1, -1));
const page = read('reference.html') + read('example/reference.js');
check('DS-8', 'every element is on the reference page', inventory.filter((name) => !page.includes(`data-element="${name}"`)).map((n) => `missing ${n}`),
  `${inventory.length} elements`);

// DS-18
const styles = [...tokens].filter(([, t]) => t.type === 'typography').map(([name, t]) => [name, resolve(tokens, t.value)]);
const family = resolve(tokens, tokens.get('font.family.sans').value)[0];
const type = styles.flatMap(([name, v]) => [
  ...(v.fontFamily[0] === family ? [] : [`${name} is not set in ${family}`]),
  ...(v.fontSize.value >= 12 ? [] : [`${name} is smaller than 12px`]),
  ...(name !== 'text.body' || v.fontSize.value >= 15 ? [] : [`${name} is smaller than 15px`]),
]);
const faces = [...read('fonts.css').matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1]);
type.push(...faces.filter((f) => !f.includes('-opsz-') || !existsSync(root + f)).map((f) => `${f} is not a bundled optical size font`));
check('DS-18', 'one type family, readable sizes', faces.length ? type : ['fonts.css names no font'], `${styles.length} styles`);

// DS-17
check('DS-17', 'presentation screens run on Chromium 68', ['story.css', 'looks.css'].flatMap((file) => newerThanChromium68(read(file)).map((v) => `${file}: ${v}`)));

// DS-22
const sets = Object.keys(JSON.parse(read('tokens/tokens.json')).color.story).filter((k) => !k.startsWith('$') && k !== 'map-ink');
const roles = ['page', 'panel', 'text', 'muted', 'accent', 'accent-2'];
const unfit = sets.flatMap((set) => {
  const absent = roles.filter((role) => !tokens.has(`color.story.${set}.${role}`)).map((role) => `${set} has no ${role}`);
  const unpaired = roles.slice(2).filter((role) => !pairs.text[`story.${set}.${role}`]).map((role) => `${set}.${role} is not in pairs.json`);
  // Against black, a contrast of 5 is a relative luminance of 0.2.
  const light = !absent.length && contrast(hexOf(tokens, `color.story.${set}.page`), '#000000') > 5 ? [`${set}.page is too light`] : [];
  return [...absent, ...unpaired, ...light];
});
check('DS-22', 'colour sets for presentations', unfit, `${sets.length} sets`);

// DS-13
const SKIP = new Set(['node_modules', '.git', 'dist', 'build']);
// In this folder, the token files hold the colours, and the generator and tests spell them out.
const OWN = new Set(['tokens', 'tokens.css', 'tokens.js', 'icons.css', 'checks', 'scripts']);
const SOURCE = /\.(css|scss|html|js|mjs|jsx|ts|tsx|vue|svelte|svg)$/;
function* sources(dir, own) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name) || (own && OWN.has(entry.name))) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* sources(path, own);
    else if (SOURCE.test(entry.name)) yield path;
  }
}
const args = process.argv.slice(2);
const scans = args.flatMap((a, i) => (a === '--scan' && args[i + 1] ? [resolvePath(args[i + 1])] : []));
const literals = [];
let scanned = 0;
for (const [dir, own] of [[root, true], ...scans.map((d) => [d, false])]) {
  for (const path of sources(dir, own)) {
    scanned += 1;
    const found = colourLiterals(readFileSync(path, 'utf8'), /\.s?css$/.test(path));
    if (found.length) literals.push(`${path}: ${[...new Set(found)].join(' ')}`);
  }
}
check('DS-13', 'no colours outside the token files', literals, `${scanned} files`);

for (const { id, title, failures, note } of results) {
  console.log(`${failures.length ? 'FAIL' : 'pass'}  ${id.padEnd(5)} ${title}${note ? ` (${note})` : ''}`);
  for (const failure of failures) console.log(`        ${failure}`);
}
process.exitCode = results.some((r) => r.failures.length) ? 1 : 0;
