// Usage: node checks/page.mjs [--screenshots]
// Checks DS-8 to DS-12 of SPEC.md in a real browser, on reference.html opened from disk.
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';

const root = new URL('..', import.meta.url);
const url = new URL('reference.html', root).href;
const inventory = readFileSync(new URL('SPEC.md', root), 'utf8').split('## Element inventory')[1].split('\n## ')[0]
  .match(/`([\w-]+)`/g).map((s) => s.slice(1, -1));
const viewports = [{ width: 1280, height: 800 }, { width: 1920, height: 1080 }];
const accents = ['', 'ocean', 'pine'];
const failures = { 'DS-8': [], 'DS-9': [], 'DS-10': [], 'DS-11': [], 'DS-12': [], 'DS-16': [], 'DS-19': [], 'DS-20': [], 'DS-21': [] };
const titles = {
  'DS-8': 'every element is rendered',
  'DS-9': 'page loads cleanly at both sizes',
  'DS-10': 'no axe-core violations',
  'DS-11': 'keyboard focus is visible',
  'DS-12': 'controls are at least 32 by 32 px',
  'DS-19': 'icon buttons are quiet at rest',
  'DS-20': 'photos and placeholders fill the same frames',
  'DS-21': 'highlights are starred and said, and fill their screen',
  'DS-16': 'map stop labels are place names only',
};
const screenshots = process.argv.includes('--screenshots');

