import type { AIView } from './view';
import type { Game } from '../engine/game';
import { kindOfInstance, suitOf } from '../engine/tiles';

/**
 * 确定性重采样（Determinization）：
 * 把「未见牌」按各家手牌张数与牌山剩余张数分配成一份与公开信息完全一致的假想牌面。
 * - 他家暗牌（含已胡牌玩家的手牌）：从未见牌中抽样；定缺玩家优先少拿缺门牌
 * - 牌山：剩余未见牌随机排列
 * 采样只使用公开信息，不读取真实牌局，因此不会泄露任何暗牌。
 */
export function sampleDeterminization(
  view: AIView,
  rng: () => number,
): { hands: number[][]; wall: number[] } {
  const snap = view.snap;

  // 未见牌池（按牌种计数展开）
  const pool: number[] = [];
  for (let k = 0; k < view.kindTotal; k += 1) {
    for (let c = 0; c < view.unseen[k]; c += 1) pool.push(k);
  }
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }

  // 已被公开占用的实体牌实例
  const used = new Set<number>();
  for (const p of snap.players) {
    for (const t of p.discards) used.add(t);
    for (const m of p.melds) for (const t of m.tiles) used.add(t);
  }
  for (const t of snap.players[view.seat].hand) used.add(t);
  // 抢杠胡：补杠牌已离手且未进副露/弃牌河，实体实例已被占用，不可再分配给他家或牌山
  if (snap.pending && snap.pending.kind === 'qiang') used.add(snap.pending.tile);
  const cursor = new Array<number>(view.kindTotal).fill(0);
  const nextInstance = (kind: number): number => {
    while (cursor[kind] < 4) {
      const inst = kind * 4 + cursor[kind];
      cursor[kind] += 1;
      if (!used.has(inst)) {
        used.add(inst);
        return inst;
      }
    }
    throw new Error(`牌种 ${kind} 没有可用实例`);
  };

  const hands: number[][] = [[], [], [], []];
  hands[view.seat] = snap.players[view.seat].hand.slice();

  for (const p of snap.players) {
    if (p.seat === view.seat) continue;
    const need = p.handSize;
    if (need === 0) continue;
    const dq = snap.cfg.dingque ? p.dingque : -1;
    const picked: number[] = [];

    // 第一轮：尽量拿非缺门牌（定缺玩家手里不该有缺门牌）
    if (dq >= 0) {
      let i = 0;
      while (picked.length < need && i < pool.length) {
        if (suitOf(pool[i]) !== dq) {
          picked.push(pool[i]);
          pool.splice(i, 1);
        } else {
          i += 1;
        }
      }
    }
    // 第二轮：补足剩余张数（不再跳过缺门牌）
    while (picked.length < need && pool.length > 0) {
      picked.push(pool.shift()!);
    }
    hands[p.seat] = picked.map(nextInstance);
  }

  const wall = pool.map(nextInstance);
  return { hands, wall };
}

/** 把采样结果写入克隆牌局，得到可推演的确定性牌局 */
export function determinizeGame(game: Game, view: AIView, rng: () => number): Game {
  const { hands, wall } = sampleDeterminization(view, rng);
  game.determinize(hands, wall);
  return game;
}

/** 校验采样结果与公开信息一致：全场牌种计数 = 可见计数 + 未见分配，且总张数守恒 */
export function verifyDeterminization(
  view: AIView,
  hands: readonly number[][],
  wall: readonly number[],
): boolean {
  const counts = new Array<number>(view.kindTotal).fill(0);
  let total = 0;
  for (const h of hands) {
    for (const t of h) {
      counts[kindOfInstance(t)] += 1;
      total += 1;
    }
  }
  for (const t of wall) {
    counts[kindOfInstance(t)] += 1;
    total += 1;
  }
  // 自身手牌已包含在 hands 里；他家手牌为采样结果；弃牌河与副露为公开牌
  let publicCount = 0;
  for (const p of view.snap.players) {
    for (const t of p.discards) {
      counts[kindOfInstance(t)] += 1;
      publicCount += 1;
    }
    for (const m of p.melds) {
      for (const t of m.tiles) {
        counts[kindOfInstance(t)] += 1;
        publicCount += 1;
      }
    }
  }
  // 抢杠胡中的补杠牌同样属于公开牌，参与守恒校验
  if (view.snap.pending && view.snap.pending.kind === 'qiang') {
    counts[kindOfInstance(view.snap.pending.tile)] += 1;
    publicCount += 1;
  }
  for (let k = 0; k < view.kindTotal; k += 1) {
    if (counts[k] !== 4) return false;
  }
  return total + publicCount === view.kindTotal * 4;
}
