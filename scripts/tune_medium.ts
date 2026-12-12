import { SICHUAN_72, SICHUAN_108 } from '../src/engine/rules';
import { Game } from '../src/engine/game';
import { buildView } from '../src/ai/view';
import { decide } from '../src/ai/levels';

/**
 * 进阶档与入门档的对战扫描：定位防守权重/进攻权重的合理区间。
 * 用法：npx vite-node scripts/tune_medium.ts [局数]
 */
const games = Number(process.argv[2] ?? 60);

function duel(cfg: typeof SICHUAN_108, a: 'easy' | 'medium', b: 'easy' | 'medium'): number {
  let scoreA = 0;
  for (let i = 0; i < games; i += 1) {
    const g = new Game(cfg, 7_000_000 + i, { dealer: i % 4 });
    const levels = [a, b, a, b] as const;
    let guard = 0;
    while (g.phase !== 'ended' && guard < 4000) {
      const seat = g.actingSeats()[0];
      g.apply(decide(buildView(g.toSnapshot(seat), seat), levels[seat], { seed: i * 97 + guard }).action);
      guard += 1;
    }
    for (const s of [0, 2]) scoreA += g.ledger.balance[s];
  }
  return scoreA / (games * 2);
}

for (const cfg of [SICHUAN_108, SICHUAN_72]) {
  console.log(`[${cfg.id}] medium vs easy 场均 ${duel(cfg, 'medium', 'easy').toFixed(0)}`);
}
