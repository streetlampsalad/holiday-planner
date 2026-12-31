// One SQLite file holds every trip as a document. Each action is one transaction.
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { RateTable } from '../core/money.ts';
import type { Trip } from '../core/types.ts';
import type { Kept } from './actions/removed.ts';

export class Store {
  private db: DatabaseSync;

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec('CREATE TABLE IF NOT EXISTS trips (id TEXT PRIMARY KEY, data TEXT NOT NULL) STRICT');
    this.db.exec('CREATE TABLE IF NOT EXISTS exchange_rates (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL) STRICT');
    this.db.exec('CREATE TABLE IF NOT EXISTS kept (id TEXT PRIMARY KEY, trip TEXT NOT NULL, data TEXT NOT NULL) STRICT');
    this.db.exec('CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT');
  }

  all(): Trip[] {
    return this.db.prepare('SELECT data FROM trips ORDER BY rowid').all().map((row) => JSON.parse(row.data as string) as Trip);
  }

  get(id: string): Trip | undefined {
    const row = this.db.prepare('SELECT data FROM trips WHERE id = ?').get(id);
    return row ? (JSON.parse(row.data as string) as Trip) : undefined;
  }

  put(trip: Trip): void {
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
