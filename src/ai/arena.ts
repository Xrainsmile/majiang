import type { RuleConfig } from '../engine/rules';
import { Game } from '../engine/game';
import { buildView } from './view';
import { decide, type AILevel, type AIOptions } from './levels';

/** 座位 → 难度档位 */
export type SeatLevels = readonly [AILevel, AILevel, AILevel, AILevel];

export interface ArenaOptions extends AIOptions {
  /** 起步虚拟豆 */
  readonly startScore?: number;
}

export interface SeatStats {
  readonly seat: number;
  readonly level: AILevel;
  readonly score: number;
  readonly games: number;
  readonly wins: number;
  readonly zimo: number;
  readonly dealIn: number;
  readonly gangIncome: number;
  /** 场均得分 */
  readonly avgScore: number;
  /** 胡牌率 */
  readonly winRate: number;
  /** 放炮率 */
  readonly dealInRate: number;
  /** 平均胡牌番数 */
  readonly avgFan: number;
}

export interface ArenaResult {
  readonly cfg: RuleConfig;
  readonly games: number;
  readonly seats: readonly SeatStats[];
  /** 所有座位得分之和（应为 0） */
  readonly total: number;
  readonly avgSteps: number;
  readonly elapsedMs: number;
}

/**
 * 自博弈评测：四个座位各自指定难度档位，跑 N 局并汇总战绩。
 * 用于验证强度梯度与定位引擎缺陷。
 */
export function runArena(
  cfg: RuleConfig,
  levels: SeatLevels,
  games: number,
  opts: ArenaOptions = {},
): ArenaResult {
  const t0 = Date.now();
  const acc = levels.map((level, seat) => ({
    seat,
    level,
    score: 0,
    games,
    wins: 0,
    zimo: 0,
    dealIn: 0,
    gangIncome: 0,
    fanSum: 0,
  }));
  let steps = 0;

  for (let i = 0; i < games; i += 1) {
    // 每局轮换座位，消除座位/庄位偏差
    const rotate = i % 4;
    const g = new Game(cfg, 1_000_000 + i * 7919, { dealer: rotate });
    let guard = 0;
    while (g.phase !== 'ended') {
      const seat = g.actingSeats()[0];
      const view = buildView(g.toSnapshot(seat), seat);
      const decision = decide(view, levels[seat], { ...opts, seed: (opts.seed ?? 0) + i * 131 + guard });
      g.apply(decision.action);
      guard += 1;
      steps += 1;
      if (guard > 4000) throw new Error('疑似死循环');
    }
    for (const p of g.players) {
      const a = acc[p.seat];
      a.score += g.ledger.balance[p.seat];
      if (p.won) {
        a.wins += 1;
        if (p.win?.zimo) a.zimo += 1;
        a.fanSum += p.win?.fan.fan ?? 0;
      }
      if (p.win && !p.win.zimo && p.win.from >= 0) acc[p.win.from].dealIn += 1;
      a.gangIncome += g.ledger.txs
        .filter((tx) => tx.to === p.seat && tx.kind.startsWith('gang'))
        .reduce((s, tx) => s + tx.amount, 0);
    }
  }

  const seats: SeatStats[] = acc.map((a) => ({
    seat: a.seat,
    level: a.level,
    score: a.score,
    games: a.games,
    wins: a.wins,
    zimo: a.zimo,
    dealIn: a.dealIn,
    gangIncome: a.gangIncome,
    avgScore: a.score / a.games,
    winRate: a.wins / a.games,
    dealInRate: a.dealIn / a.games,
    avgFan: a.wins > 0 ? a.fanSum / a.wins : 0,
  }));

  return {
    cfg,
    games,
    seats,
    total: seats.reduce((s, x) => s + x.score, 0),
    avgSteps: steps / games,
    elapsedMs: Date.now() - t0,
  };
}

/** 按难度档位汇总（把同档位座位的战绩合并） */
export function byLevel(result: ArenaResult): Record<AILevel, SeatStats> {
  const out = {} as Record<AILevel, SeatStats>;
  for (const level of ['easy', 'medium', 'master'] as const) {
    const group = result.seats.filter((s) => s.level === level);
    if (group.length === 0) continue;
    const games = group.reduce((s, x) => s + x.games, 0);
    const wins = group.reduce((s, x) => s + x.wins, 0);
    const score = group.reduce((s, x) => s + x.score, 0);
    const fanSum = group.reduce((s, x) => s + x.avgFan * x.wins, 0);
    out[level] = {
      seat: -1,
      level,
      score,
      games,
      wins,
      zimo: group.reduce((s, x) => s + x.zimo, 0),
      dealIn: group.reduce((s, x) => s + x.dealIn, 0),
      gangIncome: group.reduce((s, x) => s + x.gangIncome, 0),
      avgScore: score / games,
      winRate: wins / games,
      dealInRate: group.reduce((s, x) => s + x.dealIn, 0) / games,
      avgFan: wins > 0 ? fanSum / wins : 0,
    };
  }
  return out;
}
