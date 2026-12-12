import type { Action, Game } from '../engine/game';
import { countsOfInstances, kindOfInstance, suitOf } from '../engine/tiles';
import { shanten } from '../engine/shanten';

/** 牌种保留价值：自身张数 + 相邻张数（仅同花色），用于快速挑弃牌 */
function keepValue(counts: readonly number[], kind: number): number {
  const rank = kind % 9;
  let v = counts[kind] * 2.5;
  if (rank > 0) v += counts[kind - 1];
  if (rank < 8) v += counts[kind + 1];
  if (rank > 1) v += counts[kind - 2] * 0.4;
  if (rank < 7) v += counts[kind + 2] * 0.4;
  return v;
}

/**
 * 推演用快速策略：能胡就胡；否则按保留价值（或向听数）挑弃牌。
 * 不做防守、不算番，用于蒙特卡洛前瞻内部的对手与自身模拟。
 */
export function fastPolicy(game: Game, seat: number, useShanten = false): Action {
  const acts = game.legalActionsFor(seat);
  if (acts.length === 0) throw new Error(`座位 ${seat} 没有合法动作`);

  const hu = acts.find((a) => a.type === 'zimo' || a.type === 'ron');
  if (hu) return hu;

  if (game.phase === 'swap') {
    const sets = game.legalSwapSets(seat);
    return { type: 'swap', seat, tiles: sets[0] };
  }
  if (game.phase === 'dingque') {
    const counts = new Array<number>(game.cfg.suits.length).fill(0);
    for (const tile of game.players[seat].hand) counts[suitOf(kindOfInstance(tile))] += 1;
    let best = 0;
    for (let s = 1; s < counts.length; s += 1) if (counts[s] < counts[best]) best = s;
    return { type: 'dingque', seat, suit: best };
  }

  const pl = game.players[seat];
  const counts = countsOfInstances(pl.hand, game.kindTotal);
  const dq = game.cfg.dingque ? pl.dingque : -1;
  const openMelds = pl.melds.length;

  // 碰/杠不无脑必选：碰只在降向听或对子多时成立，杠不拆已听牌
  const pong = acts.find((a) => a.type === 'pong');
  if (pong) {
    const pend = game.pending;
    const kind = pend && pend.kind === 'claims' ? kindOfInstance(pend.tile) : -1;
    if (kind >= 0 && counts[kind] >= 2) {
      const now = shanten(counts, openMelds);
      const after = counts.slice();
      after[kind] -= 2;
      let next = 99;
      for (let k = 0; k < after.length; k += 1) {
        if (after[k] === 0) continue;
        after[k] -= 1;
        next = Math.min(next, shanten(after, openMelds + 1));
        after[k] += 1;
      }
      let pairs = 0;
      for (const c of counts) pairs += Math.floor(c / 2);
      if (next < now || pairs >= 3) return pong;
    }
  }
  const gang = acts.find((a) => a.type === 'an_gang' || a.type === 'bu_gang' || a.type === 'ming_gang');
  if (gang) {
    const pend = game.pending;
    const kind =
      gang.type === 'ming_gang'
        ? pend && pend.kind === 'claims'
          ? kindOfInstance(pend.tile)
          : -1
        : gang.kind;
    if (kind >= 0) {
      const now = shanten(counts, openMelds);
      const after = counts.slice();
      let melds = openMelds;
      if (gang.type === 'ming_gang') {
        after[kind] -= 3;
        melds += 1;
      } else if (gang.type === 'an_gang') {
        after[kind] -= 4;
        melds += 1;
      } else {
        after[kind] -= 1;
      }
      const next = shanten(after, melds);
      // 已听牌时杠后必须仍听牌；未听牌时不得劣化向听
      if (now === 0 ? next === 0 : next <= now) return gang;
    }
  }

  const discards = acts.filter((a) => a.type === 'discard');
  if (discards.length === 0) return acts.find((a) => a.type === 'pass') ?? acts[0];

  let best = discards[0];
  let bestScore = Number.POSITIVE_INFINITY;
  for (const act of discards) {
    if (act.type !== 'discard') continue;
    const kind = kindOfInstance(act.tile);
    let score: number;
    if (dq >= 0 && suitOf(kind) === dq) {
      score = -1000; // 缺门牌优先打出
    } else if (useShanten) {
      counts[kind] -= 1;
      score = shanten(counts, pl.melds.length) * 10 + keepValue(counts, kind);
      counts[kind] += 1;
    } else {
      score = keepValue(counts, kind);
    }
    if (score < bestScore) {
      bestScore = score;
      best = act;
    }
  }
  return best;
}
