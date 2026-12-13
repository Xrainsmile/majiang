import { describe, expect, it } from 'vitest';
import { SICHUAN_72, SICHUAN_108 } from '../src/engine/rules';
import { Game, actionMatches } from '../src/engine/game';
import { kindOfInstance, mulberry32 } from '../src/engine/tiles';
import { buildView } from '../src/ai/view';
import { evaluateDiscard } from '../src/ai/ev';
import { attackScore, decide, type AILevel } from '../src/ai/levels';
import { reviewGame, stepsFromReplay } from '../src/ai/review';
import { greedyAction } from '../src/ai/greedy';
import { buildTable, farHand, hand, resetTiles, take, TENPAI_ON_11, TENPAI72_ON_11 } from './helpers';

const LEVELS: AILevel[] = ['easy', 'medium', 'master'];
const FAST = { rollouts: 30, depth: 10, timeBudgetMs: 30 };

function driveUntilPlay(g: Game, rng: () => number, steps = 6): void {
  let n = 0;
  while (g.phase !== 'ended' && n < steps) {
    const seat = g.actingSeats()[0];
    g.apply(greedyAction(g, seat, rng));
    n += 1;
  }
}

describe('AI 决策（合法性与不透视）', () => {
  for (const cfg of [SICHUAN_108, SICHUAN_72]) {
    for (const level of LEVELS) {
      it(`${cfg.id} / ${level}：动作始终合法`, () => {
        for (let i = 0; i < 25; i += 1) {
          const g = new Game(cfg, 60_000 + i, { dealer: i % 4 });
          driveUntilPlay(g, mulberry32(i));
          if (g.phase === 'ended') continue;
          const seat = g.actingSeats()[0];
          const view = buildView(g.toSnapshot(seat), seat);
          const d = decide(view, level, { ...FAST, seed: 100 + i });
          const legal = g.legalActionsFor(seat);
          expect(legal.some((a) => actionMatches(a, d.action))).toBe(true);
          expect(d.candidates.length).toBeGreaterThan(0);
          expect(d.candidates[0].prob).toBeGreaterThan(0);
        }
      });
    }
  }

  it('同一种子决策完全可复现', () => {
    const g = new Game(SICHUAN_108, 4242, { dealer: 0 });
    driveUntilPlay(g, mulberry32(1), 4);
    const seat = g.actingSeats()[0];
    const view = buildView(g.toSnapshot(seat), seat);
    const a = decide(view, 'medium', { seed: 7 });
    const b = decide(view, 'medium', { seed: 7 });
    expect(a.action).toEqual(b.action);
    expect(a.candidates.map((c) => c.score)).toEqual(b.candidates.map((c) => c.score));
  });

  it('AI 决策不依赖他家暗牌与牌山顺序（改写暗牌后决策不变）', () => {
    const g = new Game(SICHUAN_108, 99, { dealer: 0 });
    driveUntilPlay(g, mulberry32(3), 5);
    const seat = g.actingSeats()[0];
    const view = buildView(g.toSnapshot(seat), seat);
    const d1 = decide(view, 'master', { ...FAST, seed: 11 });

    // 真正篡改他家暗牌与牌山顺序（牌种多重集不变），再生成快照
    const others = [0, 1, 2, 3].filter((s) => s !== seat);
    const pool = new Set<number>();
    for (const s of others) for (const t of g.players[s].hand) pool.add(t);
    for (const t of g.wall) pool.add(t);
    const hidden = [...pool];
    const rnd = mulberry32(5);
    for (let i = hidden.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rnd() * (i + 1));
      [hidden[i], hidden[j]] = [hidden[j], hidden[i]];
    }
    let cursor = 0;
    for (const s of others) {
      const n = g.players[s].hand.length;
      g.players[s].hand = hidden.slice(cursor, cursor + n);
      cursor += n;
    }
    g.wall = hidden.slice(cursor);
    expect(g.wall.length).toBe(view.wallRemaining);

    const view2 = buildView(g.toSnapshot(seat), seat);
    const d2 = decide(view2, 'master', { ...FAST, seed: 11 });
    expect(d2.action).toEqual(d1.action);
    expect(d2.candidates.map((c) => c.score)).toEqual(d1.candidates.map((c) => c.score));
    expect(JSON.stringify(view2.snap.players.map((p) => p.hand))).toBe(
      JSON.stringify(view.snap.players.map((p) => p.hand)),
    );
    // 视角座位以外的手牌必须为空
    for (const p of view.snap.players) if (p.seat !== seat) expect(p.hand).toHaveLength(0);
  });

  it('能胡必胡（自摸）：受控摆牌下三档 AI 都选择自摸', () => {
    resetTiles();
    const p1 = hand(TENPAI72_ON_11);
    const winTile = take(11);
    const table = buildTable(SICHUAN_72.suits, [null, p1, null, null], 20);
    const g = new Game(SICHUAN_72, 7, { dealer: 0 });
    g.debugSetup({ hands: table.hands, wall: table.wall, dealer: 1, firstTurn: false });
    g.players[1].hasDrawn = true;
    g.players[1].hand = [...p1, ...winTile];
    g.pending = {
      kind: 'turn',
      seat: 1,
      drawn: winTile[0],
      afterGang: false,
      isFirstTurn: false,
      firstDraw: false,
    };
    expect(g.legalActionsFor(1).some((a) => a.type === 'zimo')).toBe(true);
    const view = buildView(g.toSnapshot(1), 1);
    for (const level of LEVELS) {
      const d = decide(view, level, { ...FAST, seed: 1 });
      expect(d.action.type).toBe('zimo');
    }
  });

  it('能胡必胡（点炮）：受控摆牌下三档 AI 都选择点炮胡', () => {
    resetTiles();
    const rng = mulberry32(21);
    const p1 = hand(TENPAI72_ON_11);
    const pao = take(11);
    const dealerHand = [...farHand(13, SICHUAN_72.suits, rng, 18, [11]), ...pao];
    const table = buildTable(SICHUAN_72.suits, [dealerHand, p1, null, null], 20);
    const g = new Game(SICHUAN_72, 8, { dealer: 0 });
    g.debugSetup({ hands: table.hands, wall: table.wall, dealer: 0, firstTurn: true });
    g.apply({ type: 'discard', seat: 0, tile: pao[0] });
    expect(g.pending?.kind).toBe('claims');
    expect(g.legalActionsFor(1).some((a) => a.type === 'ron')).toBe(true);
    const view = buildView(g.toSnapshot(1), 1);
    for (const level of LEVELS) {
      const d = decide(view, level, { ...FAST, seed: 2 });
      expect(d.action.type).toBe('ron');
    }
  });
});

