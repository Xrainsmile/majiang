import type { RuleConfig } from './rules';
import { rankOf, suitOf } from './tiles';
import { decomposeStandard, isSevenPairs, type Decomposition } from './decompose';

export type MeldType = 'pong' | 'ming_gang' | 'an_gang' | 'bu_gang';

export interface MeldInfo {
  readonly type: MeldType;
  readonly kind: number;
  readonly tiles: readonly number[];
}

export interface FanItem {
  readonly name: string;
  readonly fan: number;
}

export interface FanResult {
  /** 实际累计番数（封顶前） */
  readonly fan: number;
  /** 结算倍率 = 2^min(番数, 封顶) */
  readonly multiplier: number;
  readonly items: readonly FanItem[];
  readonly capped: boolean;
}

export interface WinContext {
  readonly cfg: RuleConfig;
  /** 门清手牌计数（含胡的那张） */
  readonly counts: readonly number[];
  readonly melds: readonly MeldInfo[];
  readonly winKind: number;
  readonly zimo: boolean;
  readonly gangShangKaiHua?: boolean;
  readonly gangShangPao?: boolean;
  readonly qiangGang?: boolean;
  readonly haiDi?: boolean;
  readonly tianHu?: boolean;
  readonly diHu?: boolean;
}

const JIANG_RANKS = new Set([1, 4, 7]); // 二、五、八

function patternItems(decomp: Decomposition, ctx: WinContext): FanItem[] {
  const items: FanItem[] = [];

  // 七对：没有面子/将牌结构，花色直接从手牌计数判定
  if (decomp.sevenPairs) {
    const suits7 = new Set<number>();
    for (let k = 0; k < ctx.counts.length; k += 1) {
      if (ctx.counts[k] > 0) suits7.add(suitOf(k));
    }
    items.push({ name: '暗七对', fan: 2 });
    if (suits7.size === 1) items.push({ name: '清一色', fan: 2 });
    return items;
  }

  const groups: { kinds: readonly number[]; triplet: boolean }[] = [];
  for (const m of decomp.concealed) groups.push({ kinds: m.kinds, triplet: m.type === 'triplet' });
  for (const m of ctx.melds) groups.push({ kinds: [m.kind, m.kind, m.kind], triplet: true });

  const allKinds: number[] = [];
  for (const g of groups) allKinds.push(...g.kinds);
  allKinds.push(decomp.pair);

  const suits = new Set(allKinds.map(suitOf));
  const allTriplets = groups.every((g) => g.triplet);
  const allJiang = allKinds.every((k) => JIANG_RANKS.has(rankOf(k)));
  const pairRank = rankOf(decomp.pair);
  const yaoJiu =
    groups.every((g) => g.kinds.some((k) => rankOf(k) === 0 || rankOf(k) === 8)) &&
    (pairRank === 0 || pairRank === 8);

  if (allTriplets && allJiang) {
    items.push({ name: '将对', fan: 3 }); // 已含对对胡
  } else if (allTriplets) {
    items.push({ name: '对对胡', fan: 1 });
  }

  if (ctx.melds.length === 4 && decomp.concealed.length === 0) {
    items.push({ name: '金钩钓', fan: 1 });
  }
  if (suits.size === 1) items.push({ name: '清一色', fan: 2 });
  if (yaoJiu) items.push({ name: '带幺九', fan: 2 });
  if (items.length === 0) items.push({ name: '平胡', fan: 0 });
  return items;
}

/** 根：手牌 + 副露中任意牌种达到 4 张（暗四张、明/暗杠） */
function genCount(ctx: WinContext): number {
  const total = ctx.counts.slice();
  for (const m of ctx.melds) total[m.kind] += m.type === 'pong' ? 3 : 4;
  let gen = 0;
  for (const c of total) if (c >= 4) gen += 1;
  return gen;
}

export function evaluateWin(ctx: WinContext): FanResult | null {
  const openMelds = ctx.melds.length;
  const decomps: Decomposition[] = decomposeStandard(ctx.counts, openMelds);
  if (isSevenPairs(ctx.counts, openMelds)) {
    decomps.push({ concealed: [], pair: -1, sevenPairs: true });
  }
  if (decomps.length === 0) return null;

  let bestItems: FanItem[] = [];
  let bestFan = -1;
  for (const d of decomps) {
    const items = patternItems(d, ctx);
    const fan = items.reduce((sum, it) => sum + it.fan, 0);
    if (fan > bestFan) {
      bestFan = fan;
      bestItems = items;
    }
  }

  const extra: FanItem[] = [];
  const gen = genCount(ctx);
  if (gen > 0) extra.push({ name: gen > 1 ? `根×${gen}` : '根', fan: gen });
  if (ctx.zimo && ctx.cfg.zimoAddFan) extra.push({ name: '自摸', fan: 1 });
  if (ctx.gangShangKaiHua) extra.push({ name: '杠上开花', fan: 1 });
  if (ctx.gangShangPao) extra.push({ name: '杠上炮', fan: 1 });
  if (ctx.qiangGang) extra.push({ name: '抢杠胡', fan: 1 });
  if (ctx.haiDi) extra.push({ name: '海底捞月', fan: 1 });

  let items = [...bestItems, ...extra];
  let fan = bestFan + extra.reduce((sum, it) => sum + it.fan, 0);

  const cap = ctx.cfg.maxFan;
  if (ctx.tianHu || ctx.diHu) {
    const target = cap ?? 5;
    const mark: FanItem = { name: ctx.tianHu ? '天胡' : '地胡', fan: target };
    if (cap !== null || fan <= target) {
      items = [mark];
      fan = target;
    } else {
      // 不封顶且实际牌型番数已高于 5 番：保留原始高番，仅在 items 前追加天胡/地胡标记
      items = [{ ...mark, fan: 0 }, ...items];
    }
  }

  const effective = cap === null ? fan : Math.min(fan, cap);
  return {
    fan,
    multiplier: 2 ** effective,
    items,
    capped: cap !== null && fan > cap,
  };
}

/** 单家结算金额：底分 × 倍率；自摸加底模式下自摸额外 +1 倍底分 */
export function winAmount(cfg: RuleConfig, res: FanResult, zimo: boolean): number {
  if (zimo && !cfg.zimoAddFan) return cfg.baseScore * (res.multiplier + 1);
  return cfg.baseScore * res.multiplier;
}
