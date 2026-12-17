import { afterEach, beforeEach, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Game } from '../domain/game.js';
import type { Stage } from '../domain/stage.js';
import { readSeed } from '../infrastructure/seed.js';

const clock = { now: () => new Date('2026-09-16T12:00:00Z') };
let app: Awaited<ReturnType<typeof buildApp>>;
const seed = await readSeed();
let dir: string;
let path: string;
const game = (id: string, hours: number): Game => ({
  id, startsAt: new Date(+clock.now() + hours * 3600000).toISOString(),
  crewSize: 1, positions: ['R'], orgId: 'org', sport: 'Football',
  level: 'JV', seasonYear: 2026, homeSchoolId: 'h', awaySchoolId: 'a',
});
const event = (stage: Stage, changedAt = '2026-09-15T00:00:00Z') =>
  ({ stage, changedAt, changedBy: 'test' });
const offer = (id: string) => ({
  id, gameId: id, officialId: 'ref', position: 'R', feeCents: 100,
  statusHistory: [event('Offered')],
});

async function open(games = [game('a', 1), game('b', 3.99)], assignments = [offer('a'), offer('b')]) {
  return buildApp({ path, clock, seed: { ...seed, games, assignments } });
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'desk-'));
  path = join(dir, 'desk.sqlite');
});
afterEach(async () => {
  await app?.server.close();
  rmSync(dir, { recursive: true, force: true });
});

it('loads the real schedule with Worked events', async () => {
  app = await buildApp({ clock });
  expect(app.desk.games.length).toBeGreaterThan(0);
  expect(app.desk.assignments.some(a => a.statusHistory.some(e => e.stage === 'Worked'))).toBe(true);
});

const advance = (id: string, payload?: object) =>
  app.server.inject({ method: 'POST', url: '/api/assignments/' + id + '/advance', payload });

it('rejects backward requests and stops at Paid without appending events', async () => {
  app = await open();
  expect((await advance('missing')).statusCode).toBe(404);
  expect((await advance('a')).statusCode).toBe(204);
  expect((await advance('a', { stage: 'Offered' })).statusCode).toBe(400);
  expect((await advance('b')).statusCode).toBe(409);
  for (const stage of ['Confirmed', 'Worked', 'Paid']) {
    expect((await advance('a')).statusCode).toBe(204);
    expect(app.desk.assignments.find(a => a.id === 'a')?.statusHistory.at(-1)?.stage).toBe(stage);
  }
  expect((await advance('a')).statusCode).toBe(400);
  expect(app.desk.assignments.find(a => a.id === 'a')?.statusHistory).toHaveLength(5);
  expect((await app.server.inject('/api/dashboard')).json().openByStage)
    .toEqual({ Offered: 1, Accepted: 0, Confirmed: 0, Worked: 0 });
});

it('serializes concurrent overlapping commitments', async () => {
  app = await open();
  const second = await open();
  try {
    const results = await Promise.all([advance('a'),
      second.server.inject({ method: 'POST', url: '/api/assignments/b/advance' })]);
    expect(results.map(r => r.statusCode).sort()).toEqual([204, 409]);
    expect(second.desk.assignments.filter(a => a.statusHistory.length === 2)).toHaveLength(1);
  } finally {
    await second.server.close();
  }
});

it('permits exactly three hours between games', async () => {
  app = await open([game('a', 1), game('b', 4)]);
  expect((await advance('b')).statusCode).toBe(204);
  expect((await advance('a')).statusCode).toBe(204);
});

it('counts only unstaffed games starting in the next 168 hours', async () => {
  app = await open([game('a', 0), game('b', 167), game('past', -1), game('end', 168)]);
  const short = async () => (await app.server.inject('/api/dashboard')).json().gamesShortOfCrew;
  expect(await short()).toBe(2);
  await advance('a');
  expect(await short()).toBe(1);
});

it('uses UTC dates, includes idle days and ignores future events', async () => {
  const a = offer('a');
  a.statusHistory = [event('Offered', '2026-09-02T23:59:59Z'),
    event('Accepted', '2026-09-02T20:00:00-04:00'), event('Confirmed')];
  const b = offer('b');
  b.statusHistory.push(event('Accepted', '2026-09-16T12:00:01Z'));
  app = await open(undefined, [a, b, offer('c')]);
  const rate = (await app.server.inject('/api/fill-rate')).json();
  expect(rate.daily).toHaveLength(14);
  expect(rate.daily[0]).toEqual({ day: '2026-09-03', accepted: 1 });
  expect(rate.daily.at(-1)).toEqual({ day: '2026-09-16', accepted: 0 });
  expect(rate).toMatchObject({ acceptedPerDay: 0.07, offeredPerDay: 0.14, keepingUp: false });
});