describe('评估细节（缺门 / 搭子保留）', () => {
  it('缺门未打完：不报假听牌、不给假倍率', () => {
    resetTiles();
    // 108 张模式（定缺开启，缺筒）：13 张听 3 条（牌种 11）+ 1 张缺门筒牌 = 14 张
    const p0 = [...hand(TENPAI_ON_11), ...take(18, 1)];
    const table = buildTable(SICHUAN_108.suits, [p0, null, null, null], 40);
    const g = new Game(SICHUAN_108, 31, { dealer: 0 });
    g.debugSetup({ hands: table.hands, wall: table.wall, dealer: 0, firstTurn: true, dingque: [2, 2, 2, 2] });
    const view = buildView(g.toSnapshot(0), 0);
    const me = view.snap.players[0];
    expect(me.dingque).toBe(2);
    expect(me.hand.filter((t) => kindOfInstance(t) >= 18)).toHaveLength(1);

    let checked = 0;
    for (const tile of me.hand) {
      const ev = evaluateDiscard(view, tile);
      const left = view.handCounts.slice();
      left[kindOfInstance(tile)] -= 1;
      const stillHasDq = left.some((c, k) => c > 0 && k >= 18);
      if (stillHasDq) {
        expect(ev.waits).toEqual([]);
        expect(ev.bestMultiplier).toBe(0);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(0);

    // 打出缺门牌后缺门已清：必须正常报听牌（修复不能误伤）
    const dqTile = me.hand.find((t) => kindOfInstance(t) >= 18)!;
    const evClean = evaluateDiscard(view, dqTile);
    expect(evClean.shanten).toBe(0);
    expect(evClean.waits.map((w) => w.kind)).toContain(11);
    expect(evClean.bestMultiplier).toBeGreaterThan(0);
  });

  it('attackScore：同向听下保留对子/搭子、优先打孤张', () => {
    resetTiles();
    // 14 张（72 张模式，条 0-8 / 筒 9-17）：打九筒（孤张）与打九条（七八九条搭子）向听、进张完全相同
    const p0 = hand([
      [0, 1],
      [2, 1],
      [3, 2],
      [5, 2],
      [7, 1],
      [8, 1],
      [9, 1],
      [11, 2],
      [12, 1],
      [14, 1],
      [17, 1],
    ]);
    const table = buildTable(SICHUAN_72.suits, [p0, null, null, null], 40);
    const g = new Game(SICHUAN_72, 32, { dealer: 0 });
    g.debugSetup({ hands: table.hands, wall: table.wall, dealer: 0, firstTurn: true });
    const view = buildView(g.toSnapshot(0), 0);
    const me = view.snap.players[0];
    const tileOf = (kind: number): number => me.hand.find((t) => kindOfInstance(t) === kind)!;

    const iso = tileOf(17); // 孤张：九筒
    const taatsu = tileOf(8); // 搭子：七八九条
    const evIso = evaluateDiscard(view, iso);
    const evTaatsu = evaluateDiscard(view, taatsu);
    expect(evIso.shanten).toBe(evTaatsu.shanten);
    expect(evIso.ukeireCount).toBe(evTaatsu.ukeireCount);
    expect(attackScore(view, iso, 'medium').score).toBeGreaterThan(attackScore(view, taatsu, 'medium').score);
  });
});

describe('牌谱确定性重放', () => {
  it('同种子 + 同动作序列可完全复现牌局', () => {
    for (const cfg of [SICHUAN_108, SICHUAN_72]) {
      const g = new Game(cfg, 777, { dealer: 1, swapDirection: 2 });
      const rng = mulberry32(13);
      while (g.phase !== 'ended') {
        const seat = g.actingSeats()[0];
        g.apply(greedyAction(g, seat, rng));
      }
      const replay = Game.replay(cfg, 777, { dealer: 1, swapDirection: 2 }, g.actionLog);
      expect(replay.phase).toBe('ended');
      expect(replay.ledger.balance).toEqual(g.ledger.balance);
      for (const p of g.players) {
        expect(replay.players[p.seat].hand.slice().sort((a, b) => a - b)).toEqual(
          p.hand.slice().sort((a, b) => a - b),
        );
        expect(replay.players[p.seat].discards).toEqual(p.discards);
      }
    }
  });

  it('显式指定庄位/方向不改变同种子的发牌结果', () => {
    const a = new Game(SICHUAN_108, 12345);
    const b = new Game(SICHUAN_108, 12345, { dealer: 0, swapDirection: 0 });
    // 发牌从庄家起轮流派，庄位不同则各座位拿到的牌不同；
    // 这里比较「整副牌按发牌顺序展开」的相对次序是否来自同一洗牌结果
    const flatten = (g: Game): number[] =>
      [g.dealer, (g.dealer + 1) % 4, (g.dealer + 2) % 4, (g.dealer + 3) % 4].flatMap(
        (s) => g.players[s].hand.slice().sort((x, y) => x - y),
      );
    const sa = flatten(a).slice().sort((x, y) => x - y);
    const sb = flatten(b).slice().sort((x, y) => x - y);
    // 同一洗牌结果下，四家合计的牌种多重集应一致
    expect(sb).toEqual(sa);
    expect(a.wall.length).toBe(b.wall.length);
  });
});

describe('复盘分析器', () => {
  it('按出牌顺序标出值得改的手，且推荐动作合法', () => {
    const g = new Game(SICHUAN_108, 555, { dealer: 0 });
    const rng = mulberry32(9);
    let guard = 0;
    while (g.phase !== 'ended' && guard < 4000) {
      const seat = g.actingSeats()[0];
      g.apply(greedyAction(g, seat, rng));
      guard += 1;
    }
    const steps = stepsFromReplay(g, 0);
    expect(steps.length).toBeGreaterThan(0);
    const items = reviewGame(steps, 3, { rollouts: 20, depth: 8, timeBudgetMs: 20 });
    expect(items.length).toBeGreaterThan(0);
    expect(items.length).toBeLessThanOrEqual(3);
    for (const item of items) {
      expect(item.loss).toBeGreaterThan(0);
      expect(item.bestScore).toBeGreaterThanOrEqual(item.score);
      expect(item.verdict.length).toBeGreaterThan(0);
      expect(item.note).toMatch(/[一二三四五六七八九][万条筒]/);
      expect(item.note).not.toMatch(/向听|进张|危险度|期望/);
      expect(item.action.type).toBe('discard');
    }
    for (let i = 1; i < items.length; i += 1) {
      expect(items[i - 1].stepIndex!).toBeLessThan(items[i].stepIndex!);
    }
  });

  it('复盘使用合法视图（不含他家暗牌）', () => {
    const g = new Game(SICHUAN_72, 321, { dealer: 0 });
    const rng = mulberry32(2);
    let guard = 0;
    while (g.phase !== 'ended' && guard < 4000) {
      const seat = g.actingSeats()[0];
      g.apply(greedyAction(g, seat, rng));
      guard += 1;
    }
    const steps = stepsFromReplay(g, 1);
    for (const s of steps) {
      for (const p of s.snapshot.players) if (p.seat !== 1) expect(p.hand).toHaveLength(0);
    }
  });
});
