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

/** The text of each turn, without the labels for screen readers and the buttons on the page. */
async function extract(page: Page) {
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
  const context = await browser.newContext({ serviceWorkers: 'block' });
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
    await page.waitForFunction(() => [...document.querySelectorAll('share-turn-viewer response-container')].some((e) => e.textContent?.trim()), null, { timeout, polling: 250 });
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    if (!PAGE_HOSTS.has(new URL(page.url()).hostname)) throw new NoChat('The link led somewhere else');
    const found = await extract(page);
    const turns = found.map(({ asked, answered }) => ({ asked, answered })).filter((t) => t.asked || t.answered);
    if (!turns.length) throw new NoChat('The page has no chat on it');
    const inData = (await Promise.all(data)).flatMap(linksIn);
    return { turns, links: cited([...found.flatMap((f) => f.links), ...inData]) };
  } finally {
    await context.close();
  }
}

/** Tries more than once: the page sometimes does not load. */
export async function readShare(url: string, options: ReadOptions = {}): Promise<Share> {
  if (!SHARE_LINK.test(url)) throw new NoChat('That is not a Gemini share link');
  const browser = await chromium.launch();
  try {
    let tries = options.attempts ?? 3;
    for (;;) {
      try {
        return await attempt(browser, url, options.timeout ?? 12_000, options);
      } catch (error) {
        tries -= 1;
        if (tries < 1) throw new NoChat(`No chat could be read from that link (${(error as Error).message.split('\n')[0]})`);
      }
    }
  } finally {
    await browser.close();
  }
}
