/**
 * ============================================================
 *  自动跑 N 局回归测试
 *  
 *  使用 GameController 的 fullAIMode（四家全 AI），aiDelay=0（同步执行），
 *  用固定种子保证确定性，自动跑完 N 局完整对局。
 *  
 *  验证项目：
 *    1. 不崩溃、不死循环（回合数上限守卫）
 *    2. 每局必须到达 GameOver 阶段
 *    3. 得分零和（胡牌得分 + 杠分结算，总分之和 = 0）
 *    4. 手牌合法性（发牌后每人手牌 + 副露 + 出牌 + 牌山 = 72）
 *    5. 胡牌人数 ≤ 3
 *    6. 结算对象存在且合法
 *    7. 相同种子跑两次结果完全一致（确定性验证）
 * ============================================================
 */
import { describe, it, expect } from 'vitest';
import { GameController, GameEvent } from '../core/GameController';
import { GamePhase, TOTAL_TILES, PLAYER_COUNT } from '../core/types';

// ============================================================
//  配置
// ============================================================

/** 回归测试局数 */
const NUM_ROUNDS = 50;

/** 安全回合上限（防死循环），72 张牌最多打 72 回合 + 一些余量 */
const MAX_TURNS = 200;

/** 固定种子列表（确定性测试用） */
const SEEDS = Array.from({ length: NUM_ROUNDS }, (_, i) => 10001 + i * 137);

// ============================================================
//  辅助函数
// ============================================================

interface RoundResult {
  seed: number;
  phase: GamePhase;
  turnCount: number;
  huCount: number;
  scores: number[];
  wallRemaining: number;
  /** 是否流局 */
  isLiuJu: boolean;
  /** 各玩家手牌+副露总牌数 */
  playerTileCounts: number[];
  /** 总牌数验证（手牌+副露+出牌+牌山） */
  totalTileCount: number;
  /** 结算是否存在 */
  hasSettlement: boolean;
  /** 胡牌明细数 */
  huResultCount: number;
  /** 杠结算数 */
  gangResultCount: number;
}

/**
 * 运行一局全 AI 对局，返回结果摘要
 */
function runOneRound(seed: number, enableLog = false): RoundResult {
  const ctrl = new GameController(0);     // 0 延迟 = 同步
  ctrl.setFullAIMode(true);               // 四家全 AI
  ctrl.setSeed(seed);
  if (!enableLog) {
    // 禁用日志减少噪音（通过覆盖 enableLog 属性）
    (ctrl as any).enableLog = false;
  }

  // 开局
  ctrl.startNewRound(0);
  ctrl.confirmDice();

  // 获取最终状态
  const state = ctrl.getState();
  const settlement = ctrl.getSettlement();

  // 统计牌数
  // 注意：点炮胡时，被胡的那张牌从出牌者 discards 中移除，
  // 但不加入胡牌者的 hand/melds，所以需要额外加回点炮胡的牌数
  let totalTiles = state.wall.length;
  const playerTileCounts: number[] = [];
  for (const p of state.players) {
    const playerTiles = p.hand.length + p.melds.reduce((sum, m) => sum + m.tiles.length, 0);
    playerTileCounts.push(playerTiles);
    totalTiles += p.hand.length;
    totalTiles += p.discards.length;
    totalTiles += p.melds.reduce((sum, m) => sum + m.tiles.length, 0);
  }
  // 点炮胡的牌已从 discards 移除但未进 hand/melds，需补回
  const dianPaoCount = state.huResults.filter(hr => !hr.isSelfDraw).length;
  totalTiles += dianPaoCount;

  const isLiuJu = state.huCount < 3 && state.wall.length === 0;

  return {
    seed,
    phase: state.phase,
    turnCount: state.turnCount,
    huCount: state.huCount,
    scores: state.players.map(p => p.score),
    wallRemaining: state.wall.length,
    isLiuJu,
    playerTileCounts,
    totalTileCount: totalTiles,
    hasSettlement: settlement !== null,
    huResultCount: settlement?.huResults.length ?? 0,
    gangResultCount: settlement?.gangResults.length ?? 0,
  };
}

// ============================================================
//  测试
// ============================================================

