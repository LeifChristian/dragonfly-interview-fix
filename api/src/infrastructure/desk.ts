import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { advanceOne, type AdvanceResult } from '../application/assignmentService.js';
import type { Clock } from '../application/clock.js';
import type { Assignment } from '../domain/assignment.js';
import type { Game } from '../domain/game.js';
import type { readSeed } from './seed.js';

type Seed = Awaited<ReturnType<typeof readSeed>>;

// A season fits in memory. Keep small, versioned-by-transaction JSON snapshots
// so the existing dashboard and fill-rate readers share the same domain types.
export class Desk {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS snapshots (name TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS outbox (
        id TEXT PRIMARY KEY, payload TEXT NOT NULL, delivered INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS mock_receipts (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
    `);
  }

  private write<T>(action: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  private get<T>(name: string, fallback: T): T {
    const row = this.db.prepare('SELECT data FROM snapshots WHERE name=?').get(name);
    return row ? JSON.parse(String(row.data)) : fallback;
  }

  private put(name: string, data: unknown) {
    this.db.prepare('INSERT OR REPLACE INTO snapshots VALUES (?,?)').run(name, JSON.stringify(data));
  }

  get initialized() { return !!this.directory; }
  get directory() { return this.get<Omit<Seed, 'games' | 'assignments'> | null>('directory', null); }
  get assignments() { return this.get<Assignment[]>('assignments', []); }
  get games() { return this.get<Game[]>('games', []); }

  initialize(seed: Seed) {
    this.write(() => {
      if (this.initialized) return;
      const { games, assignments, ...directory } = seed;
      this.put('directory', directory);
      this.put('games', games);
      this.put('assignments', assignments);
    });
  }

  advance(id: string, clock: Clock, expected?: string): AdvanceResult {
    return this.write(() => {
      const assignments = this.assignments;
      const result = advanceOne(id, assignments, this.games, clock, expected);
      if (result === 'Advanced') {
        const a = assignments.find(item => item.id === id)!;
        const payload = { assignmentId: id, officialId: a.officialId, gameId: a.gameId,
          ...a.statusHistory.at(-1) };
        this.put('assignments', assignments);
        this.db.prepare('INSERT INTO outbox(id,payload) VALUES (?,?)')
          .run(randomUUID(), JSON.stringify(payload));
      }
      return result;
    });
  }

  // Separate commits deliberately model losing the acknowledgement after delivery.
  deliver() {
    const pending = this.db.prepare('SELECT id,payload FROM outbox WHERE delivered=0 ORDER BY rowid');
    for (const { id, payload } of pending.all()) {
      this.db.prepare('INSERT INTO mock_receipts VALUES (?,?) ON CONFLICT(id) DO NOTHING')
        .run(id!, payload!);
      this.db.prepare('UPDATE outbox SET delivered=1 WHERE id=?').run(id!);
    }
  }

  close() { this.db.close(); }
}
