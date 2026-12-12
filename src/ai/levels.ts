import { Game, type Action } from '../engine/game';
import type { AIView } from './view';
import { legalActionsOfView } from './view';
import { dangerOf, evaluateDiscard } from './ev';
import { leafValue } from './ev';
import { shanten, waitsOf } from '../engine/shanten';
import { kindOfInstance, mulberry32, suitOf } from '../engine/tiles';
import { countsOfInstances } from '../engine/tiles';
import { determinizeGame } from './determinize';
import { rollout } from './rollout';
import { fastPolicy } from './fastPolicy';

/** 难度档位 */
export type AILevel = 'easy' | 'medium' | 'master';

export interface AICandidate {
  readonly action: Action;
  /** 评估分值（越大越好） */
  readonly score: number;
  /** 归一化后的选择概率（0~1） */
  readonly prob: number;
  /** 说明：给复盘与调试用 */
  readonly note: string;
}

export interface AIDecision {
  readonly action: Action;
  readonly candidates: readonly AICandidate[];
  readonly level: AILevel;
  readonly elapsedMs: number;
}

export interface AIOptions {
  /** 大师档采样次数 */
  readonly rollouts?: number;
  /** 每次前瞻的推演步数上限 */
  readonly depth?: number;
  /** 大师档单步时间预算（毫秒），超时即停止采样 */
  readonly timeBudgetMs?: number;
  /** 大师档前瞻均值的融合权重（相对于启发式先验） */
  readonly rolloutWeight?: number;
  /** 随机种子（复盘时固定，保证可复现） */
  readonly seed?: number;
}

const DEFAULT_ROLLOUTS = 240;
const DEFAULT_DEPTH = 18;
const DEFAULT_TIME_BUDGET_MS = 250;
const DEFAULT_ROLLOUT_WEIGHT = 0.3;

// ---------- 换三张 / 定缺 ----------

function chooseSwap(view: AIView): Action {
  const sets = legalActionsOfView(view);
  const me = view.snap.players[view.seat];
  const counts = view.handCounts;
  let best = sets[0];
  let bestScore = Number.POSITIVE_INFINITY;
  for (const act of sets) {
    if (act.type !== 'swap') continue;
    const suit = suitOf(kindOfInstance(act.tiles[0]));
    // 换出张数最少的花色；同花色内优先换孤张
    let suitCount = 0;
    for (let k = suit * 9; k < suit * 9 + 9; k += 1) suitCount += counts[k];
    let iso = 0;
    for (const t of act.tiles) iso += neighborWeight(counts, kindOfInstance(t));
    const score = suitCount * 10 + iso;
    if (score < bestScore) {
      bestScore = score;
      best = act;
    }
  }
  void me;
  return best;
}

function neighborWeight(counts: readonly number[], kind: number): number {
  const rank = kind % 9;
  let w = counts[kind] * 2;
  if (rank > 0) w += counts[kind - 1];
  if (rank < 8) w += counts[kind + 1];
  return w;
}

// ---------- 碰/杠/过的形状评估（与出牌分同一量级） ----------

/** 暗七对路线向听数（门清专用） */
function sevenPairsShanten(counts: readonly number[]): number {
  let pairs = 0;
  let kinds = 0;
  for (const c of counts) {
    if (c > 0) kinds += 1;
    pairs += Math.floor(c / 2);
  }
  let s = 6 - pairs;
  if (pairs + kinds < 7) s += 7 - pairs - kinds;
  return s;
}

function dingqueLeftOf(view: AIView, counts: readonly number[]): boolean {
  const me = view.snap.players[view.seat];
  if (!view.snap.cfg.dingque || me.dingque < 0) return false;
  for (let k = 0; k < counts.length; k += 1) {
    if (counts[k] > 0 && suitOf(k) === me.dingque) return true;
  }
  return false;
}

