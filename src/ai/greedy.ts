import type { Action, Game } from '../engine/game';
import { countsOfInstances, kindOfInstance, suitOf } from '../engine/tiles';
import { shanten } from '../engine/shanten';

/** 手牌中某牌种的「邻接度」：同种 + 相邻种张数，越小越孤立 */
function isolation(counts: readonly number[], kind: number): number {
  const rank = kind % 9;
  let score = counts[kind] * 2;
  if (rank > 0) score += counts[kind - 1];
  if (rank < 8) score += counts[kind + 1];
  if (rank > 1) score += counts[kind - 2] * 0.5;
  if (rank < 7) score += counts[kind + 2] * 0.5;
  return score;
}

/** 换三张：优先换出张数最少的花色 */
function pickSwap(game: Game, seat: number): number[] {
  const hand = game.players[seat].hand;
  const bySuit = new Map<number, number[]>();
  for (const tile of hand) {
    const s = suitOf(kindOfInstance(tile));
    const list = bySuit.get(s);
    if (list) list.push(tile);
    else bySuit.set(s, [tile]);
  }
  const suits = [...bySuit.entries()].filter(([, list]) => list.length >= 3);
  if (suits.length === 0) return game.legalSwapSets(seat)[0];
  suits.sort((a, b) => a[1].length - b[1].length);
  const list = suits[0][1];
  // 同花色内优先换孤立牌
  const counts = countsOfInstances(list, game.kindTotal);
  const sorted = list
    .slice()
    .sort((a, b) => isolation(counts, kindOfInstance(a)) - isolation(counts, kindOfInstance(b)));
  return sorted.slice(0, 3);
}

/** 定缺：选张数最少的花色 */
function pickDingque(game: Game, seat: number): number {
  const counts = new Array<number>(game.cfg.suits.length).fill(0);
  for (const tile of game.players[seat].hand) counts[suitOf(kindOfInstance(tile))] += 1;
  let best = 0;
  for (let s = 1; s < counts.length; s += 1) if (counts[s] < counts[best]) best = s;
  return best;
}

/** 贪心基线策略：能胡就胡；否则打出后向听数最小、且最孤立的牌 */
export function greedyAction(game: Game, seat: number, rng: () => number): Action {
  const acts = game.legalActionsFor(seat);
  if (acts.length === 0) throw new Error(`座位 ${seat} 当前没有合法动作`);

  const hu = acts.find((a) => a.type === 'zimo' || a.type === 'ron');
  if (hu) return hu;

  if (game.phase === 'swap') return { type: 'swap', seat, tiles: pickSwap(game, seat) };
  if (game.phase === 'dingque') return { type: 'dingque', seat, suit: pickDingque(game, seat) };

  const discards = acts.filter((a) => a.type === 'discard');
  if (discards.length === 0) return acts.find((a) => a.type === 'pass') ?? acts[0];

  const player = game.players[seat];
  const counts = countsOfInstances(player.hand, game.kindTotal);
  const melds = player.melds.length;

  let best: Action = discards[0];
  let bestKey = Number.POSITIVE_INFINITY;
  let bestIso = Number.POSITIVE_INFINITY;
  for (const act of discards) {
    if (act.type !== 'discard') continue;
    const kind = kindOfInstance(act.tile);
    // 缺门牌必须优先打出
    const dqPenalty = game.cfg.dingque && player.dingque >= 0 && suitOf(kind) === player.dingque ? -100 : 0;
    counts[kind] -= 1;
    const s = shanten(counts, melds) + dqPenalty;
    counts[kind] += 1;
    const iso = isolation(counts, kind) + rng() * 0.01;
    if (s < bestKey || (s === bestKey && iso < bestIso)) {
      bestKey = s;
      bestIso = iso;
      best = act;
    }
  }
  return best;
}
