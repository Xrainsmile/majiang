import { Game, type Action, type GameSnapshot } from '../engine/game';
import { buildView, legalActionsOfView, type AIView } from './view';
import { evaluateDiscard, dangerOf } from './ev';
import { decide, type AIOptions } from './levels';
import { kindOfInstance, tileLabel } from '../engine/tiles';

export interface ReviewItem {
  /** 玩家实际选择的动作 */
  readonly action: Action;
  /** 该动作的评估分 */
  readonly score: number;
  /** 最优动作 */
  readonly best: Action;
  readonly bestScore: number;
  /** 期望差值（最优 - 实际），越大越值得复盘 */
  readonly loss: number;
  /** 进张/点炮风险对比说明 */
  readonly note: string;
  /** 第几手出牌（按 steps 中玩家出牌顺序，1 起计） */
  readonly stepIndex?: number;
  /** 当时的手牌实例（已排序） */
  readonly hand?: readonly number[];
}

/** 逐步对比玩家实际动作与推荐动作，标出期望差值最大的若干手 */
export interface StepRecord {
  readonly snapshot: GameSnapshot;
  readonly seat: number;
  readonly action: Action;
}

/**
 * 局后复盘分析器：对玩家每一步出牌做离线评估。
 * 用与 AI 相同的合法视图（不透视），给出推荐出牌与期望差值。
 */
export function reviewGame(steps: readonly StepRecord[], topN = 3, opts: AIOptions = {}): ReviewItem[] {
  const items: ReviewItem[] = [];
  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    if (step.action.type !== 'discard') continue;
    const playedKind = kindOfInstance(step.action.tile);
    const view = buildView(step.snapshot, step.seat);
    const acts = legalActionsOfView(view);
    if (!acts.some((a) => a.type === 'discard' && kindOfInstance(a.tile) === playedKind)) {
      continue;
    }
    const decision = decide(view, 'master', { ...opts, timeBudgetMs: opts.timeBudgetMs ?? 100 });
    const best = decision.candidates[0];
    if (!best) continue;
    const mine = decision.candidates.find(
      (c) => c.action.type === 'discard' && kindOfInstance(c.action.tile) === playedKind,
    );
    if (!mine) continue;
    const loss = best.score - mine.score;
    if (loss <= 0) continue;
    items.push({
      action: step.action,
      score: mine.score,
      best: best.action,
      bestScore: best.score,
      loss,
      note: describe(view, step.action, best.action),
      stepIndex: i + 1,
      hand: step.snapshot.players[step.seat].hand.slice(),
    });
  }
  return items.sort((a, b) => b.loss - a.loss).slice(0, topN);
}

function describe(view: AIView, actual: Action, best: Action): string {
  if (actual.type !== 'discard') return '推荐改用其他动作';
  const suits = view.snap.cfg.suits;
  const actualName = tileLabel(suits, kindOfInstance(actual.tile));
  if (best.type !== 'discard') return `实际打出 ${actualName}；推荐改用其他动作`;
  const a = evaluateDiscard(view, actual.tile);
  const b = evaluateDiscard(view, best.tile);
  const risk = dangerOf(view, kindOfInstance(actual.tile));
  const parts: string[] = [];
  parts.push(
    `实际打出 ${actualName} 后向听 ${a.shanten}、进张 ${a.ukeireCount}；推荐打出 ${tileLabel(suits, kindOfInstance(best.tile))} 后向听 ${b.shanten}、进张 ${b.ukeireCount}`,
  );
  if (b.shanten === 0 && b.waits.length > 0) {
    parts.push(
      `推荐打法可听：${b.waits
        .map((w) => `${tileLabel(view.snap.cfg.suits, w.kind)}(剩${w.remaining})`)
        .join(' ')}`,
    );
  }
  parts.push(`实际牌危险度 ${risk.toFixed(2)}`);
  return parts.join('；');
}

/** 由牌谱（种子 + 动作序列）重建复盘步骤（测试/离线分析用） */
export function stepsFromReplay(game: Game, seat: number): StepRecord[] {
  const out: StepRecord[] = [];
  // 从种子重放：牌局可能已结束，克隆无法继续推进
  const replay = new Game(game.cfg, game.seed, {
    dealer: game.dealer,
    swapDirection: game.swapDirection,
  });
  for (const action of game.actionLog) {
    if (action.seat === seat && action.type === 'discard' && replay.phase === 'play') {
      out.push({ snapshot: replay.toSnapshot(seat), seat, action });
    }
    replay.apply(action);
  }
  return out;
}