it('rolls back history if the outbox insert fails', async () => {
  app = await open();
  const db = new DatabaseSync(path);
  try {
    db.exec("CREATE TRIGGER fail BEFORE INSERT ON outbox BEGIN SELECT RAISE(ABORT,'fail'); END");
    expect((await advance('a')).statusCode).toBe(500);
    expect(app.desk.assignments[0]?.statusHistory).toHaveLength(1);
    expect(db.prepare('SELECT * FROM outbox').all()).toHaveLength(0);
  } finally {
    db.close();
  }
});

it.each(['INSERT ON mock_receipts', 'UPDATE ON outbox'])(
  'recovers after interrupted %s without duplicate effects', async failure => {
    app = await open();
    const db = new DatabaseSync(path);
    try {
      db.exec("CREATE TRIGGER fail BEFORE " + failure + " BEGIN SELECT RAISE(ABORT,'fail'); END");
      expect((await advance('a')).statusCode).toBe(204);
      const pending = db.prepare('SELECT id,payload FROM outbox WHERE delivered=0').get();
      expect(pending).toBeDefined();
      expect(db.prepare('SELECT * FROM mock_receipts').all())
        .toHaveLength(failure.startsWith('INSERT') ? 0 : 1);
      await app.server.close();
      db.exec('DROP TRIGGER fail');
      app = await open();
      expect(app.desk.assignments[0]?.statusHistory).toHaveLength(2);
      expect(db.prepare('SELECT id,payload FROM mock_receipts').all()).toEqual([pending]);
      expect(db.prepare('SELECT * FROM outbox WHERE delivered=0').all()).toHaveLength(0);
      const stale = await app.server.inject({ method: 'POST', url: '/api/assignments/a/advance',
        headers: { 'x-expected-stage': 'Offered' } });
      expect(stale.statusCode).toBe(409);
      expect(db.prepare('SELECT * FROM outbox').all()).toHaveLength(1);
    } finally {
      db.close();
    }
  });

it('moves all demo timestamps together once and keeps edits across restarts', async () => {
  const now = new Date('2031-01-02T12:00:00Z');
  app = await buildApp({ path, clock: { now: () => now } });
  expect(app.desk.directory?.generatedOn).toBe('2031-01-02');
  expect(app.desk.directory?.seasonYear).toBe(2031);
  const games = app.desk.games;
  const delta = Date.parse(games[0]!.startsAt) - Date.parse(seed.games[0]!.startsAt);
  expect(delta % 86400000).toBe(0);
  games.forEach((g, i) => {
    expect(Date.parse(g.startsAt) - Date.parse(seed.games[i]!.startsAt)).toBe(delta);
  });
  app.desk.assignments.forEach((a, i) => a.statusHistory.forEach((e, j) => {
    expect(Date.parse(e.changedAt) - Date.parse(seed.assignments[i]!.statusHistory[j]!.changedAt)).toBe(delta);
    expect(Date.parse(e.changedAt)).toBeLessThan(+now);
  }));
  const dashboard = (await app.server.inject('/api/dashboard')).json();
  expect(dashboard.gamesShortOfCrew).toBeGreaterThan(0);
  expect((await app.server.inject('/api/fill-rate')).json().acceptedPerDay).toBeGreaterThan(0);
  expect((await advance('assignment-114')).statusCode).toBe(204);
  expect((await advance('assignment-200')).statusCode).toBe(409);
  const snapshot = app.desk.assignments;
  await app.server.close();
  app = await buildApp({ path, clock: { now: () => new Date('2032-03-10T00:00:00Z') } });
  expect(app.desk.games).toEqual(games);
  expect(app.desk.assignments).toEqual(snapshot);
  expect(app.desk.directory?.generatedOn).toBe('2031-01-02');
  expect((await app.server.inject('/api/dashboard')).json().gamesShortOfCrew).toBe(0);
  expect(await readSeed()).toEqual(seed);
});

it('keeps explicitly supplied seed dates intact', async () => {
  app = await buildApp({ path, seed, clock: { now: () => new Date('2031-01-02T00:00:00Z') } });
  expect(app.desk.games).toEqual(seed.games);
  expect(app.desk.assignments).toEqual(seed.assignments);
});
