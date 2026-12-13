import { describe, expect, it } from 'vitest';
import { SICHUAN_72, SICHUAN_108 } from '../src/engine/rules';
import { byLevel, runArena } from '../src/ai/arena';

const LEVELS = ['easy', 'medium', 'master', 'master'] as const;
const OPTS = { rollouts: 60, depth: 12, timeBudgetMs: 40, seed: 20261127 };

// 推演有 40ms 时限，固定种子也可能因机器负载产生分差。
const MAX_SCORE_DRIFT = 100;

/** 固定种子和局数下的强度回归参考值。 */
const BASELINE: Record<string, Record<string, number>> = {
  sichuan108: { easy: -201, medium: 27, master: 87 },
  sichuan72: { easy: -84, medium: -27, master: 56 },
} as const;

function fmt(n: number): string {
  return n.toFixed(0).padStart(6);
}

describe('自博弈评测（阶段 2 验收）', () => {
  for (const cfg of [SICHUAN_108, SICHUAN_72]) {
    it(cfg.name + '：大师 > 进阶 > 入门，账目守恒', () => {
      const games = cfg.id === 'sichuan72' ? 240 : 120;
      const r = runArena(cfg, LEVELS, games, OPTS);
      const lv = byLevel(r);
      const lines = Object.values(lv).map(
        (s) =>
          '  ' +
          s.level.padEnd(6) +
          ' 场均 ' +
          fmt(s.avgScore) +
          '  胡牌率 ' +
          (s.winRate * 100).toFixed(1) +
          '%  放炮率 ' +
          (s.dealInRate * 100).toFixed(1) +
          '%  均番 ' +
          s.avgFan.toFixed(2),
      );
      console.log(
        '[' +
          cfg.id +
          '] ' +
          r.games +
          ' 局，' +
          (r.elapsedMs / 1000).toFixed(1) +
          's，平均 ' +
          r.avgSteps.toFixed(0) +
          ' 步/局\n' +
          lines.join('\n'),
      );
      expect(r.total).toBe(0);
      expect(lv.master.avgScore).toBeGreaterThan(lv.medium.avgScore);
      expect(lv.medium.avgScore).toBeGreaterThan(lv.easy.avgScore);
      // 大师档放炮率应低于入门档（防守生效）
      expect(lv.master.dealInRate).toBeLessThan(lv.easy.dealInRate);
      // 与基线偏差过大说明策略或引擎行为发生非预期变化
      for (const level of ['easy', 'medium', 'master'] as const) {
        expect(Math.abs(lv[level].avgScore - BASELINE[cfg.id][level])).toBeLessThan(MAX_SCORE_DRIFT);
      }
    });
  }
});
