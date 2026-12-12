import { buildDeck, countsOfInstances, kindOf, shuffle, type SuitName } from '../src/engine/tiles';
import { shanten } from '../src/engine/shanten';
import type { Action, Game } from '../src/engine/game';

/** 108 张模式下的花色下标 */
export const WAN = 0;
export const TIAO = 1;
export const TONG = 2;

export const k = (suit: number, rank: number): number => kindOf(suit, rank);

// ---------- 全局实体牌分配器：保证各手牌使用互不重复的实例 ----------

const usedInstances = new Set<number>();
const copyCursor = new Map<number, number>();

export function resetTiles(): void {
  usedInstances.clear();
  copyCursor.clear();
}

export function markUsed(tiles: readonly number[]): void {
  for (const tile of tiles) usedInstances.add(tile);
}

/** 取某牌种的 n 张尚未使用的实体牌 */
export function take(kind: number, n = 1): number[] {
  const out: number[] = [];
  let c = copyCursor.get(kind) ?? 0;
  while (out.length < n) {
    if (c > 3) throw new Error(`牌种 ${kind} 的 4 张已用尽`);
    const inst = kind * 4 + c;
    c += 1;
    if (!usedInstances.has(inst)) {
      usedInstances.add(inst);
      out.push(inst);
    }
  }
  copyCursor.set(kind, c);
  return out;
}

/** 按 [牌种, 张数] 列表构造手牌 */
export function hand(spec: ReadonlyArray<readonly [number, number]>): number[] {
  return spec.flatMap(([kind, n]) => take(kind, n));
}

/** 牌种计数（用于向听/番型等纯计数接口） */
export function countsOf(kinds: readonly number[], total = 27): number[] {
  const c = new Array<number>(total).fill(0);
  for (const kind of kinds) c[kind] += 1;
  return c;
}

export function remainingDeck(suits: readonly SuitName[]): number[] {
  return buildDeck(suits).filter((tile) => !usedInstances.has(tile));
}

/**
 * 从剩余牌堆里挑 n 张「尽量远离听牌」的手牌（用于构造未听牌玩家）。
 * avoid 中的牌种不会被选中；结果自动登记为已使用。
 */
export function farHand(
  n: number,
  suits: readonly SuitName[],
  rng: () => number,
  kindTotalCount: number,
  avoid: readonly number[] = [],
): number[] {
  const pool = remainingDeck(suits).filter((tile) => !avoid.includes(Math.floor(tile / 4)));
  let best: number[] = [];
  let bestScore = -1;
  for (let attempt = 0; attempt < 400; attempt += 1) {
    const cand = shuffle(pool, rng).slice(0, n);
    const score = shanten(countsOfInstances(cand, kindTotalCount), 0);
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
    if (score >= 4) break;
  }
  markUsed(best);
  return best;
}

/** 听 3 条（牌种 11）的 13 张手牌：123m 456m 789m 99t 2t 4t */
export const TENPAI_ON_11: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [1, 1],
  [2, 1],
  [3, 1],
  [4, 1],
  [5, 1],
  [6, 1],
  [7, 1],
  [8, 1],
  [9, 2],
  [10, 1],
  [12, 1],
];

/** 72 张模式下听 3 筒（牌种 11）的 13 张手牌：123t 456t 789t 99p 2p 4p */
export const TENPAI72_ON_11: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [1, 1],
  [2, 1],
  [3, 1],
  [4, 1],
  [5, 1],
  [6, 1],
  [7, 1],
  [8, 1],
  [9, 2],
  [10, 1],
  [12, 1],
];

/**
 * 构造牌桌：hands 中为 null 的座位从剩余牌堆顺序补 13 张；
 * front 固定排在牌山最前（普通摸牌从前往后），back 固定排在牌尾（杠牌补牌从牌尾）。
 */
export function buildTable(
  suits: readonly SuitName[],
  hands: ReadonlyArray<readonly number[] | null>,
  wallCount: number,
  front: readonly number[] = [],
  back: readonly number[] = [],
): { hands: number[][]; wall: number[] } {
  const rest = remainingDeck(suits).filter((tile) => !front.includes(tile) && !back.includes(tile));
  const out: number[][] = [];
  let i = 0;
  for (const h of hands) {
    if (h) {
      out.push(h.slice());
      continue;
    }
    out.push(rest.slice(i, i + 13));
    i += 13;
  }
  const wallRest = rest.slice(i);
  const middle = Math.max(0, wallCount - front.length - back.length);
  return {
    hands: out,
    wall: [...front, ...wallRest.slice(0, middle), ...back],
  };
}

/** 牌张守恒检查用：收集场上全部实体牌 */
export function allTiles(game: Game): number[] {
  const out: number[] = [];
  for (const p of game.players) {
    out.push(...p.hand);
    for (const m of p.melds) out.push(...m.tiles);
    out.push(...p.discards);
  }
  out.push(...game.wall);
  return out;
}

export function typesOf(actions: readonly Action[]): string[] {
  return actions.map((a) => a.type).sort();
}

export function kindsOf(tiles: readonly number[]): number[] {
  return tiles.map((tile) => Math.floor(tile / 4));
}
