/**
 * ============================================================
 *  回归测试 CLI 脚本
 *  
 *  用法：
 *    npx tsx scripts/run_regression.ts [局数] [--verbose]
 *  
 *  示例：
 *    npx tsx scripts/run_regression.ts          # 默认跑 100 局
 *    npx tsx scripts/run_regression.ts 500       # 跑 500 局
 *    npx tsx scripts/run_regression.ts 10 --verbose  # 10 局 + 详细输出
 * ============================================================
 */

// 直接 import 源码（tsx 支持 TS 直接执行）
import { GameController } from '../src/core/GameController';
import { GamePhase, TOTAL_TILES } from '../src/core/types';

// ============================================================
//  参数解析
// ============================================================

const args = process.argv.slice(2);
const verbose = args.includes('--verbose');
const numArg = args.find(a => !a.startsWith('--'));
const NUM_ROUNDS = numArg ? parseInt(numArg, 10) : 100;

if (isNaN(NUM_ROUNDS) || NUM_ROUNDS <= 0) {
  console.error('❌ 无效局数。用法: npx tsx scripts/run_regression.ts [局数] [--verbose]');
  process.exit(1);
}

// ============================================================
//  核心
// ============================================================

interface RoundResult {
  seed: number;
  phase: GamePhase;
  turnCount: number;
  huCount: number;
  scores: number[];
  wallRemaining: number;
  isLiuJu: boolean;
  totalTileCount: number;
  durationMs: number;
}

function runOneRound(seed: number, enableLog: boolean): RoundResult {
  const t0 = performance.now();
  const ctrl = new GameController(0);
  ctrl.setFullAIMode(true);
  ctrl.setSeed(seed);
  if (!enableLog) {
    (ctrl as any).enableLog = false;
  }

  ctrl.startNewRound(0);
  ctrl.confirmDice();

  const state = ctrl.getState();
  const durationMs = performance.now() - t0;

  // 牌数统计
  let totalTiles = state.wall.length;
  for (const p of state.players) {
    totalTiles += p.hand.length;
    totalTiles += p.discards.length;
    totalTiles += p.melds.reduce((sum, m) => sum + m.tiles.length, 0);
  }
  // 补回点炮胡移除的牌
  const dianPaoCount = state.huResults.filter(hr => !hr.isSelfDraw).length;
  totalTiles += dianPaoCount;

  return {
    seed,
    phase: state.phase,
    turnCount: state.turnCount,
    huCount: state.huCount,
    scores: state.players.map(p => p.score),
    wallRemaining: state.wall.length,
    isLiuJu: state.huCount < 3 && state.wall.length === 0,
    totalTileCount: totalTiles,
    durationMs,
  };
}

// ============================================================
//  主流程
// ============================================================

console.log(`\n🀄 四川麻将回归测试 — 共 ${NUM_ROUNDS} 局\n`);

let passed = 0;
let failed = 0;
let totalTurns = 0;
let totalHu = 0;
let liuJuCount = 0;
let maxTurns = 0;
let minTurns = Infinity;
let totalDuration = 0;
const errors: string[] = [];

for (let i = 0; i < NUM_ROUNDS; i++) {
  const seed = 10001 + i * 137;
  const r = runOneRound(seed, verbose);
  totalDuration += r.durationMs;

  const checks: string[] = [];

  // 检查 1: 到达 GameOver
  if (r.phase !== GamePhase.GameOver) {
    checks.push(`阶段=${r.phase}, 期望 GameOver`);
  }

  // 检查 2: 回合数上限
  if (r.turnCount > 200) {
    checks.push(`回合数=${r.turnCount} 超限`);
  }

  // 检查 3: 零和
  const scoreSum = r.scores.reduce((s, v) => s + v, 0);
  if (scoreSum !== 0) {
    checks.push(`得分不零和: ${JSON.stringify(r.scores)} 和=${scoreSum}`);
  }

  // 检查 4: 胡牌数
  if (r.huCount > 3) {
    checks.push(`胡牌数=${r.huCount} 超限`);
  }

  // 检查 5: 牌数
  if (r.totalTileCount !== TOTAL_TILES) {
    checks.push(`总牌数=${r.totalTileCount} ≠ ${TOTAL_TILES}`);
  }

  if (checks.length === 0) {
    passed++;
    if (verbose) {
      console.log(
        `  ✅ #${String(i + 1).padStart(4)} seed=${seed} ` +
        `turns=${r.turnCount} hu=${r.huCount} ` +
        `scores=[${r.scores.join(',')}] ` +
        `${r.durationMs.toFixed(1)}ms`
      );
    }
  } else {
    failed++;
    const msg = `  ❌ #${i + 1} seed=${seed}: ${checks.join('; ')}`;
    errors.push(msg);
    console.log(msg);
  }

  totalTurns += r.turnCount;
  totalHu += r.huCount;
  if (r.isLiuJu) liuJuCount++;
  maxTurns = Math.max(maxTurns, r.turnCount);
  minTurns = Math.min(minTurns, r.turnCount);
}

// ============================================================
//  统计输出
// ============================================================

console.log('\n' + '═'.repeat(50));
console.log(`📊 回归测试结果`);
console.log('═'.repeat(50));
console.log(`  总局数:     ${NUM_ROUNDS}`);
console.log(`  ✅ 通过:     ${passed}`);
console.log(`  ❌ 失败:     ${failed}`);
console.log(`  平均回合:   ${(totalTurns / NUM_ROUNDS).toFixed(1)}`);
console.log(`  回合范围:   ${minTurns} ~ ${maxTurns}`);
console.log(`  平均胡牌:   ${(totalHu / NUM_ROUNDS).toFixed(2)}`);
console.log(`  流局率:     ${((liuJuCount / NUM_ROUNDS) * 100).toFixed(1)}%`);
console.log(`  总耗时:     ${(totalDuration / 1000).toFixed(2)}s`);
console.log(`  每局耗时:   ${(totalDuration / NUM_ROUNDS).toFixed(1)}ms`);
console.log('═'.repeat(50));

if (errors.length > 0) {
  console.log(`\n失败明细:`);
  for (const e of errors) console.log(e);
}

process.exit(failed > 0 ? 1 : 0);
