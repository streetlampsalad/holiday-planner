// One SQLite file holds every trip as a document. Each action is one transaction.
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { RateTable } from '../core/money.ts';
import type { Trip } from '../core/types.ts';
import type { Kept } from './actions/removed.ts';

/** A trip kept before activities had photos has none. */
const read = (data: unknown): Trip => ({ activity_photos: [], ...(JSON.parse(data as string) as Omit<Trip, 'activity_photos'>) });

export class Store {
  private db: DatabaseSync;

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec('CREATE TABLE IF NOT EXISTS trips (id TEXT PRIMARY KEY, data TEXT NOT NULL) STRICT');
    this.db.exec('CREATE TABLE IF NOT EXISTS exchange_rates (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL) STRICT');
    this.db.exec('CREATE TABLE IF NOT EXISTS kept (id TEXT PRIMARY KEY, trip TEXT NOT NULL, data TEXT NOT NULL) STRICT');
    this.db.exec('CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT');
    this.db.exec('CREATE TABLE IF NOT EXISTS images (id TEXT PRIMARY KEY, bytes BLOB NOT NULL) STRICT');
    this.db.exec('CREATE TABLE IF NOT EXISTS clips (id TEXT PRIMARY KEY, bytes BLOB NOT NULL) STRICT');
    this.db.exec('CREATE TABLE IF NOT EXISTS photo_looks (key TEXT PRIMARY KEY, at INTEGER NOT NULL) STRICT');
  }

  /** Pictures are kept once each, outside the trip, so that reading and changing a trip stays quick. */
  keepImages(trip: Trip): void {
    for (const { photo } of [...trip.places, ...trip.activity_photos]) {
      if (!photo?.data_base64) continue;
      photo.image = this.addImage(Buffer.from(photo.data_base64, 'base64'));
      delete photo.data_base64;
    }
  }

  /** Keeps a picture and gives its id. */
  addImage(bytes: Buffer): string {
    const id = createHash('sha256').update(bytes).digest('hex').slice(0, 32);
    this.db.prepare('INSERT OR IGNORE INTO images (id, bytes) VALUES (?, ?)').run(id, bytes);
    return id;
  }

  image(id: string): Buffer | undefined {
    const row = this.db.prepare('SELECT bytes FROM images WHERE id = ?').get(id);
    return row ? Buffer.from(row.bytes as Uint8Array) : undefined;
  }

  /** Keeps a highlight's video and gives its id (specs/0016). */
  addClip(bytes: Buffer): string {
    const id = createHash('sha256').update(bytes).digest('hex').slice(0, 32);
    this.db.prepare('INSERT OR IGNORE INTO clips (id, bytes) VALUES (?, ?)').run(id, bytes);
    return id;
  }

  clip(id: string): Buffer | undefined {
    const row = this.db.prepare('SELECT bytes FROM clips WHERE id = ?').get(id);
    return row ? Buffer.from(row.bytes as Uint8Array) : undefined;
  }

  /** Drops the videos that no trip, and nothing that can be put back, still names. */
  sweepClips(): void {
    this.db.exec("DELETE FROM clips WHERE NOT EXISTS (SELECT 1 FROM trips WHERE instr(trips.data, clips.id)) AND NOT EXISTS (SELECT 1 FROM kept WHERE instr(kept.data, clips.id))");
  }

  /** When a photo was last looked for, so that what has none is not looked up again and again. */
  photoLook(key: string): number | undefined {
    return this.db.prepare('SELECT at FROM photo_looks WHERE key = ?').get(key)?.at as number | undefined;
  }

  setPhotoLook(key: string, at: number): void {
    this.db.prepare('INSERT INTO photo_looks (key, at) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET at = excluded.at').run(key, at);
  }

  all(): Trip[] {
    return this.db.prepare('SELECT data FROM trips ORDER BY rowid').all().map((row) => read(row.data));
  }

  get(id: string): Trip | undefined {
    const row = this.db.prepare('SELECT data FROM trips WHERE id = ?').get(id);
    return row ? read(row.data) : undefined;
  }

  put(trip: Trip): void {
    this.keepImages(trip);
    this.db.prepare('INSERT INTO trips (id, data) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data').run(trip.id, JSON.stringify(trip));
  }

  delete(id: string): void {
    this.db.prepare('DELETE FROM trips WHERE id = ?').run(id);
  }

  /** The last exchange rates the app got, kept for when it is offline (FX-4). */
  rates(): RateTable | null {
    const row = this.db.prepare('SELECT data FROM exchange_rates').get();
    return row ? (JSON.parse(row.data as string) as RateTable) : null;
  }

  putRates(table: RateTable): void {
    this.db.prepare('INSERT INTO exchange_rates (id, data) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data').run(JSON.stringify(table));
  }

  /** What an assistant removed or replaced, newest first (specs/0007, AI-11). */
  allKept(): Kept[] {
    return this.db.prepare('SELECT data FROM kept ORDER BY rowid DESC').all().map((row) => JSON.parse(row.data as string) as Kept);
  }

  getKept(id: string): Kept | undefined {
    const row = this.db.prepare('SELECT data FROM kept WHERE id = ?').get(id);
    return row ? (JSON.parse(row.data as string) as Kept) : undefined;
  }

  keep(kept: Kept): void {
    this.db.prepare('INSERT INTO kept (id, trip, data) VALUES (?, ?, ?)').run(kept.id, kept.trip, JSON.stringify(kept));
  }

  dropKept(id: string): void {
    this.db.prepare('DELETE FROM kept WHERE id = ?').run(id);
  }

  /** Nothing of a trip the person deleted is kept. */
  forget(trip: string): void {
    this.db.prepare('DELETE FROM kept WHERE trip = ?').run(trip);
  }

  /** Something the app keeps for itself, which is no part of a trip and is not exported. */
  setting(name: string): string | undefined {
    return this.db.prepare('SELECT value FROM settings WHERE name = ?').get(name)?.value as string | undefined;
  }

  setSetting(name: string, value: string): void {
    this.db.prepare('INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value').run(name, value);
  }

  transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }
}
