// Opens a shared chat in a headless browser, signed out, and reads what was asked and answered.
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { SHARE_LINK, type Share } from '../core/share.ts';

/** Everything the share page needs. Nothing else is fetched. */
const HOSTS = new Set(['share.gemini.google', 'gemini.google.com', 'g.co', 'www.gstatic.com', 'gemini.gstatic.com']);
const PAGE_HOSTS = new Set(['share.gemini.google', 'gemini.google.com', 'g.co']);
/** Google's own furniture, which is not something a chat cites. */
const NOT_CITED = /^(?:[\w-]+\.)*(?:gstatic\.com|googleusercontent\.com|googleapis\.com|google-analytics\.com|googletagmanager\.com|schema\.org|w3\.org)$|^(?:gemini|www|accounts|support|policies|myaccount|play|ogs|lh3)\.google\.com$|^(?:g\.co|google\.com|share\.gemini\.google)$/;

export interface ReadOptions {
  attempts?: number;
  timeout?: number;
  /** Lets a test serve a saved page instead of going to the internet. */
  prepare?(context: BrowserContext): Promise<unknown>;
}

export class NoChat extends Error {}

/** The links written in a page's data, which is where a report keeps the ones it cites. */
export function linksIn(data: string): string[] {
  const plain = data.replace(/\\+u003d/g, '=').replace(/\\+u0026/g, '&').replace(/\\+\//g, '/');
  return [...plain.matchAll(/https?:\/\/[^\s"'<>\\\][)]+/g)].map((m) => m[0].replace(/[.,;]+$/, ''));
}

export function cited(links: string[]): string[] {
  return [...new Set(links)].filter((link) => {
    try {
      return !NOT_CITED.test(new URL(link).hostname);
    } catch {
      return false;
    }
  }).slice(0, 200);
}

// Gemini does not give every visit the same page. The older layout has a `share-turn-viewer` for each
// exchange with reports written out in it. The newer one has a section for each side of an exchange,
// and keeps a report closed behind a card.
const OLDER_ANSWER = 'share-turn-viewer response-container';
const NEWER_ANSWER = '[data-test-id="model-response"]';
const CARD = '[data-test-id="canvas-artifact-card"]';
/** An opened report: its own part when it is there, else the panel it scrolls in. */
const REPORT = '[data-testid="side-panel-deep-research-content"]';
const PANEL = `${REPORT}, [data-testid="artifact-panel-scrollport"]`;
/** Buttons, icon names, source chips and the like, in the newer layout. */
const NOISE = 'button, [aria-hidden="true"], [data-hide-from-message-actions], [data-testid="chat-response-action-bar"], [data-testid="user-turn-actions"]';

interface Turn {
  asked: string;
  answered: string;
  links: string[];
}

interface Report {
  title: string;
  /** Null when it would not open. */
  text: string | null;
  links: string[];
}

/** What the open panel says. Read once its words have stopped changing. */
async function panelText(page: Page, until: number): Promise<Omit<Report, 'title'> | null> {
  let before = '';
  while (Date.now() < until) {
    const found = await page.evaluate(([panels, report, noise]) => {
      // The page keeps the panel it showed before, out of sight.
      const shown = [...document.querySelectorAll<HTMLElement>(panels)].filter((e) => e.getBoundingClientRect().width > 0);
      const panel = shown.find((e) => e.matches(report)) ?? shown[0];
      if (!panel) return null;
      // Hidden and not removed: the page's own script still looks after these.
      const hide = (e: Element | null | undefined) => (e as HTMLElement | null)?.style.setProperty('display', 'none', 'important');
      panel.querySelectorAll(noise).forEach(hide);
      for (const e of panel.querySelectorAll<HTMLElement>('*')) {
        if (getComputedStyle(e).contentVisibility === 'auto') e.style.contentVisibility = 'visible';
      }
      // The list of sources at the end: its links are kept, not its words.
      const list = panel.querySelector('[data-testid^="source-card-"]')?.parentElement;
      hide(list?.previousElementSibling);
      hide(list);
      return { text: panel.innerText.trim(), links: [...panel.querySelectorAll<HTMLAnchorElement>('a[href^="http"]')].map((a) => a.href) };
    }, [PANEL, REPORT, NOISE]);
    if (found?.text && found.text === before) return found;
    before = found?.text ?? '';
    await page.waitForTimeout(400);
  }
  return null;
}

/** Opens each report in turn, in the order of their cards. */
async function openReports(page: Page, timeout: number): Promise<Report[]> {
  const cards = page.locator(CARD);
  const reports: Report[] = [];
  for (let i = 0; i < await cards.count(); i += 1) {
    const card = cards.nth(i);
    const title = (await card.locator('[data-test-id="canvas-artifact-title"]').allTextContents())[0]?.trim() || 'a report';
    const until = Date.now() + timeout;
    const viewing = async () => /Viewing$/.test(await card.getAttribute('aria-label') ?? '');
    // The cards do nothing until the page's script is listening, so ask until one says it is shown.
    let open = await viewing();
    while (!open && Date.now() < until) {
      await card.click({ timeout: 1000 }).catch(() => {});
      await page.waitForTimeout(300);
      open = await viewing();
    }
    const found = open ? await panelText(page, until) : null;
    reports.push({ title, ...(found ?? { text: null, links: [] }) });
  }
  return reports;
}

/** The turns of the newer layout, with each report under the answer whose card holds it. */
async function extractNewer(page: Page, reports: Report[]): Promise<Turn[]> {
  return page.evaluate(([opened, card, noise]) => {
    const cards = [...document.querySelectorAll(card as string)];
    const turns: Turn[] = [];
    for (const section of document.querySelectorAll<HTMLElement>('[data-test-id="user-query"], [data-test-id="model-response"]')) {
      const links = [...section.querySelectorAll<HTMLAnchorElement>('a[href^="http"]')].map((a) => a.href);
      const held = [...section.querySelectorAll(card as string)].map((c) => (opened as Report[])[cards.indexOf(c)]);
      section.querySelectorAll<HTMLElement>(noise as string).forEach((e) => e.style.setProperty('display', 'none', 'important'));
      for (const e of [section, ...section.querySelectorAll<HTMLElement>('*')]) {
        if (getComputedStyle(e).contentVisibility === 'auto') e.style.contentVisibility = 'visible';
      }
      if (section.dataset.testId === 'user-query') {
        const prompt = section.querySelector<HTMLElement>('[data-testid="user-prompt-content"]') ?? section;
        turns.push({ asked: prompt.innerText.trim(), answered: '', links });
        continue;
      }
      if (!turns.length) turns.push({ asked: '', answered: '', links: [] });
      const turn = turns[turns.length - 1];
      const written = held.map((r) => r.text ?? `[A report in this chat could not be opened: ${r.title}]`);
      turn.answered = [turn.answered, section.innerText.trim(), ...written].filter(Boolean).join('\n\n');
      turn.links.push(...links, ...held.flatMap((r) => r.links));
    }
    return turns;
  }, [reports, CARD, NOISE] as const);
}

/** The text of each turn, without the labels for screen readers and the buttons on the page. */
async function extractOlder(page: Page): Promise<Turn[]> {
  return page.$$eval('share-turn-viewer', (viewers) => viewers.map((viewer) => {
    // Gemini's own parts when they are there, and the whole side of the turn when they are not.
    const parts = (narrow: string, wide: string) => {
      const found = [...viewer.querySelectorAll<HTMLElement>(narrow)];
      return found.length ? found : [...viewer.querySelectorAll<HTMLElement>(wide)];
    };
    const words = (elements: HTMLElement[]) => elements.map((e) => e.innerText.trim()).filter(Boolean).join('\n\n');
    const buttons = new Set([...viewer.querySelectorAll<HTMLElement>('response-container button')].map((b) => b.innerText.trim()).filter(Boolean));
    return {
      asked: words(parts('user-query .query-text > :not(h5)', 'user-query')),
      answered: words(parts('response-container message-content', 'response-container')).split('\n').filter((line) => !buttons.has(line.trim())).join('\n').trim(),
      links: [...viewer.querySelectorAll<HTMLAnchorElement>('response-container a[href^="http"]')].map((a) => a.href),
    };
  }));
}

async function attempt(browser: Browser, url: string, timeout: number, options: ReadOptions): Promise<Share> {
  // The newer layout says which report is shown in words, so they have to be the ones looked for.
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'en-US' });
  try {
    await context.route('**/*', (route) => {
      const address = new URL(route.request().url());
      return address.protocol === 'https:' && HOSTS.has(address.hostname) ? route.continue() : route.abort();
    });
    // Added after the rule above, so it is asked first.
    await options.prepare?.(context);
    const page = await context.newPage();
    const data: Promise<string>[] = [];
    page.on('response', (r) => {
      if (r.url().includes('/batchexecute')) data.push(r.text().catch(() => ''));
    });
    await page.goto(url, { timeout, waitUntil: 'domcontentloaded' });
    // There, with words in it: waiting for it to be "visible" sometimes never ends.
    await page.waitForFunction((answers) => [...document.querySelectorAll(answers)].some((e) => e.textContent?.trim()), `${OLDER_ANSWER}, ${NEWER_ANSWER}`, { timeout, polling: 250 });
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    if (!PAGE_HOSTS.has(new URL(page.url()).hostname)) throw new NoChat('The link led somewhere else');
    const newer = await page.locator(NEWER_ANSWER).count() > 0;
    const reports = newer ? await openReports(page, timeout) : [];
    const found = newer ? await extractNewer(page, reports) : await extractOlder(page);
    const missing = reports.filter((r) => r.text === null).map((r) => r.title);
    const turns = found.map(({ asked, answered }) => ({ asked, answered })).filter((t) => t.asked || t.answered);
    if (!turns.length) throw new NoChat('The page has no chat on it');
    const inData = (await Promise.all(data)).flatMap(linksIn);
    return { turns, links: cited([...found.flatMap((f) => f.links), ...inData]), ...(missing.length ? { missing } : {}) };
  } finally {
    await context.close();
  }
}

/** After this long a chat with a report missing is kept as it is: the app will not wait much longer. */
const AGAIN_WITHIN_MS = 20_000;

/** Tries more than once: the page sometimes does not load. */
export async function readShare(url: string, options: ReadOptions = {}): Promise<Share> {
  if (!SHARE_LINK.test(url)) throw new NoChat('That is not a Gemini share link');
  const browser = await chromium.launch();
  try {
    let tries = options.attempts ?? 3;
    const started = Date.now();
    let partly: Share | undefined;
    for (;;) {
      try {
        const share = await attempt(browser, url, options.timeout ?? 12_000, options);
        tries -= 1;
        if (!share.missing || tries < 1 || Date.now() - started > AGAIN_WITHIN_MS) return share;
        partly = share;
      } catch (error) {
        tries -= 1;
        if (tries < 1) {
          if (partly) return partly;
          throw new NoChat(`No chat could be read from that link (${(error as Error).message.split('\n')[0]})`);
        }
      }
    }
  } finally {
    await browser.close();
  }
}