/** 有效进张张数：加入后向听数严格下降（听牌时为听牌剩张）；缺门牌不计 */
function ukeireOf(view: AIView, counts: readonly number[], openMelds: number, s: number): number {
  const me = view.snap.players[view.seat];
  const dq = view.snap.cfg.dingque ? me.dingque : -1;
  let total = 0;
  if (s <= 0) {
    for (const k of waitsOf(counts, openMelds)) {
      if (dq >= 0 && suitOf(k) === dq) continue;
      total += view.unseen[k];
    }
    return total;
  }
  for (let k = 0; k < counts.length; k += 1) {
    if (counts[k] >= 4 || view.unseen[k] === 0) continue;
    if (dq >= 0 && suitOf(k) === dq) continue;
    const work = counts.slice();
    work[k] += 1;
    if (shanten(work, openMelds) < s) total += view.unseen[k];
  }
  return total;
}

interface ShapeEval {
  readonly shanten: number;
  readonly ukeire: number;
}

/** 当前手牌（13 张等效）不弃牌时的形状 */
function shapeNow(view: AIView, counts: readonly number[], openMelds: number): ShapeEval {
  const s = shanten(counts, openMelds);
  // 缺门未打完时不可能听牌，避免假听牌估值
  const eff = dingqueLeftOf(view, counts) ? Math.max(s, 1) : s;
  return { shanten: eff, ukeire: ukeireOf(view, counts, openMelds, eff) };
}

/** 打出最优一张后的形状（缺门未清时只能先打缺门） */
function shapeAfterDiscard(view: AIView, counts: readonly number[], openMelds: number): ShapeEval {
  const dq = view.snap.cfg.dingque ? view.snap.players[view.seat].dingque : -1;
  const mustDq = dingqueLeftOf(view, counts);
  let best: ShapeEval = { shanten: 99, ukeire: -1 };
  for (let k = 0; k < counts.length; k += 1) {
    if (counts[k] === 0) continue;
    if (mustDq && dq >= 0 && suitOf(k) !== dq) continue;
    const work = counts.slice();
    work[k] -= 1;
    const s = shanten(work, openMelds);
    const eff = dingqueLeftOf(view, work) ? Math.max(s, 1) : s;
    const ukeire = ukeireOf(view, work, openMelds, eff);
    if (eff < best.shanten || (eff === best.shanten && ukeire > best.ukeire)) {
      best = { shanten: eff, ukeire };
    }
  }
  return best;
}

/** 碰牌后打出最优一张的收益：与出牌分同量级（-100×向听 + 3×进张） */
function pongScore(view: AIView, claimKind: number, level: AILevel): AttackScore {
  const me = view.snap.players[view.seat];
  const base = view.handCounts;
  const now = shapeNow(view, base, me.melds.length);
  const after = base.slice();
  after[claimKind] -= 2;
  const next = shapeAfterDiscard(view, after, me.melds.length + 1);
  const k = level === 'easy' ? 1 : 3;
  let score = -next.shanten * 100 + Math.min(next.ukeire, 24) * k;
  const note = `碰后向听 ${next.shanten}、进张 ${next.ukeire}`;

  // 保护暗七对：门清且七对已 0~1 向听时不碰
  if (me.melds.length === 0 && sevenPairsShanten(base) <= 1) {
    return { score: score - 150, note: `${note}（破坏七对）` };
  }
  if (next.shanten < now.shanten) {
    score += level === 'easy' ? 40 : 60;
  } else if (next.shanten === now.shanten) {
    // 未降向听：只有做牌价值（清一色 / 对对胡）才碰
    let pairs = 0;
    for (const c of base) pairs += Math.floor(c / 2);
    let left = 0;
    for (let i = 0; i < base.length; i += 1) {
      if (Math.floor(i / 9) !== Math.floor(claimKind / 9)) left += base[i];
    }
    const flushValue = left <= 3 ? 30 : 0;
    const toitoiValue = pairs >= 4 ? 20 : 0;
    const value = Math.max(flushValue, toitoiValue);
    score += value > 0 ? value : -25;
    return { score, note: value > 0 ? `${note}（做牌价值）` : `${note}（不降向听，不碰）` };
  } else {
    score -= 60;
  }
  return { score, note };
}

