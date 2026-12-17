export interface DashboardDto {
  openByStage: Record<string, number>;
  gamesShortOfCrew: number;
  totalGames: number;
  totalAssignments: number;
}

export interface FillDayDto {
  day: string;
  accepted: number;
}

export interface FillRateDto {
  daily: FillDayDto[];
  acceptedPerDay: number;
  offeredPerDay: number;
  keepingUp: boolean;
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) {
    throw new Error(`${path} returned ${response.status}`);
  }
  return (await response.json()) as T;
}

export const getDashboard = () => getJson<DashboardDto>('/api/dashboard');
export const getFillRate = () => getJson<FillRateDto>('/api/fill-rate');

export interface Row {
  id: string;
  gameId: string;
  name: string;
  organization: string;
  sport: string;
  level: string;
  home: string;
  away: string;
  position: string;
  startsAt: string;
  feeCents: number;
  stage: string;
  next: string | null;
  statusHistory: { stage: string; changedAt: string }[];
}

export async function loadDesk() {
  const [dashboard, rate, schedule] = await Promise.all([
    getDashboard(), getFillRate(), getJson<{ generatedOn: string; rows: Row[] }>('/api/schedule'),
  ]);
  schedule.rows.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  return { dashboard, rate, ...schedule };
}

export async function advance(row: Row) {
  const response = await fetch('/api/assignments/' + encodeURIComponent(row.id) + '/advance', {
    method: 'POST', headers: { 'X-Expected-Stage': row.stage },
  });
  if (!response.ok) {
    const body = await response.json();
    throw new Error(body.message ?? 'Update failed');
  }
}
