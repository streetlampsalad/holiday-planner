// Serves the test page to the TV, and nothing else. A request needs the random code in its address.
import { createServer } from 'node:http';
import { testPage } from './page.ts';

export interface PageReport {
  width: number;
  height: number;
  ratio: number;
  agent: string;
}

/** What the TV sent is printed, so keep only plain text of a sensible length. */
const plain = (value: unknown) => String(value).replace(/[^\x20-\x7e]/g, '').slice(0, 300);

export function testPageServer(code: string, everyMs: number, onReport: (report: PageReport) => void) {
  return createServer((req, res) => {
    const path = (req.url ?? '').split('?')[0];
    if (req.method === 'GET' && path === `/t/${code}`) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(testPage(everyMs));
    }
    if (req.method !== 'POST' || path !== `/t/${code}/report`) return res.writeHead(404).end();
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 2000) req.destroy();
    });
    req.on('end', () => {
      try {
        const sent = JSON.parse(body);
        onReport({ width: Number(sent.width), height: Number(sent.height), ratio: Number(sent.ratio), agent: plain(sent.agent) });
        res.writeHead(204).end();
      } catch {
        res.writeHead(400).end();
      }
    });
  });
}
