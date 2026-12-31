// One SQLite file holds every trip as a document. Each action is one transaction.
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Trip } from '../core/types.ts';

export class Store {
  private db: DatabaseSync;

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec('CREATE TABLE IF NOT EXISTS trips (id TEXT PRIMARY KEY, data TEXT NOT NULL) STRICT');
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
