// The recorder's own small service. Like the reader, it has no volume and no published port: the app
// gives it the address of a page, and gets a video back.
import { createServer } from 'node:http';
import type { Job, Video } from './record.ts';

export function createRecorderServer(record: (job: Job) => Promise<Video>) {
  return createServer((req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    void (async () => {
      try {
        if (req.method === 'GET' && req.url === '/health') return send(200, { ok: true });
        if (req.method !== 'POST' || req.url !== '/record' || !req.headers['content-type']?.startsWith('application/json')) return send(404, { error: 'Not found' });
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 10_000) return send(413, { error: 'Too large' });
        }
        const job = JSON.parse(body) as Partial<Job>;
        if (typeof job.url !== 'string' || !job.url.startsWith('http://') || typeof job.stamp !== 'string' || !Number.isInteger(job.screen) || !Number.isInteger(job.step)) return send(400, { error: 'Say which step of which page' });
        // The two sizes go one after the other, and the header says where the second starts.
        const { video, hd } = await record(job as Job);
        res.writeHead(200, { 'content-type': 'video/mp4', 'content-length': video.length + (hd?.length ?? 0), ...(hd ? { 'x-hd-length': hd.length } : {}) });
        res.write(video);
        res.end(hd);
      } catch (error) {
        send(502, { error: (error as Error).message.split('\n')[0] });
      }
    })();
  });
}