describe('回归测试：自动跑 N 局', () => {

  // ----------------------------------------------------------
  //  核心回归：N 局全部通过
  // ----------------------------------------------------------

  const results: RoundResult[] = [];

  // 预先跑完所有局（在 describe 块级别运行一次）
  for (let i = 0; i < NUM_ROUNDS; i++) {
    results.push(runOneRound(SEEDS[i]));
  }

  it(`${NUM_ROUNDS} 局全部到达 GameOver 阶段（不崩溃不死循环）`, () => {
    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      expect(r.phase, `第 ${i + 1} 局(seed=${r.seed}) 阶段应为 GameOver`).toBe(GamePhase.GameOver);
    }
  });

  it(`${NUM_ROUNDS} 局回合数均未超过安全上限 ${MAX_TURNS}`, () => {
    for (const r of results) {
      expect(r.turnCount, `seed=${r.seed} 回合数=${r.turnCount}`).toBeLessThanOrEqual(MAX_TURNS);
    }
  });

  it(`${NUM_ROUNDS} 局得分零和（胡+杠得分之和 = 0）`, () => {
    for (const r of results) {
      const total = r.scores.reduce((s, v) => s + v, 0);
      expect(total, `seed=${r.seed} 总分=${total} scores=${JSON.stringify(r.scores)}`).toBe(0);
    }
  });

  it(`${NUM_ROUNDS} 局胡牌人数 ≤ 3`, () => {
    for (const r of results) {
      expect(r.huCount, `seed=${r.seed} 胡牌数=${r.huCount}`).toBeLessThanOrEqual(3);
    }
  });

  it(`${NUM_ROUNDS} 局总牌数一致 (= ${TOTAL_TILES})`, () => {
    for (const r of results) {
      expect(r.totalTileCount, `seed=${r.seed} totalTiles=${r.totalTileCount}`).toBe(TOTAL_TILES);
    }
  });

  it(`${NUM_ROUNDS} 局均有结算结果`, () => {
    for (const r of results) {
      expect(r.hasSettlement, `seed=${r.seed} 无结算`).toBe(true);
    }
  });

  // ----------------------------------------------------------
  //  确定性验证：相同种子跑两次结果一致
  // ----------------------------------------------------------

  it('相同种子跑两次，得分和回合数完全一致', () => {
    // 取 10 个种子做确定性验证
    const deterministicSeeds = SEEDS.slice(0, 10);
    for (const seed of deterministicSeeds) {
      const r1 = runOneRound(seed);
      const r2 = runOneRound(seed);
      expect(r1.scores, `seed=${seed} 第一次 scores`).toEqual(r2.scores);
      expect(r1.turnCount, `seed=${seed} 第一次 turnCount`).toBe(r2.turnCount);
      expect(r1.huCount, `seed=${seed} 第一次 huCount`).toBe(r2.huCount);
      expect(r1.wallRemaining, `seed=${seed} 第一次 wallRemaining`).toBe(r2.wallRemaining);
    }
  });

  // ----------------------------------------------------------
  //  统计摘要（非断言，输出信息方便分析）
  // ----------------------------------------------------------

  it('输出统计摘要', () => {
    let totalTurns = 0;
    let totalHu = 0;
    let liuJuCount = 0;
    let maxTurns = 0;
    let minTurns = Infinity;

    for (const r of results) {
      totalTurns += r.turnCount;
      totalHu += r.huCount;
      if (r.isLiuJu) liuJuCount++;
      maxTurns = Math.max(maxTurns, r.turnCount);
      minTurns = Math.min(minTurns, r.turnCount);
    }

    const summary = {
      总局数: NUM_ROUNDS,
      平均回合数: (totalTurns / NUM_ROUNDS).toFixed(1),
      最大回合数: maxTurns,
      最小回合数: minTurns,
      平均胡牌数: (totalHu / NUM_ROUNDS).toFixed(2),
      流局次数: liuJuCount,
      流局率: `${((liuJuCount / NUM_ROUNDS) * 100).toFixed(1)}%`,
    };

    console.log('\n📊 回归测试统计摘要:');
    console.table(summary);

    // 这个测试只打印，总是通过
    expect(true).toBe(true);
  });
});

// ============================================================
//  单独的边界测试
// ============================================================

describe('边界场景', () => {
  it('极小种子（seed=1）能正常跑完', () => {
    const r = runOneRound(1);
    expect(r.phase).toBe(GamePhase.GameOver);
    expect(r.scores.reduce((s, v) => s + v, 0)).toBe(0);
  });

  it('极大种子（seed=2147483645）能正常跑完', () => {
    const r = runOneRound(2147483645);
    expect(r.phase).toBe(GamePhase.GameOver);
    expect(r.scores.reduce((s, v) => s + v, 0)).toBe(0);
  });

  it('连续多局（同一 controller 跑 5 局）状态正确重置', () => {
    const ctrl = new GameController(0);
    ctrl.setFullAIMode(true);
    (ctrl as any).enableLog = false;

    for (let i = 0; i < 5; i++) {
      ctrl.setSeed(42 + i);
      ctrl.startNewRound(0);
      ctrl.confirmDice();

      const state = ctrl.getState();
      expect(state.phase, `第 ${i + 1} 局未到 GameOver`).toBe(GamePhase.GameOver);
      expect(state.turnCount, `第 ${i + 1} 局回合数`).toBeGreaterThan(0);
      expect(state.players.map(p => p.score).reduce((s, v) => s + v, 0), `第 ${i + 1} 局零和`).toBe(0);
    }
  });

  it('不同庄家（0~3）都能正常跑完', () => {
    for (let dealer = 0; dealer < PLAYER_COUNT; dealer++) {
      const ctrl = new GameController(0);
      ctrl.setFullAIMode(true);
      ctrl.setSeed(99999);
      (ctrl as any).enableLog = false;

      ctrl.startNewRound(dealer);
      ctrl.confirmDice();

      const state = ctrl.getState();
      expect(state.phase, `庄家=${dealer} 未到 GameOver`).toBe(GamePhase.GameOver);
      expect(state.players.map(p => p.score).reduce((s, v) => s + v, 0)).toBe(0);
    }
  });
});
