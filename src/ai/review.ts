import { Game, type Action, type GameSnapshot } from '../engine/game';
import { buildView, legalActionsOfView, type AIView } from './view';
import { dangerOf, evaluateDiscard, type DiscardEval } from './ev';
import { decide, type AIOptions } from './levels';
import { kindOfInstance, suitOf, tileLabel, type SuitName } from '../engine/tiles';

export interface ReviewItem {
  /** 玩家实际选择的动作 */
  readonly action: Action;
  /** 该动作的评估分 */
  readonly score: number;
  /** 最优动作 */
  readonly best: Action;
  readonly bestScore: number;
  /** 最优与实际的内部分差，只用于筛选，不直接展示 */
  readonly loss: number;
  /** 这手主要差在哪里 */
  readonly verdict: string;
  /** 用牌名说明大师为什么这样打 */
  readonly note: string;
  /** 第几手出牌（按 steps 中玩家出牌顺序，1 起计） */
  readonly stepIndex?: number;
  /** 当时的手牌实例（已排序） */
  readonly hand?: readonly number[];
}

/** 逐步对比玩家实际出牌与推荐出牌，按出牌先后列出值得改的手 */
export interface StepRecord {
  readonly snapshot: GameSnapshot;
  readonly seat: number;
  readonly action: Action;
}

/**
 * 局后复盘：对玩家每一步出牌做离线评估。
 * 用与 AI 相同的合法视图，不看他家暗牌。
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
    const text = explainDiscard(view, step.action, best.action, loss);
    if (text.verdict === '差别不大') continue;
    items.push({
      action: step.action,
      score: mine.score,
      best: best.action,
      bestScore: best.score,
      loss,
      verdict: text.verdict,
      note: text.note,
      stepIndex: i + 1,
      hand: step.snapshot.players[step.seat].hand.slice(),
    });
  }
  return items.sort((a, b) => (a.stepIndex ?? 0) - (b.stepIndex ?? 0)).slice(0, topN);
}

interface PlainReason {
  readonly verdict: string;
  readonly note: string;
}

/** 把内部分差翻译成听牌快慢、好牌数量和会不会点炮。分差本身不展示。 */
function explainDiscard(view: AIView, actual: Action, best: Action, loss: number): PlainReason {
  if (actual.type !== 'discard') return { verdict: '这手可以更好', note: '大师建议换一种处理。' };
  const suits = view.snap.cfg.suits;
  const aName = tileLabel(suits, kindOfInstance(actual.tile));
  if (best.type === 'zimo') return { verdict: '这手可以胡', note: `你打了${aName}。这手已经能胡，应该自摸。` };
  if (best.type === 'an_gang' || best.type === 'bu_gang') {
    return { verdict: '这手可以杠', note: `你打了${aName}。大师建议先杠，杠完再出牌。` };
  }
  if (best.type !== 'discard') return { verdict: '这手不该出牌', note: `你打了${aName}。大师建议这手不要出牌。` };

  const a = evaluateDiscard(view, actual.tile);
  const b = evaluateDiscard(view, best.tile);
  const bName = tileLabel(suits, kindOfInstance(best.tile));
  const que = view.snap.cfg.dingque ? view.snap.players[view.seat].dingque : -1;
  const isQue = (kind: number): boolean => que >= 0 && suitOf(kind) === que;
  if (isQue(b.kind) && !isQue(a.kind)) {
    return { verdict: '缺门没先打', note: `缺门还没打完，不打完不能胡。大师先打${bName}，你打了${aName}。` };
  }

  const reasons: { gap: number; verdict: string; line: string }[] = [];
  const aTenpai = a.waits.length > 0;
  const bTenpai = b.waits.length > 0;
  if (bTenpai && !aTenpai) {
    reasons.push({
      gap: (a.shanten - b.shanten) * 100 + 90,
      verdict: '这手没听上',
      line: `打${bName}这手就听牌，听${waitText(suits, b.waits)}。打${aName}${awayText(a.shanten)}。`,
    });
  } else if (aTenpai && bTenpai) {
    const aLeft = a.ukeireCount;
    const bLeft = b.ukeireCount;
    if (bLeft >= aLeft + 2) {
      reasons.push({
        gap: (Math.min(bLeft, 24) - Math.min(aLeft, 24)) * 3 + 1,
        verdict: `能胡的牌少了 ${bLeft - aLeft} 张`,
        line: `两张都能听牌。打${bName}能胡的牌还剩 ${bLeft} 张，打${aName}只剩 ${aLeft} 张。`,
      });
    }
    const aFan = maxFan(a);
    const bFan = maxFan(b);
    if (bFan > aFan) {
      reasons.push({
        gap: (b.bestMultiplier - a.bestMultiplier) * 18,
        verdict: '番数更低',
        line: `打${bName}最高 ${bFan} 番，打${aName}最高 ${aFan} 番。`,
      });
    }
  } else if (a.shanten > b.shanten) {
    reasons.push({
      gap: (a.shanten - b.shanten) * 100,
      verdict: '听牌更慢',
      line: `打${bName}${awayText(b.shanten)}，打${aName}${awayText(a.shanten)}。`,
    });
  }

  if (!aTenpai && !bTenpai) {
    const diff = b.ukeireCount - a.ukeireCount;
    const gap = (Math.min(b.ukeireCount, 24) - Math.min(a.ukeireCount, 24)) * 3;
    if (diff >= 3 && gap >= 9) {
      const what = a.shanten <= 1 ? '能让你听牌的牌' : '能让你更接近听牌的牌';
      reasons.push({
        gap,
        verdict: `好牌少了 ${diff} 张`,
        line: `打出去都${awayText(a.shanten)}。打${bName}后，${what}还剩 ${b.ukeireCount} 张；打${aName}只剩 ${a.ukeireCount} 张。`,
      });
    }
  }

  const dangerGap = (dangerOf(view, a.kind) - dangerOf(view, b.kind)) * 22;
  if (dangerGap >= 15) {
    reasons.push({
      gap: dangerGap,
      verdict: '更容易点炮',
      line: dangerLine(view, a.kind, b.kind, aName, bName),
    });
  }

  const shape = shapeLine(view.handCounts, a.kind, b.kind, aName, bName);
  const shapeGap = (keepValue(view.handCounts, a.kind) - keepValue(view.handCounts, b.kind)) * 1.5;
  if (shape && shapeGap >= 3) reasons.push({ gap: shapeGap, verdict: '拆掉了搭子', line: shape });

  reasons.sort((x, y) => y.gap - x.gap);
  const main = reasons[0];
  if (!main || main.gap < 9) {
    if (loss >= 40) {
      return {
        verdict: '后面更容易亏',
        note: `单看听牌，打${aName}和打${bName}差不多。大师往后多算了几步，打${bName}更稳。`,
      };
    }
    return { verdict: '差别不大', note: `打${aName}和打${bName}差不多。` };
  }
  const extra = reasons.slice(1).filter((reason) => reason.gap >= 12).slice(0, 1);
  return { verdict: main.verdict, note: [main.line, ...extra.map((reason) => reason.line)].join('') };
}

