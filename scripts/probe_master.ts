import { SICHUAN_72, SICHUAN_108 } from '../src/engine/rules';
import { Game } from '../src/engine/game';
import { buildView } from '../src/ai/view';
import { decide } from '../src/ai/levels';

const BUDGETS = [
  { label: '评测预算', rollouts: 80, depth: 14, timeBudgetMs: 60 },
  { label: '生产预算', rollouts: 300, depth: 18, timeBudgetMs: 250 },
];

for (const cfg of [SICHUAN_108, SICHUAN_72]) {
  for (const budget of BUDGETS) {
    const g = new Game(cfg, 2024, { dealer: 0 });
    let steps = 0;
    let printed = 0;
    while (g.phase !== 'ended' && steps < 120 && printed < 3) {
      const seat = g.actingSeats()[0];
      const view = buildView(g.toSnapshot(seat), seat);
      const d = decide(view, 'master', { ...budget, seed: 500 + steps });
      if (steps % 12 === 0) {
        printed += 1;
        console.log(
          '[' + cfg.id + '] ' + budget.label + ' step=' + steps + ' seat=' + seat + ' 动作=' + d.action.type +
            ' 耗时=' + d.elapsedMs + 'ms 候选=' + d.candidates.length,
        );
        for (const c of d.candidates.slice(0, 4)) {
          console.log('    ' + c.action.type + ' 分数=' + c.score.toFixed(0) + ' 概率=' + c.prob.toFixed(2) + ' | ' + c.note);
        }
      }
      g.apply(d.action);
      steps += 1;
    }
  }
}