/** 开杠收益：不拆听牌、不破坏七对；安全时给与出牌分同量级的正收益 */
function gangScore(
  view: AIView,
  kind: number,
  type: 'ming_gang' | 'an_gang' | 'bu_gang',
  level: AILevel,
): AttackScore {
  const me = view.snap.players[view.seat];
  const base = view.handCounts;
  // 回合内开杠（暗杠/补杠）手牌为 14 张，先按「打出最优一张」折算成 13 张等效形状
  const now =
    type === 'ming_gang'
      ? shapeNow(view, base, me.melds.length)
      : shapeAfterDiscard(view, base, me.melds.length);
  const after = base.slice();
  let melds = me.melds.length;
  if (type === 'ming_gang') {
    after[kind] -= 3;
    melds += 1;
  } else if (type === 'an_gang') {
    after[kind] -= 4;
    melds += 1;
  } else {
    after[kind] -= 1;
  }
  const s = shanten(after, melds);
  const eff = dingqueLeftOf(view, after) ? Math.max(s, 1) : s;
  const bonus = (type === 'an_gang' ? 60 : 40) * (level === 'easy' ? 0.6 : 1);
  let score = -eff * 100 + bonus;
  const note = `杠后向听 ${eff}`;
  if (me.melds.length === 0 && sevenPairsShanten(base) <= 1) {
    return { score: score - 150, note: `${note}（破坏七对）` };
  }
  if (now.shanten === 0 && eff > 0) return { score: score - 200, note: `${note}（拆听牌）` };
  if (eff > now.shanten) return { score: score - 40, note: `${note}（劣化听牌）` };
  return { score, note };
}

function chooseDingque(view: AIView): Action {
  const acts = legalActionsOfView(view);
  const counts = new Array<number>(view.snap.cfg.suits.length).fill(0);
  for (const tile of view.snap.players[view.seat].hand) counts[suitOf(kindOfInstance(tile))] += 1;
  let best = acts[0];
  let bestCount = Number.POSITIVE_INFINITY;
  for (const act of acts) {
    if (act.type !== 'dingque') continue;
    if (counts[act.suit] < bestCount) {
      bestCount = counts[act.suit];
      best = act;
    }
  }
  return best;
}

// ---------- 进攻评估 ----------

interface AttackScore {
  readonly score: number;
  readonly note: string;
}

/** 进攻分：向听数为主，进张数与听牌番数为辅 */
export function attackScore(view: AIView, tile: number, level: AILevel): AttackScore {
  const ev = evaluateDiscard(view, tile);
  const me = view.snap.players[view.seat];
  const dq = view.snap.cfg.dingque ? me.dingque : -1;
  const isDq = dq >= 0 && suitOf(ev.kind) === dq;

  let score = -ev.shanten * 100;
  if (isDq) score += 500; // 缺门牌必须先打
  score += Math.min(ev.ukeireCount, 24) * (level === 'easy' ? 1 : 3);
  // 以 waits 非空为准：缺门未打完时 shanten 可能为 0 但并无真实听牌
  if (ev.waits.length > 0) {
    score += (level === 'easy' ? 40 : 90) + ev.bestMultiplier * (level === 'easy' ? 8 : 18);
    // 短牌山（72 张）越早听牌越值钱：查大叫风险高
    if (view.wallRemaining <= 12) score += 30;
  }
  // 保留对子/刻子/搭子：同向听下优先打出孤张
  score -= neighborWeight(view.handCounts, ev.kind) * (level === 'easy' ? 0.5 : 1.5);
  const note =
    ev.waits.length > 0
      ? `听牌：${ev.waits.map((w) => `${w.kind}(剩${w.remaining})`).join(' ')}`
      : `向听 ${ev.shanten}，进张 ${ev.ukeireCount}`;
  return { score, note };
}

/** 防守分：现物/熟张安全，危险牌扣分 */
function defensePenalty(view: AIView, kind: number, level: AILevel): number {
  if (level === 'easy') return 0;
  const base = dangerOf(view, kind);
  // 牌山越少越不需要防守（重点转向查叫）
  const weight = view.wallRemaining <= 8 ? 0.3 : level === 'medium' ? 14 : 22;
  return base * weight;
}

