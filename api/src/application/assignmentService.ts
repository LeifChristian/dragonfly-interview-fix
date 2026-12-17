import { currentStage, type Assignment } from '../domain/assignment.js';
import { overlaps, type Game } from '../domain/game.js';
import { isCommitted, nextStage } from '../domain/stage.js';
import type { Clock } from './clock.js';

export type AdvanceResult = 'Advanced' | 'NotFound' | 'InvalidTransition' | 'Conflict' | 'Stale';

// Called with a fresh snapshot inside the writer transaction.
export function advanceOne(
  id: string, assignments: Assignment[], games: Game[], clock: Clock, expected?: string,
): AdvanceResult {
  const assignment = assignments.find(a => a.id === id);
  if (!assignment) return 'NotFound';
  const stage = currentStage(assignment);
  if (expected !== undefined && expected !== stage) return 'Stale';
  const next = nextStage(stage);
  if (!next) return 'InvalidTransition';

  if (next === 'Accepted') {
    const kickoff = (a: Assignment) => {
      const game = games.find(g => g.id === a.gameId);
      if (!game) throw new Error('Missing assignment game');
      return game;
    };
    const game = kickoff(assignment);
    if (assignments.some(other => other.officialId === assignment.officialId &&
        isCommitted(currentStage(other)) && overlaps(game, kickoff(other)))) return 'Conflict';
  }

  const now = clock.now();
  if (assignment.statusHistory.some(e => Date.parse(e.changedAt) > +now)) return 'Stale';
  assignment.statusHistory.push({
    stage: next, changedAt: now.toISOString(), changedBy: 'assigner',
  });
  return 'Advanced';
}
