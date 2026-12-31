/* eslint-disable @typescript-eslint/no-explicit-any */
// A real server on a spare port with its own empty database (PLAT-4).
import type { AddressInfo } from 'node:net';
import { expect } from 'vitest';
import { createApp } from '../../src/server/app.ts';
import type { ShareReader } from '../../src/server/share.ts';
import type { Net } from '../../src/server/sources.ts';
import type { RateSource } from '../../src/server/rates.ts';
import { Store } from '../../src/server/store.ts';

export async function startApp(readShare: ShareReader = () => Promise.reject(new Error('No reader in this test')), extra: { rates?: RateSource; store?: Store; net?: Net } = {}) {
  const store = extra.store ?? new Store(':memory:');
  const server = createApp(store, { basemapStyleUrl: 'outline', readShare, rates: extra.rates, net: extra.net ?? (() => Promise.reject(new Error('No network in this test'))) });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const get = async (path: string): Promise<any> => {
    const res = await fetch(url + path);
    return res.json();
  };
  const post = async (action: string, input: unknown, extra: object = {}) => {
    const res = await fetch(`${url}/api/actions/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ input, ...extra }) });
    return { status: res.status, body: (await res.json()) as any };
  };
  const act = async (action: string, input: unknown, extra: object = {}) => {
    const { status, body } = await post(action, input, extra);
    expect(body.error).toBeUndefined();
    expect(status).toBe(200);
    return body;
  };
  const trip = (id: string) => get(`/api/trips/${id}`);
  const option = async (id: string, label = 'A') => (await trip(id)).options.find((o: any) => o.label === label);
  /** A draft action against the draft as it is now. */
  const edit = async (id: string, action: string, input: object = {}, extra: object = {}, label = 'A') =>
    act(action, { trip: id, option: label, revision: (await option(id, label)).revision, ...input }, extra);
  const load = async (data: unknown): Promise<string> => (await act('trip.create', { data })).trip;
  const close = () => new Promise<void>((done) => {
    server.closeAllConnections();
    server.close(() => done());
  });
  return { url, store, server, get, post, act, trip, option, edit, load, close };
}
export type App = Awaited<ReturnType<typeof startApp>>;
