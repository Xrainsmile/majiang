/** 高光图鉴。判定只用终身战绩和牌谱，解锁时间记在档案里。 */

export interface AchievementDef {
  readonly id: string;
  readonly name: string;
  readonly hint: string;
  readonly reward: number;
  readonly group: string;
}

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  { id: 'first-game', name: '初试手气', hint: '打满 1 局', reward: 500, group: '对局' },
  { id: 'regular', name: '常客', hint: '打满 20 局', reward: 800, group: '对局' },
  { id: 'hundred', name: '百局老友', hint: '打满 100 局', reward: 2_000, group: '对局' },
  { id: 'streak-3', name: '三连胡', hint: '连胡 3 局', reward: 1_000, group: '技巧' },
  { id: 'zimo-10', name: '自摸达人', hint: '累计自摸 10 次', reward: 1_000, group: '技巧' },
  { id: 'master-win', name: '大师桌胜者', hint: '在大师难度胡 1 把', reward: 1_500, group: '技巧' },
  { id: 'fan-qing', name: '首次清一色', hint: '胡一次清一色', reward: 800, group: '牌型' },
  { id: 'fan-qidui', name: '首次暗七对', hint: '胡一次暗七对', reward: 1_000, group: '牌型' },
  { id: 'fan-duidui', name: '首次对对胡', hint: '胡一次对对胡', reward: 800, group: '牌型' },
  { id: 'fan-jingou', name: '首次金钩钓', hint: '胡一次金钩钓', reward: 1_200, group: '牌型' },
  { id: 'fan-gangkai', name: '杠上开花', hint: '胡一次杠上开花', reward: 1_500, group: '牌型' },
  { id: 'fan-8', name: '单局 8 番', hint: '单局打到 8 番', reward: 2_000, group: '牌型' },
];

export interface AchievementMatch {
  readonly level: string;
  readonly won: boolean;
  readonly fan: number;
  readonly fanItems: readonly string[];
}

export interface AchievementInput {
  readonly games: number;
  readonly zimoCount: number;
  readonly bestWinStreak: number;
  readonly maxFan: number;
  readonly fanCounts: Readonly<Record<string, number>>;
  readonly matches: readonly AchievementMatch[];
  /** 这一局若是大师难度并且胡了，即使牌谱还没落库也算。 */
  readonly masterWin?: boolean;
}

export interface AchievementGrant {
  readonly id: string;
  readonly name: string;
  readonly reward: number;
}

const FAN_IDS: readonly { id: string; name: string }[] = [
  { id: 'fan-qing', name: '清一色' },
  { id: 'fan-qidui', name: '暗七对' },
  { id: 'fan-duidui', name: '对对胡' },
  { id: 'fan-jingou', name: '金钩钓' },
  { id: 'fan-gangkai', name: '杠上开花' },
];

export function achievementById(id: string): AchievementDef | undefined {
  return ACHIEVEMENTS.find((item) => item.id === id);
}

function hasFan(input: AchievementInput, name: string): boolean {
  if ((input.fanCounts[name] ?? 0) > 0) return true;
  return input.matches.some((match) =>
    match.fanItems.some((item) => item === name || item.startsWith(`${name} `)),
  );
}

export function earnedAchievementIds(input: AchievementInput): string[] {
  const ids: string[] = [];
  if (input.games >= 1) ids.push('first-game');
  if (input.games >= 20) ids.push('regular');
  if (input.games >= 100) ids.push('hundred');
  if (input.bestWinStreak >= 3) ids.push('streak-3');
  if (input.zimoCount >= 10) ids.push('zimo-10');
  const master = input.masterWin === true || input.matches.some((match) => match.level === 'master' && match.won);
  if (master) ids.push('master-win');
  for (const fan of FAN_IDS) {
    if (hasFan(input, fan.name)) ids.push(fan.id);
  }
  if (input.maxFan >= 8 || input.matches.some((match) => match.fan >= 8)) ids.push('fan-8');
  return ids;
}

export function normalizeAchievements(raw: unknown): Record<string, number> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0 && achievementById(key)) {
      out[key] = Math.floor(value);
    }
  }
  return out;
}

export function unionAchievements(
  left: Readonly<Record<string, number>>,
  right: Readonly<Record<string, number>>,
): Record<string, number> {
  const out: Record<string, number> = { ...left };
  for (const [key, value] of Object.entries(right)) {
    if (!achievementById(key) || !Number.isFinite(value)) continue;
    const at = Math.floor(value);
    if (out[key] === undefined || at < out[key]) out[key] = at;
  }
  return out;
}

export function sameAchievements(
  left: Readonly<Record<string, number>>,
  right: Readonly<Record<string, number>>,
): boolean {
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  return keys.every((key) => left[key] === right[key]);
}

/** 只给还没解锁的成就发豆。已有时间戳的不再发。 */
export function grantNewAchievements(
  unlocked: Readonly<Record<string, number>>,
  earnedIds: readonly string[],
  now: number,
): { unlocked: Record<string, number>; grants: readonly AchievementGrant[] } {
  const next = { ...unlocked };
  const grants: AchievementGrant[] = [];
  for (const id of earnedIds) {
    if (next[id] !== undefined) continue;
    const def = achievementById(id);
    if (!def) continue;
    next[id] = now;
    grants.push({ id, name: def.name, reward: def.reward });
  }
  return { unlocked: next, grants };
}
