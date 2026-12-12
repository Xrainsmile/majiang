import type { Action, Game } from '../engine/game';

/** 随机合法策略：用于压力模拟与死锁检测，不具备牌力 */
export function randomAction(game: Game, seat: number, rng: () => number): Action {
  const acts = game.legalActionsFor(seat);
  if (acts.length === 0) throw new Error(`座位 ${seat} 当前没有合法动作`);
  return acts[Math.floor(rng() * acts.length)];
}

export interface SimResult {
  readonly steps: number;
  readonly balances: number[];
  readonly winners: number;
  readonly reason: string;
}

/** 用随机策略打完整局；出现死锁/死循环直接抛错 */
export function playRandomGame(game: Game, rng: () => number, maxSteps = 4000): SimResult {
  let steps = 0;
  while (game.phase !== 'ended') {
    const seats = game.actingSeats();
    if (seats.length === 0) throw new Error('牌局未结束但无人可行动（疑似死锁）');
    for (const s of seats) {
      if (game.players[s].won) throw new Error(`已胡牌的座位 ${s} 仍在行动`);
    }
    const seat = seats[Math.floor(rng() * seats.length)];
    game.apply(randomAction(game, seat, rng));
    steps += 1;
    if (steps > maxSteps) throw new Error('超出步数上限（疑似死循环）');
  }
  const end = game.events[game.events.length - 1];
  return {
    steps,
    balances: game.ledger.balance.slice(),
    winners: game.winnerCount(),
    reason: end && end.t === 'end' ? end.reason : 'unknown',
  };
}