// ---------- 决策 ----------

function softmax(cands: AICandidate[], temperature: number): AICandidate[] {
  const max = Math.max(...cands.map((c) => c.score));
  const exps = cands.map((c) => Math.exp((c.score - max) / temperature));
  const sum = exps.reduce((a, b) => a + b, 0);
  return cands.map((c, i) => ({ ...c, prob: exps[i] / sum }));
}

/** 推演结束时的叶子估值（本单位：虚拟豆） */
function leafOf(game: Game, seat: number, baseScore: number): number {
  const pl = game.players[seat];
  if (pl.won) return 0;
  const counts = countsOfInstances(pl.hand, game.kindTotal);
  // 剩余张只按「本座位手牌 + 四家弃牌河 + 四家副露（及抢杠中牌）」计 seen，
  // 他家暗牌与牌山里的牌对听牌者仍是未知牌，不能算作已见。
  const seen = new Array<number>(game.kindTotal).fill(0);
  for (const t of pl.hand) seen[kindOfInstance(t)] += 1;
  for (const p of game.players) {
    for (const t of p.discards) seen[kindOfInstance(t)] += 1;
    for (const m of p.melds) for (const t of m.tiles) seen[kindOfInstance(t)] += 1;
  }
  const pend = game.pending;
  // 弃牌河里的待响应牌已在上面计入；只有抢杠中的补杠牌尚未进副露/弃牌河
  if (pend && pend.kind === 'qiang') seen[kindOfInstance(pend.tile)] += 1;
  return leafValue(counts, pl.melds.length, baseScore, (k) => Math.max(0, 4 - seen[k]), false);
}

/** 入门 / 进阶档：纯启发式（不推演） */
function heuristicDecision(view: AIView, level: 'easy' | 'medium', rng: () => number): AICandidate[] {
  const acts = legalActionsOfView(view);
  const cands: AICandidate[] = [];
  const pend = view.pending;
  const claimKind = pend && pend.kind === 'claims' ? kindOfInstance(pend.tile) : -1;
  const k = level === 'easy' ? 1 : 3;
  // 「过」的基准分 = 当前形状分，使碰/杠/过与出牌分处于同一量级
  const now = shapeNow(view, view.handCounts, view.snap.players[view.seat].melds.length);
  const passScore = -now.shanten * 100 + Math.min(now.ukeire, 24) * k;

  for (const act of acts) {
    if (act.type === 'zimo' || act.type === 'ron') {
      cands.push({ action: act, score: 10_000, prob: 0, note: '胡牌' });
      continue;
    }
    if (act.type === 'pong') {
      if (claimKind < 0) {
        cands.push({ action: act, score: passScore, prob: 0, note: '碰牌' });
        continue;
      }
      const { score, note } = pongScore(view, claimKind, level);
      cands.push({ action: act, score, prob: 0, note });
      continue;
    }
    if (act.type === 'ming_gang' || act.type === 'an_gang' || act.type === 'bu_gang') {
      const gangKind = claimKind >= 0 && act.type === 'ming_gang' ? claimKind : 'kind' in act ? act.kind : -1;
      if (gangKind < 0) {
        cands.push({ action: act, score: passScore, prob: 0, note: '开杠' });
        continue;
      }
      const { score, note } = gangScore(view, gangKind, act.type, level);
      cands.push({ action: act, score, prob: 0, note });
      continue;
    }
    if (act.type === 'pass') {
      cands.push({ action: act, score: passScore, prob: 0, note: `过（当前向听 ${now.shanten}、进张 ${now.ukeire}）` });
      continue;
    }
    if (act.type !== 'discard') continue;
    const { score, note } = attackScore(view, act.tile, level);
    const kind = kindOfInstance(act.tile);
    const total = score - defensePenalty(view, kind, level) + rng() * (level === 'easy' ? 12 : 2);
    cands.push({ action: act, score: total, prob: 0, note });
  }

  // 入门档偶尔放弃低概率大牌、随机性更大；进阶档接近确定性
  return softmax(cands, level === 'easy' ? 40 : 12).sort((a, b) => b.score - a.score);
}

