/** 牌桌难度。与 AI 档位一致：入门 / 进阶 / 大师。 */
export type TableLevel = 'easy' | 'medium' | 'master';

export interface GrowthLevelStep {
  readonly level: number;
  readonly title: string;
  readonly xp: number;
}

/** 只升不降。前 3 级故意短，方便头两天就看到升级。 */
export const GROWTH_LEVELS: readonly GrowthLevelStep[] = [
  { level: 1, title: '茶馆新客', xp: 0 },
  { level: 2, title: '街坊牌友', xp: 100 },
  { level: 3, title: '摸牌熟手', xp: 280 },
  { level: 4, title: '隆昌好手', xp: 600 },
  { level: 5, title: '血战能手', xp: 1_100 },
  { level: 6, title: '听牌巧手', xp: 1_800 },
  { level: 7, title: '清一色客', xp: 2_800 },
  { level: 8, title: '茶馆掌柜', xp: 4_200 },
  { level: 9, title: '川麻名家', xp: 6_000 },
  { level: 10, title: '雀坛宗师', xp: 8_500 },
];

/** 满级之后，每满 500 经验点亮 1 颗宗师星。 */
export const MASTER_STAR_XP = 500;

const PARTICIPATION_XP = 20;
const WIN_XP = 30;
const ZIMO_XP = 15;
const FAN_XP = 8;
const FAN_XP_CAP = 64;
const STREAK_XP = 10;
const STREAK_XP_CAP = 40;

export interface GrowthProgress {
  readonly level: number;
  readonly title: string;
  readonly xp: number;
  readonly currentLevelXp: number;
  readonly nextLevelXp: number | null;
  readonly progressRatio: number;
  readonly xpToNext: number;
}

export interface MatchXpBreakdown {
  readonly total: number;
  readonly items: readonly { label: string; xp: number }[];
  readonly before: GrowthProgress;
  readonly after: GrowthProgress;
  readonly leveledUp: boolean;
}

export interface RoundGrowthInput {
  readonly won: boolean;
  readonly zimo: boolean;
  readonly fan: number;
  readonly winStreak: number;
  readonly level: TableLevel;
}

export interface RoundGrowthFacts extends RoundGrowthInput {
  readonly delta: number;
  readonly previousMaxFan: number;
  readonly previousMaxWin: number;
}

export interface RoundGrowth {
  readonly breakdown: MatchXpBreakdown;
  readonly fanRecord: number | null;
  readonly winRecord: number | null;
}

interface XpPiece {
  readonly label: string;
  readonly xp: number;
}

function safeXp(xp: number): number {
  if (!Number.isFinite(xp) || xp <= 0) return 0;
  return Math.floor(xp);
}

function scaleXp(subtotal: number, level: TableLevel): number {
  if (level === 'master') return Math.ceil((subtotal * 15) / 10);
  if (level === 'medium') return Math.ceil((subtotal * 12) / 10);
  return subtotal;
}

/** 本局经验。先加完赛、胡牌、自摸、番数、连胡，再乘难度并向上取整。 */
export function matchXp(input: RoundGrowthInput): { readonly total: number; readonly items: readonly XpPiece[] } {
  const items: XpPiece[] = [{ label: '完赛', xp: PARTICIPATION_XP }];
  if (input.won) items.push({ label: '胡牌', xp: WIN_XP });
  if (input.won && input.zimo) items.push({ label: '自摸', xp: ZIMO_XP });
  if (input.won && input.fan > 0) {
    const fanXp = Math.min(FAN_XP_CAP, Math.floor(input.fan) * FAN_XP);
    if (fanXp > 0) items.push({ label: '番数', xp: fanXp });
  }
  if (input.won && input.winStreak >= 2) {
    const streakXp = Math.min(STREAK_XP_CAP, (Math.floor(input.winStreak) - 1) * STREAK_XP);
    if (streakXp > 0) items.push({ label: '连胡', xp: streakXp });
  }
  const subtotal = items.reduce((sum, item) => sum + item.xp, 0);
  const total = scaleXp(subtotal, input.level);
  if (total !== subtotal) {
    items.push({ label: input.level === 'master' ? '大师加成' : '进阶加成', xp: total - subtotal });
  }
  return { total, items };
}

export function growthProgress(xp: number): GrowthProgress {
  const safe = safeXp(xp);
  let index = 0;
  for (let i = 0; i < GROWTH_LEVELS.length; i += 1) {
    if (safe >= GROWTH_LEVELS[i].xp) index = i;
  }
  const current = GROWTH_LEVELS[index];
  const next = GROWTH_LEVELS[index + 1] ?? null;
  if (!next) {
    return {
      level: current.level,
      title: current.title,
      xp: safe,
      currentLevelXp: current.xp,
      nextLevelXp: null,
      progressRatio: 1,
      xpToNext: 0,
    };
  }
  const span = next.xp - current.xp;
  const gained = safe - current.xp;
  const progressRatio = span <= 0 ? 1 : Math.min(1, Math.max(0, gained / span));
  return {
    level: current.level,
    title: current.title,
    xp: safe,
    currentLevelXp: current.xp,
    nextLevelXp: next.xp,
    progressRatio,
    xpToNext: Math.max(0, next.xp - safe),
  };
}

export function settleGrowth(xpBefore: number, input: RoundGrowthInput): MatchXpBreakdown {
  const before = growthProgress(xpBefore);
  const gained = matchXp(input);
  const after = growthProgress(before.xp + gained.total);
  return {
    total: gained.total,
    items: gained.items,
    before,
    after,
    leveledUp: after.level > before.level,
  };
}

export function masterStars(xp: number): number {
  const cap = GROWTH_LEVELS[GROWTH_LEVELS.length - 1].xp;
  return Math.max(0, Math.floor((safeXp(xp) - cap) / MASTER_STAR_XP));
}

export function xpToNextStar(xp: number): number {
  const cap = GROWTH_LEVELS[GROWTH_LEVELS.length - 1].xp;
  const into = Math.max(0, safeXp(xp) - cap);
  const rest = into % MASTER_STAR_XP;
  return rest === 0 ? MASTER_STAR_XP : MASTER_STAR_XP - rest;
}

export function levelLabel(progress: GrowthProgress): string {
  return `Lv.${progress.level} ${progress.title}`;
}

export function growthCaption(progress: GrowthProgress): string {
  if (progress.nextLevelXp === null) {
    const stars = masterStars(progress.xp);
    const remain = xpToNextStar(progress.xp);
    if (stars <= 0) return `已满级，还差 ${remain} 经验点亮第一颗宗师星`;
    return `宗师星 ${stars}，还差 ${remain} 经验点亮下一颗`;
  }
  const next = GROWTH_LEVELS.find((step) => step.xp === progress.nextLevelXp);
  return `还差 ${progress.xpToNext} 经验升级到「${next?.title ?? ''}」`;
}

/** 本局经验和是否打破最高番、最高单局赢豆。经验只加不减。 */
export function assessRoundGrowth(xp: number, facts: RoundGrowthFacts): RoundGrowth {
  const breakdown = settleGrowth(xp, facts);
  const fanRecord = facts.won && facts.fan > facts.previousMaxFan && facts.fan > 0 ? Math.floor(facts.fan) : null;
  const winRecord = facts.delta > facts.previousMaxWin && facts.delta > 0 ? facts.delta : null;
  return { breakdown, fanRecord, winRecord };
}
