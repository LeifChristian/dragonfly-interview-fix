import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

import { STAGES } from '../domain/stage.js';

const statusEventSchema = z.object({
  stage: z.enum(STAGES),
  changedAt: z.iso.datetime({ offset: true }),
  changedBy: z.string(),
});

const assignmentSchema = z.object({
  id: z.string(),
  gameId: z.string(),
  officialId: z.string(),
  position: z.string(),
  feeCents: z.number(),
  statusHistory: z.array(statusEventSchema).min(1),
});

const gameSchema = z.object({
  id: z.string(),
  homeSchoolId: z.string(),
  awaySchoolId: z.string(),
  sport: z.string(),
  level: z.string(),
  seasonYear: z.number(),
  startsAt: z.iso.datetime({ offset: true }),
  crewSize: z.number(),
  positions: z.array(z.string()),
  orgId: z.string(),
});

const officialSchema = z.object({
  id: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  orgId: z.string(),
  associationId: z.string(),
  rank: z.enum(['A', 'B']),
});

const seedDocumentSchema = z.object({
  generatedOn: z.iso.date(),
  seasonYear: z.number(),
  association: z.object({
    id: z.string(),
    name: z.string(),
    stateCode: z.string(),
  }),
  orgs: z.array(z.object({
    id: z.string(),
    associationId: z.string(),
    name: z.string(),
  })),
  schools: z.array(z.object({ id: z.string(), name: z.string() })),
  officials: z.array(officialSchema),
  games: z.array(gameSchema),
  assignments: z.array(assignmentSchema),
});

const apiRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DEFAULT_SEED_PATH = join(apiRoot, '..', 'data', 'schedule.seed.json');

export async function readSeed(
  seedPath: string = process.env.SEED_PATH ?? DEFAULT_SEED_PATH,
) {
  const raw = await readFile(seedPath, 'utf8');
  const parsed = seedDocumentSchema.safeParse(JSON.parse(raw));

  if (!parsed.success) {
    const issues = parsed.error.issues;
    const preview = issues
      .slice(0, 3)
      .map((i) => `  at ${i.path.join('.')}: ${i.message}`)
      .join('\n');

    throw new Error(
      `Seed file failed validation: ${seedPath}\n` +
        `${issues.length} issue(s), first 3 shown:\n${preview}`,
    );
  }

  return parsed.data;
}

/** Only the bundled demo moves. Explicit imports retain their original dates. */
export async function initialSeed(now: Date) {
  if (process.env.SEED_PATH !== undefined) return readSeed(process.env.SEED_PATH);
  const seed = await readSeed(DEFAULT_SEED_PATH);
  const day = 86_400_000;
  const today = Math.floor(now.getTime() / day);
  // Some generated histories extend beyond generatedOn. Keep them strictly
  // before today's UTC midnight without compressing the schedule or history.
  const events = seed.assignments.flatMap(a => a.statusHistory);
  const anchor = events.reduce((latest, event) =>
    Math.max(latest, Math.floor(Date.parse(event.changedAt) / day) + 1),
    Math.floor(Date.parse(seed.generatedOn) / day));
  const offset = (today - anchor) * day;
  const shift = (value: string) => new Date(Date.parse(value) + offset).toISOString();
  const years = now.getUTCFullYear() - new Date(anchor * day).getUTCFullYear();
  seed.generatedOn = now.toISOString().slice(0, 10);
  seed.seasonYear += years;
  for (const game of seed.games) {
    game.startsAt = shift(game.startsAt);
    game.seasonYear += years;
  }
  for (const event of events) event.changedAt = shift(event.changedAt);
  return seed;
}
