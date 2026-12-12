import type { AIView } from './view';
import { kindOfInstance, suitOf } from '../engine/tiles';
import { evaluateWin, type FanResult } from '../engine/fan';
import { shanten, waitsOf } from '../engine/shanten';
import { isWinning } from '../engine/decompose';

/** 打出某张牌后的评估结果 */
export interface DiscardEval {
  readonly tile: number;
  readonly kind: number;
  /** 打出后的向听数 */
  readonly shanten: number;
  /** 有效进张牌种 */
  readonly ukeire: readonly number[];
  /** 有效进张剩余可见总张数 */
  readonly ukeireCount: number;
  /** 若已听牌：各听牌牌种及其番数倍率 */
  readonly waits: readonly { kind: number; remaining: number; fan: FanResult }[];
  /** 打出后听牌时的最大番数倍率（未听牌为 0） */
  readonly bestMultiplier: number;
}

function fanOfWin(view: AIView, counts: readonly number[], winKind: number): FanResult | null {
  const me = view.snap.players[view.seat];
  return evaluateWin({
    cfg: view.snap.cfg,
    counts,
    melds: me.melds,
    winKind,
    zimo: false,
  });
}

/** 评估打出某张牌后的向听、进张与听牌番数（只用可见信息） */
export function evaluateDiscard(view: AIView, tile: number): DiscardEval {
  const kind = kindOfInstance(tile);
  const me = view.snap.players[view.seat];
  const counts = view.handCounts.slice();
  counts[kind] -= 1;
  const melds = me.melds.length;
  const s = shanten(counts, melds);

  let ukeire: number[] = [];
  let ukeireCount = 0;
  let waits: { kind: number; remaining: number; fan: FanResult }[] = [];
  let bestMultiplier = 0;

  // 定缺：打出后手里仍有缺门牌 → 绝不可能胡牌，禁止报假听牌/假倍率
  const dingqueLeft =
    view.snap.cfg.dingque &&
    me.dingque >= 0 &&
    counts.some((c, k) => c > 0 && suitOf(k) === me.dingque);

  if (dingqueLeft) {
    waits = [];
    bestMultiplier = 0;
    ukeire = [];
    ukeireCount = 0;
  } else if (s === 0) {
    for (const k of waitsOf(counts, melds)) {
      if (view.snap.cfg.dingque && me.dingque >= 0 && suitOf(k) === me.dingque) continue;
      const work = counts.slice();
      work[k] += 1;
      const fan = fanOfWin(view, work, k);
      if (!fan) continue;
      waits.push({ kind: k, remaining: view.unseen[k], fan });
      if (fan.multiplier > bestMultiplier) bestMultiplier = fan.multiplier;
    }
    ukeire = waits.map((w) => w.kind);
    ukeireCount = waits.reduce((sum, w) => sum + w.remaining, 0);
  } else if (s > 0) {
    // 进张：加入后向听数严格下降的牌种
    for (let k = 0; k < counts.length; k += 1) {
      if (counts[k] >= 4 || view.unseen[k] === 0) continue;
      if (view.snap.cfg.dingque && me.dingque >= 0 && suitOf(k) === me.dingque) continue;
      const work = counts.slice();
      work[k] += 1;
      if (shanten(work, melds) < s) {
        ukeire.push(k);
        ukeireCount += view.unseen[k];
      }
    }
  }

  return { tile, kind, shanten: s, ukeire, ukeireCount, waits, bestMultiplier };
}

/** 当前手牌是否已胡牌型（自摸判定用） */
export function isSelfWin(view: AIView): boolean {
  const me = view.snap.players[view.seat];
  return isWinning(view.handCounts, me.melds.length);
}

/** 危险度：打出某牌种后，可能点炮给其余未胡家的估计（只用公开信息） */
export function dangerOf(view: AIView, kind: number): number {
  let danger = 0;
  for (const p of view.snap.players) {
    if (p.seat === view.seat || p.won) continue;
    // 公开迹象：已副露数越多、越接近听牌；弃牌河里出现过的牌相对安全（现物/熟张）
    const meldFactor = 1 + p.melds.length * 0.6;
    const safe = p.discards.some((t) => kindOfInstance(t) === kind) ? 0.35 : 1;
    const dq = view.snap.cfg.dingque ? p.dingque : -1;
    const dqFactor = dq >= 0 && suitOf(kind) === dq ? 0 : 1; // 缺门牌无人可胡
    danger += meldFactor * safe * dqFactor;
  }
  // 牌山越少、越接近荒庄，点炮风险越不重要（查叫权重上升）
  return danger;
}

/** 听牌提示：打出各张牌后能胡哪些牌（供 UI 浮层使用，不泄露暗牌） */
export function tingHints(view: AIView): { tile: number; waits: readonly { kind: number; remaining: number; fan: FanResult }[] }[] {
  const out: { tile: number; waits: readonly { kind: number; remaining: number; fan: FanResult }[] }[] = [];
  const seen = new Set<number>();
  for (const tile of view.snap.players[view.seat].hand) {
    const kind = kindOfInstance(tile);
    if (seen.has(kind)) continue;
    seen.add(kind);
    const ev = evaluateDiscard(view, tile);
    if (ev.waits.length > 0) out.push({ tile, waits: ev.waits });
  }
  return out;
}

/**
 * 叶子节点估值（推演截断时使用）：
 * 以底分为单位，惩罚向听数、奖励听牌后的剩余可见张数。
 * 只依赖推演牌局（假想牌面），不泄露真实暗牌。
 */
export function leafValue(
  counts: readonly number[],
  openMelds: number,
  baseScore: number,
  unseenOf: (kind: number) => number,
  won: boolean,
): number {
  if (won) return 0; // 已胡牌的收益已计入账本
  const s = shanten(counts, openMelds);
  if (s < 0) return 0;
  let value = -0.45 * baseScore * s;
  if (s === 0) {
    let remaining = 0;
    for (const k of waitsOf(counts, openMelds)) remaining += unseenOf(k);
    value += 0.35 * baseScore * Math.min(remaining, 8) / 8;
  }
  return value;
}
