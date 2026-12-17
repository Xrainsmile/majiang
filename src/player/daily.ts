/** 每日小目标与救济豆。按本机日期刷新，领过的当天不再发。 */

export const PLAY_GOAL = 3;
export const PLAY_REWARD = 800;
export const HU_GOAL = 2;
export const ZIMO_GOAL = 1;
export const HU_REWARD = 1_200;
export const RELIEF_BEANS = 3_000;

export interface DailyState {
  readonly date: string;
  readonly games: number;
  readonly wins: number;
  readonly zimos: number;
  readonly playClaimed: boolean;
  readonly huClaimed: boolean;
  readonly reliefClaimed: boolean;
}

export interface DailyReward {
  readonly id: 'play' | 'hu';
  readonly label: string;
  readonly reward: number;
}

export interface DailyCapsule {
  readonly label: string;
  readonly done: boolean;
}

export function todayKey(now = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

export function emptyDaily(date: string): DailyState {
  return {
    date,
    games: 0,
    wins: 0,
    zimos: 0,
    playClaimed: false,
    huClaimed: false,
    reliefClaimed: false,
  };
}

export function rollDaily(state: DailyState | null | undefined, today: string): DailyState {
  if (!state || state.date !== today) return emptyDaily(today);
  return state;
}

export function applyDailyRound(state: DailyState, round: { won: boolean; zimo: boolean }): DailyState {
  return {
    ...state,
    games: state.games + 1,
    wins: state.wins + (round.won ? 1 : 0),
    zimos: state.zimos + (round.won && round.zimo ? 1 : 0),
  };
}

export function huGoalMet(state: DailyState): boolean {
  return state.wins >= HU_GOAL || state.zimos >= ZIMO_GOAL;
}

export function pendingDailyRewards(state: DailyState): DailyReward[] {
  const rewards: DailyReward[] = [];
  if (!state.playClaimed && state.games >= PLAY_GOAL) {
    rewards.push({ id: 'play', label: '今日对局', reward: PLAY_REWARD });
  }
  if (!state.huClaimed && huGoalMet(state)) {
    rewards.push({ id: 'hu', label: '今日胡牌', reward: HU_REWARD });
  }
  return rewards;
}

export function claimDailyRewards(state: DailyState): { state: DailyState; rewards: readonly DailyReward[] } {
  const rewards = pendingDailyRewards(state);
  if (rewards.length === 0) return { state, rewards };
  return {
    state: {
      ...state,
      playClaimed: state.playClaimed || rewards.some((item) => item.id === 'play'),
      huClaimed: state.huClaimed || rewards.some((item) => item.id === 'hu'),
    },
    rewards,
  };
}

export function dailyCapsules(state: DailyState): readonly DailyCapsule[] {
  const huDone = huGoalMet(state);
  const huLabel = state.zimos >= ZIMO_GOAL && state.wins < HU_GOAL
    ? `自摸 ${Math.min(state.zimos, ZIMO_GOAL)}/${ZIMO_GOAL}`
    : `胡牌 ${Math.min(state.wins, HU_GOAL)}/${HU_GOAL}`;
  return [
    { label: `对局 ${Math.min(state.games, PLAY_GOAL)}/${PLAY_GOAL}`, done: state.games >= PLAY_GOAL },
    { label: huLabel, done: huDone },
  ];
}

export function canTakeRelief(beans: number, state: DailyState): boolean {
  return beans <= 0 && !state.reliefClaimed;
}

export function takeRelief(beans: number, state: DailyState): { beans: number; state: DailyState } | null {
  if (!canTakeRelief(beans, state)) return null;
  return { beans: beans + RELIEF_BEANS, state: { ...state, reliefClaimed: true } };
}

export function normalizeDaily(raw: unknown, today = todayKey()): DailyState {
  if (typeof raw !== 'object' || raw === null) return emptyDaily(today);
  const row = raw as Record<string, unknown>;
  const date = typeof row.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.date) ? row.date : today;
  const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0);
  const base = date === today ? {
    date,
    games: count(row.games),
    wins: count(row.wins),
    zimos: count(row.zimos),
    playClaimed: row.playClaimed === true,
    huClaimed: row.huClaimed === true,
    reliefClaimed: row.reliefClaimed === true,
  } : emptyDaily(today);
  return base;
}

export function mergeDaily(left: DailyState, right: DailyState): DailyState {
  if (left.date !== right.date) return left.date > right.date ? left : right;
  return {
    date: left.date,
    games: Math.max(left.games, right.games),
    wins: Math.max(left.wins, right.wins),
    zimos: Math.max(left.zimos, right.zimos),
    playClaimed: left.playClaimed || right.playClaimed,
    huClaimed: left.huClaimed || right.huClaimed,
    reliefClaimed: left.reliefClaimed || right.reliefClaimed,
  };
}

export function sameDaily(left: DailyState, right: DailyState): boolean {
  return left.date === right.date
    && left.games === right.games
    && left.wins === right.wins
    && left.zimos === right.zimos
    && left.playClaimed === right.playClaimed
    && left.huClaimed === right.huClaimed
    && left.reliefClaimed === right.reliefClaimed;
}
