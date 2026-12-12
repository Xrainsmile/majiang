import { SICHUAN_72, SICHUAN_108 } from '../src/engine/rules';
import { byLevel, runArena } from '../src/ai/arena';

/**
 * 自博弈强度基准：大师 / 进阶 / 入门 混编对战。
 * 用法：npx vite-node scripts/arena_bench.ts [局数] [rollouts] [depth] [timeBudgetMs]
 */
const games = Number(process.argv[2] ?? 200);
const rollouts = Number(process.argv[3] ?? 120);
const depth = Number(process.argv[4] ?? 16);
const timeBudgetMs = Number(process.argv[5] ?? 80);

for (const cfg of [SICHUAN_108, SICHUAN_72]) {
  const r = runArena(cfg, ['easy', 'medium', 'master', 'master'], games, {
    rollouts,
    depth,
    timeBudgetMs,
    seed: 20261127,
  });
  const lv = byLevel(r);
  console.log(
    `[${cfg.id}] ${r.games} 局，${(r.elapsedMs / 1000).toFixed(1)}s，平均 ${r.avgSteps.toFixed(0)} 步/局，总和 ${r.total}`,
  );
  for (const s of Object.values(lv)) {
    console.log(
      `  ${s.level.padEnd(6)} 场均 ${s.avgScore.toFixed(0).padStart(6)}  胡牌率 ${(s.winRate * 100).toFixed(1)}%  放炮率 ${(s.dealInRate * 100).toFixed(1)}%  均番 ${s.avgFan.toFixed(2)}`,
    );
  }
}
