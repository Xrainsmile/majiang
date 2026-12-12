import { describe, expect, it } from 'vitest';
import { SICHUAN_72, SICHUAN_108 } from '../src/engine/rules';
import { Game } from '../src/engine/game';
import { mulberry32 } from '../src/engine/tiles';
import { greedyAction } from '../src/ai/greedy';

function run(cfg: typeof SICHUAN_108, games: number) {
  let gamesWithWinner = 0;
  let totalWins = 0;
  let zimo = 0;
  let gang = 0;
  for (let i = 0; i < games; i += 1) {
    const g = new Game(cfg, 2_000_000 + i, { dealer: i % 4 });
    const rng = mulberry32(31_000 + i);
    let guard = 0;
    while (g.phase !== 'ended') {
      const seat = g.actingSeats()[0];
      g.apply(greedyAction(g, seat, rng));
      guard += 1;
      if (guard > 4000) throw new Error('疑似死循环');
    }
    expect(g.ledger.sum).toBe(0);
    const wins = g.players.filter((p) => p.won).length;
    if (wins > 0) gamesWithWinner += 1;
    totalWins += wins;
    for (const p of g.players) if (p.win?.zimo) zimo += 1;
    gang += g.ledger.txs.filter((t) => t.kind.startsWith('gang')).length;
  }
  return { gamesWithWinner, totalWins, zimo, gang };
}

describe('贪心基线策略（胡牌链路交叉验证）', () => {
  it('108 张：胡牌链路正常且账目守恒', () => {
    const r = run(SICHUAN_108, 300);
    console.log(`[108] 300 局：有胡牌 ${r.gamesWithWinner} 局，胡牌 ${r.totalWins} 次（自摸 ${r.zimo}），杠 ${r.gang} 次`);
    expect(r.gamesWithWinner).toBeGreaterThan(30);
  });

  it('72 张：胡牌链路正常且账目守恒', () => {
    const r = run(SICHUAN_72, 300);
    console.log(`[72] 300 局：有胡牌 ${r.gamesWithWinner} 局，胡牌 ${r.totalWins} 次（自摸 ${r.zimo}），杠 ${r.gang} 次`);
    expect(r.gamesWithWinner).toBeGreaterThan(30);
  });
});
