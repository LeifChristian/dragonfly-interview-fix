import { currentStage } from '../domain/assignment.js';
import { isCommitted, STAGES, TERMINAL_STAGE } from '../domain/stage.js';
import { type Clock } from './clock.js';
import type { AssignmentRepository, GameRepository } from './ports.js';

/** How far ahead the desk looks for games that still need a crew. */
const HORIZON_DAYS = 7;

export interface DashboardDto {
  openByStage: Record<string, number>;
  gamesShortOfCrew: number;
  totalGames: number;
  totalAssignments: number;
}

/**
 * What the assigner looks at first: where every assignment is sitting,
 * and which games are about to start without a full crew.
 */
export class DashboardService {
  constructor(
    private readonly assignments: AssignmentRepository,
    private readonly games: GameRepository,
    private readonly clock: Clock,
  ) {}

  async getDashboard(): Promise<DashboardDto> {
    const assignments = await this.assignments.getAll();
    const games = await this.games.getAll();

    const now = this.clock.now().getTime();
    const horizon = now + HORIZON_DAYS * 86_400_000;

    const openByStage: Record<string, number> = {};
    for (const stage of STAGES) {
      if (stage === TERMINAL_STAGE) continue;
      openByStage[stage] = assignments.filter(
        (a) => currentStage(a) === stage,
      ).length;
    }

    const gamesShortOfCrew = games.filter((game) => {
      const start = Date.parse(game.startsAt);
      if (start < now || start >= horizon) return false;

      const filled = assignments.filter(
        (a) => a.gameId === game.id && isCommitted(currentStage(a)),
      ).length;

      return filled < game.crewSize;
    }).length;

    return {
      openByStage,
      gamesShortOfCrew,
      totalGames: games.length,
      totalAssignments: assignments.length,
    };
  }
}
