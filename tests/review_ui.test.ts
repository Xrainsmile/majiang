import { describe, expect, it } from 'vitest';
import { SICHUAN_72, type RuleConfig } from '../src/engine/rules';
import { Game } from '../src/engine/game';
import { buildView, legalActionsOfView } from '../src/ai/view';
import { decide, type AILevel } from '../src/ai/levels';
import { reviewGame, stepsFromReplay } from '../src/ai/review';
import { recordFromGame, replayMatch } from '../src/storage/db';

/** 玩家（座位 0）用入门档，其余三家进阶档：保证复盘时能挑出失误手 */
const SEAT_LEVELS: readonly AILevel[] = ['easy', 'medium', 'medium', 'medium'];
const GAME_SEED = 72_001;
const MAX_STEPS = 4000;

/** 四家全部由 AI（合法视图，不透视）打到牌局结束 */
function playWithAI(cfg: RuleConfig, seed: number): Game {
  const game = new Game(cfg, seed, { dealer: 0 });
  let steps = 0;
  while (game.phase !== 'ended') {
    if (steps > MAX_STEPS) throw new Error('牌局未在步数上限内结束');
    const seat = game.actingSeats()[0];
    const view = buildView(game.toSnapshot(seat), seat);
    if (legalActionsOfView(view).length === 0) throw new Error(`座位 ${seat} 在合法视图下没有可选动作`);
    game.apply(decide(view, SEAT_LEVELS[seat], { seed: seed + steps }).action);
    steps += 1;
  }
  return game;
}

describe('牌谱重放与复盘元数据', () => {
  it('72 张牌局：AI 打完 → 记账 → 重放账目一致 → 复盘带手数与手牌', () => {
    const game = playWithAI(SICHUAN_72, GAME_SEED);
    const record = recordFromGame(game, 'easy');
    expect(record.modeId).toBe('sichuan72');
    expect(record.stepsCount).toBe(game.actionLog.length);

    // 重放后的牌局与原局完全一致
    const replay = replayMatch(record);
    expect(replay.phase).toBe('ended');
    expect(replay.seed).toBe(game.seed);
    expect(replay.dealer).toBe(game.dealer);
    expect(replay.swapDirection).toBe(game.swapDirection);
    expect(replay.ledger.balance).toEqual(game.ledger.balance);
    expect(replay.ledger.balance).toEqual(record.balances);
    expect(replay.ledger.txs).toEqual(game.ledger.txs);
    expect(replay.actionLog).toEqual(game.actionLog);
    expect(replay.players.map((p) => p.won)).toEqual(game.players.map((p) => p.won));
    expect(replay.players.map((p) => p.hand)).toEqual(game.players.map((p) => p.hand));
    expect(replay.players.map((p) => p.discards)).toEqual(game.players.map((p) => p.discards));

    // 复盘：每条失误手都带手数、手牌与中文牌名说明
    const steps = stepsFromReplay(replay, 0);
    expect(steps.length).toBeGreaterThan(0);
    const items = reviewGame(steps, 3, { rollouts: 20, depth: 8, timeBudgetMs: 20, seed: 4242 });
    expect(items.length).toBeGreaterThan(0);
    expect(items.length).toBeLessThanOrEqual(3);
    for (const item of items) {
      expect(item.stepIndex).toBeGreaterThanOrEqual(1);
      expect(item.stepIndex).toBeLessThanOrEqual(steps.length);
      const step = steps[item.stepIndex! - 1];
      expect(step.action).toEqual(item.action);
      expect(item.hand).toEqual(step.snapshot.players[step.seat].hand);
      expect(item.hand!.length).toBeGreaterThan(0);
      expect(item.verdict.length).toBeGreaterThan(0);
      expect(item.note).toMatch(/[一二三四五六七八九][万条筒]/);
      expect(item.note).not.toMatch(/向听|进张|危险度|期望|牌种/);
    }
    for (let i = 1; i < items.length; i += 1) {
      expect(items[i - 1].stepIndex!).toBeLessThan(items[i].stepIndex!);
    }
  });
});