/** 大师档：不完全信息蒙特卡洛前瞻（Determinized Rollout） */
function masterDecision(view: AIView, opts: AIOptions, rng: () => number): AICandidate[] {
  const acts = legalActionsOfView(view);
  const budget = opts.rollouts ?? DEFAULT_ROLLOUTS;
  const depth = opts.depth ?? DEFAULT_DEPTH;
  const deadline = Date.now() + (opts.timeBudgetMs ?? DEFAULT_TIME_BUDGET_MS);
  const weight = opts.rolloutWeight ?? DEFAULT_ROLLOUT_WEIGHT;

  // 胡牌与确定性收益动作直接返回
  const forced = acts.filter((a) => a.type === 'zimo' || a.type === 'ron');
  if (forced.length > 0) {
    return [{ action: forced[0], score: 10_000, prob: 1, note: '胡牌' }];
  }

  // 候选动作：出牌按牌种去重；声明类动作全部保留
  const all: Action[] = [];
  const seen = new Set<string>();
  for (const act of acts) {
    const key =
      act.type === 'discard' ? `d${kindOfInstance(act.tile)}` : `${act.type}:${'kind' in act ? act.kind : ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    all.push(act);
  }

  // 启发式先验：进攻分 + 防守分，同时用于候选裁剪与最终融合
  const prior = new Map<Action, { score: number; note: string }>();
  const pend = view.pending;
  const claimKind = pend && pend.kind === 'claims' ? kindOfInstance(pend.tile) : -1;
  const now = shapeNow(view, view.handCounts, view.snap.players[view.seat].melds.length);
  const passScore = -now.shanten * 100 + Math.min(now.ukeire, 24) * 3;
  for (const action of all) {
    if (action.type === 'discard') {
      const a = attackScore(view, action.tile, 'master');
      prior.set(action, {
        score: a.score - defensePenalty(view, kindOfInstance(action.tile), 'master'),
        note: a.note,
      });
    } else if (action.type === 'pong') {
      if (claimKind < 0) prior.set(action, { score: passScore, note: '碰牌' });
      else prior.set(action, pongScore(view, claimKind, 'master'));
    }
    else if (action.type === 'ming_gang' || action.type === 'an_gang' || action.type === 'bu_gang') {
      const gangKind = claimKind >= 0 && action.type === 'ming_gang' ? claimKind : 'kind' in action ? action.kind : -1;
      if (gangKind < 0) prior.set(action, { score: passScore, note: '开杠' });
      else prior.set(action, gangScore(view, gangKind, action.type, 'master'));
    } else prior.set(action, { score: passScore, note: `过（当前向听 ${now.shanten}、进张 ${now.ukeire}）` });
  }

  // 候选裁剪：只对启发式前 K 个动作做推演（其余动作保留先验分参与排序）
  const ranked = all.slice().sort((a, b) => (prior.get(b)?.score ?? 0) - (prior.get(a)?.score ?? 0));
  const maxCandidates = Math.min(ranked.length, 6);
  let active = ranked.slice(0, maxCandidates);

  const sums = new Map<Action, number>();
  const counts = new Map<Action, number>();
  for (const a of active) {
    sums.set(a, 0);
    counts.set(a, 0);
  }

  // 快照骨架只建一次：每个样本只重采样牌面（determinize），不再重建牌局
  const skeleton = Game.fromSnapshot(view.snap);

  // 逐轮减半（Successive Halving）：每轮淘汰一半候选，样本数翻倍；超时即停
  let samplesPerCandidate = Math.max(1, Math.floor(budget / (maxCandidates * 2)));
  while (active.length > 1) {
    for (let r = 0; r < samplesPerCandidate; r += 1) {
      if (Date.now() >= deadline) break;
      // 每个样本采样一次假想牌面，所有候选动作共用同一牌面（方差更小）
      const seed = Math.floor(rng() * 2 ** 31);
      const baseGame = determinizeGame(skeleton.clone(false, false), view, mulberry32(seed));
      for (const action of active) {
        const sim = baseGame.clone(false, false);
        try {
          sim.apply(action);
        } catch {
          continue; // 该确定性牌面下此动作不合法（极少见），跳过
        }
        const res = rollout(sim, (g, seat) => fastPolicy(g, seat, true), depth);
        // 收益 = 已结算金额 + 未结束时的叶子估值（向听/听牌进度）
        const value = (res.balance[view.seat] ?? 0) + (res.ended ? 0 : leafOf(res.game, view.seat, view.snap.cfg.baseScore));
        sums.set(action, (sums.get(action) ?? 0) + value);
        counts.set(action, (counts.get(action) ?? 0) + 1);
      }
    }
    if (Date.now() >= deadline) break;
    active = active
      .slice()
      .sort(
        (a, b) =>
          (sums.get(b) ?? 0) / Math.max(1, counts.get(b) ?? 1) -
          (sums.get(a) ?? 0) / Math.max(1, counts.get(a) ?? 1),
      )
      .slice(0, Math.max(1, Math.ceil(active.length / 2)));
    samplesPerCandidate *= 2;
  }

  // 推演均值与启发式先验融合：推演负责风险与收益，先验负责稳定性
  const sampled = [...counts.entries()].filter(([, c]) => c > 0);
  if (sampled.length === 0) {
    // 时间预算内一次推演都没完成：退回启发式先验排序
    return all
      .map((action) => {
        const p = prior.get(action) ?? { score: 0, note: '' };
        return { action, score: p.score, prob: 0, note: `${p.note}（预算耗尽，未推演）` };
      })
      .sort((a, b) => b.score - a.score)
      .map((c, i) => ({ ...c, prob: i === 0 ? 1 : 0 }));
  }
  const out: AICandidate[] = [];
  for (const action of all) {
    const p = prior.get(action) ?? { score: 0, note: '' };
    const n = counts.get(action) ?? 0;
    if (n > 0) {
      const mean = (sums.get(action) ?? 0) / n;
      out.push({
        action,
        // 前瞻均值作为风险/收益修正项，启发式先验为主（低采样下噪声不应主导决策）
        score: p.score + mean * weight,
        prob: 0,
        note: `${p.note}；前瞻均值 ${mean.toFixed(0)}（${n} 次）`,
      });
    } else {
      // 未推演的候选按先验分参与排序，但不得战胜已推演的候选
      const floor = Math.min(...sampled.map(([a, c]) => (prior.get(a)?.score ?? 0) + ((sums.get(a) ?? 0) / c) * weight));
      out.push({ action, score: Math.min(p.score, floor - 1), prob: 0, note: `${p.note}（未推演）` });
    }
  }
  // 大师档取最高分（确定性选择），避免低采样下的随机漂移
  const sorted = out.slice().sort((a, b) => b.score - a.score);
  return sorted.map((c, i) => ({ ...c, prob: i === 0 ? 1 : 0 }));
}

/** AI 主入口：只接收合法视图，返回决策 */
export function decide(view: AIView, level: AILevel, opts: AIOptions = {}): AIDecision {
  const t0 = Date.now();
  const rng = mulberry32(opts.seed ?? Math.floor(Math.random() * 2 ** 31));
  let cands: AICandidate[];
  if (view.snap.phase === 'swap') {
    cands = [{ action: chooseSwap(view), score: 1, prob: 1, note: '换三张' }];
  } else if (view.snap.phase === 'dingque') {
    cands = [{ action: chooseDingque(view), score: 1, prob: 1, note: '定缺' }];
  } else if (level === 'master') {
    cands = masterDecision(view, opts, rng);
  } else {
    cands = heuristicDecision(view, level, rng);
  }
  if (cands.length === 0) throw new Error('AI 无可选动作');
  // 按概率采样（复盘时种子固定，结果可复现）
  let r = rng();
  let chosen = cands[0];
  for (const c of cands) {
    r -= c.prob;
    if (r <= 0) {
      chosen = c;
      break;
    }
  }
  return { action: chosen.action, candidates: cands, level, elapsedMs: Date.now() - t0 };
}
