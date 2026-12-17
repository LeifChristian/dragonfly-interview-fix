import { afterEach, beforeEach, expect, it } from 'vitest';
import { buildApp, type App } from '../app.js';
import { AssignmentService } from '../application/assignmentService.js';
import type { Game } from '../domain/game.js';
import type { Stage } from '../domain/stage.js';
import { loadSeed } from '../infrastructure/seed.js';

const clock = { now: () => new Date('2026-09-16T12:00:00Z') };
let app: App;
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

beforeEach(async () => {
  app = await buildApp({ clock });
  await app.repositories.games.load([game('a', 1), game('b', 3.99)]);
  await app.repositories.assignments.load([offer('a'), offer('b')]);
});
afterEach(async () => { await app.server.close(); });

it('loads the real schedule with Worked events', async () => {
  const counts = await loadSeed(app.repositories);
  expect(counts.games).toBeGreaterThan(0);
  expect((await app.repositories.assignments.getAll()).some(a =>
    a.statusHistory.some(e => e.stage === 'Worked'))).toBe(true);
});

const advance = (id: string, payload?: object) =>
  app.server.inject({ method: 'POST', url: '/api/assignments/' + id + '/advance', payload });

it('rejects backward requests and stops at Paid without appending events', async () => {
  expect((await advance('missing')).statusCode).toBe(404);
  expect((await advance('a')).statusCode).toBe(204);
  expect((await advance('a', { stage: 'Offered' })).statusCode).toBe(400);
  expect((await advance('b')).statusCode).toBe(409);
  for (const stage of ['Confirmed', 'Worked', 'Paid']) {
    expect((await advance('a')).statusCode).toBe(204);
    expect((await app.repositories.assignments.getById('a'))?.statusHistory.at(-1)?.stage).toBe(stage);
  }
  expect((await advance('a')).statusCode).toBe(400);
  expect((await app.repositories.assignments.getById('a'))?.statusHistory).toHaveLength(5);
  expect((await app.server.inject('/api/dashboard')).json().openByStage)
    .toEqual({ Offered: 1, Accepted: 0, Confirmed: 0, Worked: 0 });
});

it('serializes concurrent overlapping commitments', async () => {
  const { assignments, games } = app.repositories;
  const service = new AssignmentService(assignments, games, clock);
  expect(await Promise.all([service.advance('a'), service.advance('b')]))
    .toEqual(['Advanced', 'Conflict']);
});

it('permits exactly three hours between games', async () => {
  await app.repositories.games.load([game('a', 1), game('b', 4)]);
  expect((await advance('b')).statusCode).toBe(204);
  expect((await advance('a')).statusCode).toBe(204);
});

it('counts only unstaffed games starting in the next 168 hours', async () => {
  await app.repositories.games.load([game('a', 0), game('b', 167), game('past', -1), game('end', 168)]);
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
  await app.repositories.assignments.load([a, b, offer('c')]);
  const rate = (await app.server.inject('/api/fill-rate')).json();
  expect(rate.daily).toHaveLength(14);
  expect(rate.daily[0]).toEqual({ day: '2026-09-03', accepted: 1 });
  expect(rate.daily.at(-1)).toEqual({ day: '2026-09-16', accepted: 0 });
  expect(rate).toMatchObject({ acceptedPerDay: 0.07, offeredPerDay: 0.14, keepingUp: false });
});
