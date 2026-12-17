import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';

import { Desk } from './infrastructure/desk.js';
import { initialSeed, type readSeed } from './infrastructure/seed.js';
import { currentStage } from './domain/assignment.js';
import { nextStage } from './domain/stage.js';
import { systemClock, type Clock } from './application/clock.js';
import { DashboardService } from './application/dashboardService.js';
import { FillRateService } from './application/fillRateService.js';

export interface AppOptions {
  path?: string;
  clock?: Clock;
  seed?: Awaited<ReturnType<typeof readSeed>>;
}

export async function buildApp(options: AppOptions = {}) {
  const desk = new Desk(options.path ?? ':memory:');
  const clock = options.clock ?? systemClock;
  try {
    if (!desk.initialized) desk.initialize(options.seed ?? await initialSeed(clock.now()));
  } catch (error) {
    desk.close();
    throw error;
  }
  const dashboard = new DashboardService(desk, clock);
  const fillRate = new FillRateService(desk, clock);
  const server = Fastify({ logger: { level: 'info' } });
  await server.register(cors, { origin: 'http://localhost:5173' });

  function dispatch() {
    try {
      desk.deliver();
    } catch (err) {
      server.log.warn({ err }, 'Delivery deferred');
    }
  }
  dispatch();
  const retry = setInterval(dispatch, 15000);
  retry.unref();
  server.addHook('onClose', async () => {
    clearInterval(retry);
    desk.close();
  });

  server.get('/api/schedule', async () => {
    const directory = desk.directory!;
    const games = desk.games;
    const school = (id: string) => directory.schools.find(s => s.id === id)?.name ?? id;
    const rows = desk.assignments.map(a => {
      const game = games.find(g => g.id === a.gameId)!;
      const official = directory.officials.find(o => o.id === a.officialId);
      const stage = currentStage(a);
      return {
        ...a, stage, next: nextStage(stage), startsAt: game.startsAt,
        sport: game.sport, level: game.level,
        home: school(game.homeSchoolId), away: school(game.awaySchoolId),
        name: official ? official.firstName + ' ' + official.lastName : a.officialId,
        organization: directory.orgs.find(o => o.id === official?.orgId)?.name,
      };
    });
    return { generatedOn: directory.generatedOn, rows };
  });

  server.get('/api/dashboard', async () => dashboard.getDashboard());

  server.get('/api/fill-rate', async () => fillRate.getFillRate());

  server.get<{ Params: { id: string } }>(
    '/api/games/:id',
    async (request, reply) => {
      const game = desk.games.find(g => g.id === request.params.id);
      if (!game) {
        return reply.code(404).send({ message: 'Game not found' });
      }
      return {
        ...game,
        assignments: desk.assignments.filter(a => a.gameId === game.id),
      };
    },
  );

  server.get<{ Params: { id: string } }>(
    '/api/assignments/:id',
    async (request, reply) => {
      const assignment = desk.assignments.find(a => a.id === request.params.id);
      if (!assignment) {
        return reply.code(404).send({ message: 'Assignment not found' });
      }
      return assignment;
    },
  );

  server.post<{ Params: { id: string } }>(
    '/api/assignments/:id/advance',
    async (request, reply) => {
      const body = request.body;
      if (body !== undefined && (!body || typeof body !== 'object' ||
          Array.isArray(body) || Object.keys(body).length > 0)) {
        return reply.code(400).send({ message: 'Advance takes no target stage' });
      }
      const expected = request.headers['x-expected-stage'];
      const result = desk.advance(request.params.id, clock, expected?.toString());
      if (result === 'Stale') {
        return reply.code(409).send({ message: 'Stage changed or history is future-dated. Review before advancing.' });
      }

      if (result === 'NotFound') {
        return reply.code(404).send({ message: 'Assignment not found' });
      }
      if (result === 'InvalidTransition') {
        return reply.code(400).send({
          message: 'An assignment cannot move backward or past Paid',
        });
      }
      if (result === 'Conflict') {
        return reply.code(409).send({
          message: 'That official is already committed to an overlapping game',
        });
      }
      dispatch();
      return reply.code(204).send();
    },
  );

  return { server, desk };
}