function awayText(shanten: number): string {
  if (shanten <= 0) return '已经听牌';
  if (shanten === 1) return '还差 1 张听牌';
  return `还差 ${shanten} 张听牌`;
}

function waitText(suits: readonly SuitName[], waits: DiscardEval['waits']): string {
  const shown = waits.slice(0, 3).map((wait) => `${tileLabel(suits, wait.kind)}剩 ${wait.remaining} 张`);
  if (waits.length > 3) shown.push(`另外 ${waits.length - 3} 种`);
  return shown.join('、');
}

function maxFan(ev: DiscardEval): number {
  return ev.waits.reduce((best, wait) => Math.max(best, wait.fan.fan), 0);
}

function dangerLine(view: AIView, actualKind: number, bestKind: number, aName: string, bName: string): string {
  const actualSeen = othersDiscarded(view, actualKind);
  const bestSeen = othersDiscarded(view, bestKind);
  const melds = view.snap.players.some((p) => p.seat !== view.seat && !p.won && p.melds.length > 0);
  if (bestSeen && !actualSeen) {
    return `${bName}别人出过，再打比较安全。${aName}还没人出过${melds ? '，场上已经有人碰杠' : ''}，更容易放炮。`;
  }
  if (!actualSeen && melds) return `${aName}还没人出过，而且已经有人碰杠，打出去更容易放炮。`;
  return `打${aName}比打${bName}更容易被别人胡。`;
}

function othersDiscarded(view: AIView, kind: number): boolean {
  return view.snap.players.some(
    (p) => p.seat !== view.seat && !p.won && p.discards.some((tile) => kindOfInstance(tile) === kind),
  );
}

function shapeLine(
  counts: readonly number[],
  actualKind: number,
  bestKind: number,
  aName: string,
  bName: string,
): string | null {
  if (counts[actualKind] >= 2 && counts[bestKind] <= 1) return `打${aName}拆掉一对，打${bName}不会拆对子。`;
  if (counts[actualKind] <= 1 && counts[bestKind] <= 1 && linked(counts, actualKind) && !linked(counts, bestKind)) {
    return `打${aName}拆开了相连的牌，打${bName}旁边没有靠。`;
  }
  return null;
}

function linked(counts: readonly number[], kind: number): boolean {
  const rank = kind % 9;
  return (rank > 0 && counts[kind - 1] > 0) || (rank < 8 && counts[kind + 1] > 0);
}

function keepValue(counts: readonly number[], kind: number): number {
  const rank = kind % 9;
  let value = counts[kind] * 2;
  if (rank > 0) value += counts[kind - 1];
  if (rank < 8) value += counts[kind + 1];
  return value;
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