const browser = await chromium.launch();
try {
  for (const viewport of viewports) {
    const size = `${viewport.width}x${viewport.height}`;
    const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const fail = (message) => failures['DS-9'].push(`${size}: ${message}`);
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) fail(`console ${m.text()}`); });
    page.on('pageerror', (error) => fail(error.message));
    page.on('requestfailed', (request) => fail(`failed request ${request.url()}`));
    await context.route('**/*', (route) => {
      if (route.request().url().startsWith(root.href)) return route.continue();
      fail(`outside request ${route.request().url()}`);
      return route.abort();
    });
    page.on('request', (request) => {
      if (!/^(file|data):/.test(request.url())) fail(`outside request ${request.url()}`);
    });
    await page.goto(url);
    await page.evaluate(() => document.fonts.ready);

    // DS-9
    const layout = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      font: [...document.fonts].some((f) => f.family.replaceAll('"', '') === 'Inter' && f.status === 'loaded'),
    }));
    if (layout.overflow > 0) fail(`scrolls sideways by ${layout.overflow}px`);
    if (!layout.font) fail('the bundled font did not load');

    // DS-8
    for (const name of inventory) {
      if (!(await page.locator(`[data-element="${name}"]`).first().isVisible())) failures['DS-8'].push(`${size}: ${name} is not visible`);
    }

    // DS-16
    const names = await page.locator('.hp-stop__name').allTextContents();
    const labels = await page.locator('[data-element="map-pin"] .hp-map-label__name').allTextContents();
    if (labels.length !== names.length) failures['DS-16'].push(`${size}: ${labels.length} map labels for ${names.length} stops`);
    failures['DS-16'].push(...labels.filter((label) => !names.includes(label)).map((label) => `${size}: "${label}" is more than a place name`));

    if (screenshots) {
      mkdirSync(new URL('checks/screenshots/', root), { recursive: true });
      const out = (name) => fileURLToPath(new URL(`checks/screenshots/${name}-${size}.png`, root));
      await page.screenshot({ path: out('reference'), fullPage: true });
      await page.locator('.hp-app').screenshot({ path: out('example') });
    }

    // DS-19: at rest, an icon button is only its icon.
    failures['DS-19'].push(...await page.$$eval('.hp-icon-button', (all, at) => all.filter((b) => {
      const style = getComputedStyle(b);
      const clear = (colour) => colour === 'transparent' || colour.endsWith(', 0)');
      return !clear(style.borderTopColor) || !clear(style.backgroundColor);
    }).map((b) => `${at}: "${b.getAttribute('aria-label')}" has a border or fill`), size));

    // DS-20
    failures['DS-20'].push(...await page.$$eval('.hp-thumb, .hp-banner, .hp-photo-choice', (all, at) => {
      const sizes = {};
      return all.flatMap((frame) => {
        const box = frame.getBoundingClientRect();
        const kind = frame.className;
        const image = frame.querySelector('img');
        const problems = [];
        if (kind.startsWith('hp-thumb')) {
          sizes[kind] ??= [box.width, box.height];
          if (Math.abs(sizes[kind][0] - box.width) > 0.5 || Math.abs(sizes[kind][1] - box.height) > 0.5) problems.push(`${at}: "${kind}" has two sizes`);
        }
        if (image) {
          const inner = image.getBoundingClientRect();
          if (!image.naturalWidth || Math.abs(inner.width - box.width) > 0.5 || Math.abs(inner.height - box.height) > 0.5) problems.push(`${at}: a photo does not fill its "${kind}"`);
          if (getComputedStyle(image).objectFit !== 'cover') problems.push(`${at}: a photo is stretched in "${kind}"`);
        }
        return problems;
      });
    }, size));

    // DS-21: a star is never alone, and on a highlight screen the words are on a solid card.
    failures['DS-21'].push(...await page.$$eval('.hp-highlight', (all, at) => all.flatMap((screen) => {
      const box = screen.getBoundingClientRect();
      const photo = screen.querySelector('.hp-highlight__photo').getBoundingClientRect();
      const card = screen.querySelector('.hp-highlight__card');
      const kicker = card.querySelector('.hp-highlight__kicker');
      const problems = [];
      if (['left', 'top', 'right', 'bottom'].some((side) => Math.abs(photo[side] - box[side]) > 0.5)) problems.push(`${at}: a highlight's photo does not fill its screen`);
      const background = getComputedStyle(card).backgroundColor;
      if (background === 'transparent' || background.endsWith(', 0)')) problems.push(`${at}: a highlight's words are not on a card`);
      if (!kicker?.querySelector('.hp-icon--star-filled') || !kicker.textContent.trim()) problems.push(`${at}: a highlight is not marked by a star and words`);
      return problems;
    }), size));
    failures['DS-21'].push(...await page.$$eval('.hp-icon--star, .hp-icon--star-filled', (all, at) => all
      .filter((star) => !star.closest('[aria-label]') && !star.parentElement.textContent.trim())
      .map(() => `${at}: a star with neither words nor a name`), size));

    // DS-12: a checkbox is clicked through its label.
    const small = await page.$$eval('button, input, select, textarea', (controls) => controls.map((control) => {
      const target = control.type === 'checkbox' ? control.closest('label') ?? control : control;
      const box = target.getBoundingClientRect();
      return { name: control.getAttribute('aria-label') || target.textContent.trim() || control.tagName, width: box.width, height: box.height };
    }).filter((c) => c.width < 32 || c.height < 32));
    failures['DS-12'].push(...small.map((c) => `${size}: "${c.name}" is ${c.width.toFixed(0)} by ${c.height.toFixed(0)}`));

    // DS-11
    const expected = await page.$$eval('button:not(:disabled), input:not(:disabled), select, textarea, a[href]', (all) => all.length);
    const focusColour = await page.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('i'));
      probe.style.color = 'var(--color-focus)';
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    });
    await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
    let reached = 0;
    for (let i = 0; i < expected; i += 1) {
      await page.keyboard.press('Tab');
      const focus = await page.evaluate(() => {
        const element = document.activeElement;
        const style = getComputedStyle(element);
        return {
          name: element.getAttribute('aria-label') || element.textContent.trim() || element.tagName,
          body: element === document.body,
          style: style.outlineStyle, width: parseFloat(style.outlineWidth), colour: style.outlineColor,
        };
      });
      if (focus.body) break;
      reached += 1;
      if (focus.style === 'none' || focus.width < 2 || focus.colour !== focusColour) failures['DS-11'].push(`${size}: no focus ring on "${focus.name}"`);
    }
    if (reached < expected) failures['DS-11'].push(`${size}: Tab reached ${reached} of ${expected} controls`);

    // DS-10, for every accent option.
    for (const accent of accents) {
      await page.evaluate((a) => { document.activeElement?.blur(); document.documentElement.dataset.accent = a; }, accent);
      // No preload: axe would fetch stylesheets by XHR, which a page opened from disk may not do.
      const { violations } = await new AxeBuilder({ page }).options({ preload: false }).analyze();
      failures['DS-10'].push(...violations.map((v) => `${size} ${accent || 'ink'}: ${v.id} (${v.nodes.length}) ${v.nodes[0].target.join(' ')}`));
    }
    await context.close();
  }
} finally {
  await browser.close();
}

for (const [id, list] of Object.entries(failures)) {
  console.log(`${list.length ? 'FAIL' : 'pass'}  ${id.padEnd(5)} ${titles[id]}`);
  for (const failure of new Set(list)) console.log(`        ${failure}`);
}
process.exitCode = Object.values(failures).some((list) => list.length) ? 1 : 0;
