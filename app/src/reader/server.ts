// The reader's own small service. It runs in a container with no trip data and no published port.
import { createServer } from 'node:http';
import { SHARE_LINK, type Share } from '../core/share.ts';
import { readShare } from './read.ts';

export function createReader(read: (url: string) => Promise<Share> = readShare) {
  return createServer((req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    void (async () => {
      try {
        if (req.method === 'GET' && req.url === '/health') return send(200, { ok: true });
        if (req.method !== 'POST' || req.url !== '/read' || !req.headers['content-type']?.startsWith('application/json')) return send(404, { error: 'Not found' });
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 10_000) return send(413, { error: 'Too large' });
        }
        const { url } = JSON.parse(body) as { url?: unknown };
        if (typeof url !== 'string' || !SHARE_LINK.test(url)) return send(400, { error: 'That is not a Gemini share link' });
        send(200, await read(url));
      } catch (error) {
        send(502, { error: (error as Error).message.split('\n')[0] });
      }
    })();
  });
}
