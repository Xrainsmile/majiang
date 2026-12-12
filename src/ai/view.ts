import type { Action, GameSnapshot, PendingSnapshot } from '../engine/game';
import { actionMatches } from '../engine/game';
import { countsOfInstances, kindOfInstance, suitOf } from '../engine/tiles';
import { isWinning } from '../engine/decompose';

/**
 * 合法视图：AI 唯一能看到的内容。
 * 仅含自身手牌 + 桌面公共信息（弃牌河、副露、已胡牌型、定缺标记、剩余牌山张数）。
 * 不含他家暗牌与牌山未发序列。
 */
export interface AIView {
  readonly seat: number;
  readonly snap: GameSnapshot;
  /** 自身门清手牌计数 */
  readonly handCounts: readonly number[];
  /** 全桌已公开的牌种计数（弃牌河 + 副露 + 自身手牌） */
  readonly visible: readonly number[];
  /** 各牌种剩余未见张数（4 - visible） */
  readonly unseen: readonly number[];
  /** 牌山剩余张数 */
  readonly wallRemaining: number;
  readonly pending: PendingSnapshot | null;
  readonly kindTotal: number;
}

function addTiles(counts: number[], tiles: readonly number[]): void {
  for (const tile of tiles) counts[kindOfInstance(tile)] += 1;
}

/** 由公开快照构造合法视图 */
export function buildView(snap: GameSnapshot, seat: number): AIView {
  const me = snap.players[seat];
  const handCounts = countsOfInstances(me.hand, snap.kindTotal);
  const visible = new Array<number>(snap.kindTotal).fill(0);
  for (const p of snap.players) {
    addTiles(visible, p.discards);
    for (const m of p.melds) addTiles(visible, m.tiles);
  }
  addTiles(visible, me.hand);
  // 抢杠胡：补杠牌已离手但尚未进副露/弃牌河，属于公开信息，需计入可见牌
  if (snap.pending && snap.pending.kind === 'qiang') {
    visible[kindOfInstance(snap.pending.tile)] += 1;
  }
  const unseen = visible.map((c) => Math.max(0, 4 - c));
  return {
    seat,
    snap,
    handCounts,
    visible,
    unseen,
    wallRemaining: snap.wallRemaining,
    pending: snap.pending,
    kindTotal: snap.kindTotal,
  };
}

function dingqueOf(view: AIView, seat: number): number {
  return view.snap.players[seat].dingque;
}

function violatesDingque(view: AIView, seat: number, extraKind = -1): boolean {
  if (!view.snap.cfg.dingque) return false;
  const dq = dingqueOf(view, seat);
  if (dq < 0) return false;
  const pl = view.snap.players[seat];
  if (pl.seat === view.seat) {
    if (pl.hand.some((t) => suitOf(kindOfInstance(t)) === dq)) return true;
  }
  return extraKind >= 0 && suitOf(extraKind) === dq;
}

function canRonFromView(view: AIView, seat: number, tile: number): boolean {
  const pl = view.snap.players[seat];
  if (pl.won) return false;
  const kind = kindOfInstance(tile);
  if (violatesDingque(view, seat, kind)) return false;
  let counts: number[];
  if (seat === view.seat) {
    counts = view.handCounts.slice();
  } else {
    // 他家暗牌未知：仅用「自己可见牌」无法判断，保持保守——由 determinize 后的引擎负责精确判定
    return false;
  }
  counts[kind] += 1;
  return isWinning(counts, pl.melds.length);
}

/**
 * 基于合法视图计算本座位当前可选动作（不含他家依赖暗牌的声明）。
 * 他家的碰/杠/胡选择由重采样后的引擎在推演中自行决定。
 */
export function legalActionsOfView(view: AIView): Action[] {
  const phase = view.snap.phase;
  if (phase === 'swap') {
    if (!view.snap.awaitingSwap.includes(view.seat)) return [];
    return legalSwapSetsOfView(view).map((tiles) => ({ type: 'swap', seat: view.seat, tiles }));
  }
  if (phase === 'dingque') {
    if (!view.snap.awaitingDingque.includes(view.seat)) return [];
    return view.snap.cfg.suits.map((_, suit) => ({ type: 'dingque', seat: view.seat, suit }));
  }
  const p = view.pending;
  if (!p) return [];
  const seat = view.seat;
  const me = view.snap.players[seat];
  const out: Action[] = [];

  if (p.kind === 'turn') {
    if (p.seat !== seat) return [];
    const acts: Action[] = [];
    if ((p.drawn !== null || p.isFirstTurn) && !violatesDingque(view, seat)) {
      if (isWinning(view.handCounts, me.melds.length)) acts.push({ type: 'zimo', seat });
    }
    if (view.wallRemaining >= 1) {
      for (let k = 0; k < view.handCounts.length; k += 1) {
        if (view.handCounts[k] === 4 && !isDingqueKind(view, seat, k)) {
          acts.push({ type: 'an_gang', seat, kind: k });
        }
      }
      for (const m of me.melds) {
        if (m.type === 'pong' && view.handCounts[m.kind] >= 1 && !isDingqueKind(view, seat, m.kind)) {
          acts.push({ type: 'bu_gang', seat, kind: m.kind });
        }
      }
    }
    const seen = new Set<number>();
    for (const tile of me.hand) {
      const k = kindOfInstance(tile);
      if (seen.has(k)) continue;
      seen.add(k);
      acts.push({ type: 'discard', seat, tile });
    }
    return acts;
  }

  if (p.kind === 'claims') {
    if (p.from === seat) return [];
    const kind = kindOfInstance(p.tile);
    const acts: Action[] = [];
    if (canRonFromView(view, seat, p.tile)) acts.push({ type: 'ron', seat });
    if (!isDingqueKind(view, seat, kind)) {
      const have = view.handCounts[kind];
      if (have >= 2) acts.push({ type: 'pong', seat });
      if (have >= 3 && view.wallRemaining >= 1) acts.push({ type: 'ming_gang', seat });
    }
    if (acts.length > 0) acts.push({ type: 'pass', seat });
    return acts;
  }

  // 抢杠胡
  if (p.seat === seat) return [];
  if (canRonFromView(view, seat, p.tile)) return [{ type: 'ron', seat }, { type: 'pass', seat }];
  return [{ type: 'pass', seat }];
}

/** 换三张的全部合法组合（同花色 3 张），仅用自身手牌计算 */
export function legalSwapSetsOfView(view: AIView): number[][] {
  const bySuit = new Map<number, number[]>();
  for (const tile of view.snap.players[view.seat].hand) {
    const s = suitOf(kindOfInstance(tile));
    const list = bySuit.get(s);
    if (list) list.push(tile);
    else bySuit.set(s, [tile]);
  }
  const out: number[][] = [];
  for (const list of bySuit.values()) {
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        for (let k = j + 1; k < list.length; k += 1) out.push([list[i], list[j], list[k]]);
      }
    }
  }
  return out;
}

function isDingqueKind(view: AIView, seat: number, kind: number): boolean {
  if (!view.snap.cfg.dingque) return false;
  const dq = dingqueOf(view, seat);
  return dq >= 0 && suitOf(kind) === dq;
}

/** 视图中的动作是否与引擎合法动作一致（用于校验 AI 不越权） */
export function isActionInView(view: AIView, action: Action): boolean {
  return legalActionsOfView(view).some((a) => actionMatches(a, action));
}

/** 统计某牌种在自己视角下的剩余可见张数（听牌提示用，不泄露牌山/他家暗牌） */export function remainingOf(view: AIView, kind: number): number {
  return view.unseen[kind];
}
