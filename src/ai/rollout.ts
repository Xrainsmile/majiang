import type { Action, Game } from '../engine/game';

/** 推演策略：给定牌局与座位，返回动作 */
export type RolloutPolicy = (game: Game, seat: number) => Action;

export interface RolloutResult {
  /** 推演结束时的四家余额（相对推演起点） */
  readonly balance: readonly number[];
  readonly winners: readonly number[];
  readonly steps: number;
  readonly ended: boolean;
  /** 推演结束时的牌局（用于叶子节点估值） */
  readonly game: Game;
}

/**
 * 用给定策略把牌局推演到结束（或达到步数上限）。
 * 前瞻阶段只需要短程推演：maxSteps 截断时返回当前账目。
 */
export function rollout(game: Game, policy: RolloutPolicy, maxSteps: number): RolloutResult {
  const start = game.ledger.balance.slice();
  let steps = 0;
  while (game.phase !== 'ended' && steps < maxSteps) {
    const seats = game.actingSeats();
    if (seats.length === 0) break;
    const seat = seats[0];
    game.apply(policy(game, seat));
    steps += 1;
  }
  const balance = game.ledger.balance.map((v, i) => v - (start[i] ?? 0));
  return {
    balance,
    winners: game.players.filter((p) => p.won).map((p) => p.seat),
    steps,
    ended: game.phase === 'ended',
    game,
  };
}
