import { describe, expect, it } from 'vitest';
import { SICHUAN_72, SICHUAN_108 } from '../src/engine/rules';
import { kindOfInstance, suitOf } from '../src/engine/tiles';
import { GameController, computePostActionDelayMs, computeThinkDelayMs, type UIState } from '../src/ui/controller';
import type { TableScene, TableState } from '../src/render/table';
import type { Sfx } from '../src/audio/sfx';
import type { Voice } from '../src/audio/voice';

interface Harness {
  readonly c: GameController;
  readonly renders: TableState[];
  readonly calls: string[];
  readonly scene: {
    tap(tile: number): void;
    swipe(tile: number): void;
    hold(tile: number | null): void;
  };
  states: UIState[];
}

function harness(cfg: typeof SICHUAN_108, seed: number): Harness {
  const renders: TableState[] = [];
  const calls: string[] = [];
  const sceneStub = {
    onTileTap: null,
    onTileSwipe: null,
    onTileHold: null,
    render: (s: TableState) => renders.push(s),
    pulse: () => calls.push('pulse'),
  };
  const scene = sceneStub as unknown as TableScene;
  const sfx = new Proxy({}, { get: (_t, name) => () => calls.push(`sfx:${String(name)}`) }) as unknown as Sfx;
  const voice = new Proxy({}, { get: () => () => {} }) as unknown as Voice;
  const c = new GameController(cfg, seed, 'medium', scene, sfx, voice);
  c.speed = 'fast';
  const h: Harness = {
    c,
    renders,
    calls,
    states: [],
    scene: {
      tap: (tile) => (sceneStub.onTileTap as ((t: number) => void) | null)?.(tile),
      swipe: (tile) => (sceneStub.onTileSwipe as ((t: number) => void) | null)?.(tile),
      hold: (tile) => (sceneStub.onTileHold as ((t: number | null) => void) | null)?.(tile),
    },
  };
  c.onChange = (s) => h.states.push(s);
  return h;
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** 实体牌编码：牌种 × 4 + 第几张 */
const inst = (kind: number, copy: number): number => kind * 4 + copy;

/** 座位 0 的 13 张非胡牌手牌（含一对一条），用于碰牌 / 出牌用例 */
const HAND0_13 = [
  inst(0, 0), inst(0, 1),
  inst(1, 0), inst(2, 0), inst(3, 0), inst(4, 0), inst(5, 0), inst(6, 0),
  inst(8, 0), inst(10, 0), inst(12, 0), inst(14, 0), inst(16, 0),
];

/**
 * 构造「座位 1 打出、座位 0 可碰」的受控牌局并返回被弃的牌。
 * 弃牌直接作用于引擎，控制器在下一次 sync 时统一处理 discard / pong 事件。
 */
function setupSeat0Pong(h: Harness): number {
  const hand1 = [
    inst(0, 2),
    inst(7, 0), inst(7, 1), inst(9, 0), inst(9, 1), inst(11, 0), inst(11, 1),
    inst(13, 0), inst(13, 1), inst(15, 0), inst(15, 1), inst(17, 0), inst(17, 1),
  ];
  h.c.game.debugSetup({
    hands: [HAND0_13, hand1, [], []],
    wall: Array.from({ length: 16 }, (_, i) => inst(10 + (i % 8), 2 + Math.floor(i / 8))),
    dealer: 1,
    firstTurn: false,
  });
  const tile = h.c.game.players[1].hand.find((t) => kindOfInstance(t) === 0)!;
  h.c.game.apply({ type: 'discard', seat: 1, tile });
  return tile;
}

describe('牌局控制器（不依赖浏览器）', () => {
  it('108 张：换三张 → 定缺 → 出牌，玩家操作被正确转发', async () => {
    const h = harness(SICHUAN_108, 2024);
    h.c.start();
    await wait(20);
    expect(h.states.at(-1)?.phase).toBe('swap');

    // 选 3 张同花色
    const hand = h.c.game.players[0].hand.slice();
    const bySuit = new Map<number, number[]>();
    for (const t of hand) {
      const s = suitOf(kindOfInstance(t));
      bySuit.set(s, [...(bySuit.get(s) ?? []), t]);
    }
    const pick = [...bySuit.values()].find((l) => l.length >= 3)!;
    for (const t of pick.slice(0, 3)) h.scene.tap(t);
    expect(h.states.at(-1)?.swapSelected).toHaveLength(3);

    h.c.submitSwap();
    await wait(400);
    expect(h.c.game.phase).toBe('dingque');
    expect(h.c.game.players.every((p) => p.hand.length === 13 || p.seat === 0)).toBe(true);

    h.c.submitDingque(0);
    await wait(400);
    expect(h.c.game.phase).toBe('play');
    expect(h.c.game.players[0].dingque).toBe(0);
    // 轮到玩家行动
    expect(h.states.at(-1)?.acting).toBe(true);
    h.c.dispose();
  });

  it('72 张：开局即出牌，单击选中、再次单击打出，AI 自动接续', async () => {
    const h = harness(SICHUAN_72, 7);
    h.c.start();
    await wait(20);
    expect(h.c.game.phase).toBe('play');
    const first = h.c.game.players[0].hand[0];
    h.scene.tap(first);
    const sel = h.renders.at(-1)?.selected;
    expect(sel).toBe(first);
    const before = h.c.game.actionLog.length;
    h.scene.tap(first); // 再次单击 → 打出
    expect(h.c.game.actionLog.length).toBeGreaterThanOrEqual(before + 1);
    expect(h.c.game.actionLog.slice(before).some((a) => a.seat === 0 && a.type === 'discard')).toBe(true);
    await wait(900);
    // AI 已自动行动，牌局推进
    expect(h.c.game.actionLog.length).toBeGreaterThan(before + 1);
    h.c.dispose();
  });

  it('上滑出牌与非法操作', async () => {
    const h = harness(SICHUAN_72, 9);
    h.c.start();
    await wait(20);
    const before = h.c.game.actionLog.length;
    const tile = h.c.game.players[0].hand[3];
    h.scene.swipe(tile);
    expect(h.c.game.actionLog.length).toBeGreaterThanOrEqual(before + 1);
    expect(h.c.game.actionLog.slice(before).some((a) => a.seat === 0 && a.type === 'discard')).toBe(true);

    // 合法性按牌种判断：手里没有的牌种点击不产生动作，并给出拒绝音效
    h.c.dispose();
    const h2 = harness(SICHUAN_72, 10);
    h2.c.start();
    await wait(20);
    const held = new Set(h2.c.game.players[0].hand.map((t) => kindOfInstance(t)));
    const absentKind = Array.from({ length: h2.c.game.kindTotal }, (_, k) => k).find((k) => !held.has(k))!;
    const logBefore2 = h2.c.game.actionLog.length;
    h2.scene.tap(absentKind * 4);
    expect(h2.calls).toContain('sfx:deny');
    expect(h2.c.game.actionLog.length).toBe(logBefore2);
    h2.c.dispose();
  });

  it('长按高亮同牌：按牌种高亮弃牌河与手牌', async () => {
    const h = harness(SICHUAN_72, 11);
    h.c.start();
    await wait(20);
    const tile = h.c.game.players[0].hand[0];
    h.scene.hold(tile);
    expect(h.renders.at(-1)?.highlightKinds).toEqual([kindOfInstance(tile)]);
    h.scene.hold(null);
    expect(h.renders.at(-1)?.highlightKinds).toEqual([]);
    h.c.dispose();
  });

  it('渲染状态只暴露玩家自己的手牌（他家只给数量）', async () => {
    const h = harness(SICHUAN_108, 12);
    h.c.start();
    await wait(20);
    const last = h.renders.at(-1)!;
    expect(last.seats[0].hand.length).toBeGreaterThan(0);
    for (const s of [1, 2, 3]) {
      expect(last.seats[s].hand).toHaveLength(0);
      expect(last.seats[s].handCount).toBe(13);
    }
    h.c.dispose();
  });

  it('换三张：点击不同花色自动切换，不卡死；智能选牌一键选出 3 张同花色', async () => {
    const h = harness(SICHUAN_108, 2025);
    h.c.start();
    await wait(20);
    const hand = h.c.game.players[0].hand.slice();
    const bySuit = new Map<number, number[]>();
    for (const t of hand) {
      const s = suitOf(kindOfInstance(t));
      bySuit.set(s, [...(bySuit.get(s) ?? []), t]);
    }
    const suitsWith3 = [...bySuit.entries()].filter(([, l]) => l.length >= 3);
    expect(suitsWith3.length).toBeGreaterThanOrEqual(2);
    const [suitA, listA] = suitsWith3[0];
    const [suitB, listB] = suitsWith3[1];

    // 先选 A 门两张，再点 B 门：自动切到 B 门，不报错
    h.scene.tap(listA[0]);
    h.scene.tap(listA[1]);
    expect(h.states.at(-1)?.swapSelected).toHaveLength(2);
    h.scene.tap(listB[0]);
    const after = h.states.at(-1)?.swapSelected ?? [];
    expect(after).toHaveLength(1);
    expect(suitOf(kindOfInstance(after[0]))).toBe(suitB);
    void suitA;

    // 智能选牌：直接给出 3 张同花色
    h.c.smartSwap();
    const smart = h.states.at(-1)?.swapSelected ?? [];
    expect(smart).toHaveLength(3);
    expect(new Set(smart.map((t) => suitOf(kindOfInstance(t)))).size).toBe(1);
    expect(h.states.at(-1)?.swapNames).toHaveLength(3);
    h.c.dispose();
  });

  it('定缺：浮条给出各门张数与推荐花色', async () => {
    const h = harness(SICHUAN_108, 2026);
    h.c.start();
    await wait(20);
    h.c.smartSwap();
    h.c.submitSwap();
    await wait(400);
    expect(h.c.game.phase).toBe('dingque');
    const st = h.states.at(-1)!;
    expect(st.dingque).toHaveLength(3);
    const total = st.dingque.reduce((n, d) => n + d.count, 0);
    expect(total).toBe(h.c.game.players[0].hand.length);
    const min = Math.min(...st.dingque.map((d) => d.count));
    for (const d of st.dingque) expect(d.recommended).toBe(d.count === min);
    h.c.dispose();
  });

  it('多杠精确选择：每个可杠牌种各一个按钮，act(type, kind) 精确执行', async () => {
    const h = harness(SICHUAN_72, 77);
    h.c.start();
    await wait(20);
    // 摆出「同时可暗杠与补杠」的牌型：手牌含四张二条 + 副露碰了三条
    const kinds = Array.from({ length: 18 }, (_, i) => i);
    const mk = (kind: number, copy: number): number => kind * 4 + copy;
    const hand = [mk(0, 0), mk(0, 1), mk(0, 2), mk(0, 3), mk(1, 0), mk(1, 1), mk(1, 2), mk(2, 0), mk(2, 1), mk(2, 2), mk(4, 0), mk(4, 1), mk(4, 2), mk(4, 3)];
    void kinds;
    h.c.game.debugSetup({
      hands: [hand, [], [], []],
      wall: Array.from({ length: 20 }, (_, i) => mk(10 + (i % 8), 0)),
      dealer: 0,
      firstTurn: true,
      melds: [[{ type: 'pong', kind: 2, tiles: [mk(2, 0), mk(2, 1), mk(2, 2)] }], [], [], []],
    });
    // 触发一次同步以刷新 UI 状态
    h.scene.tap(hand[4]);
    const st = h.states.at(-1)!;
    const gangs = st.actions.filter((a) => a.type === 'an_gang' || a.type === 'bu_gang');
    expect(gangs.length).toBeGreaterThanOrEqual(2);
    const anGang = gangs.find((a) => a.type === 'an_gang' && a.kind === 0)!;
    const buGang = gangs.find((a) => a.type === 'bu_gang' && a.kind === 2)!;
    expect(anGang.label).toContain('暗杠');
    expect(buGang.label).toContain('补杠');
    // 精确执行补杠（kind = 2）
    h.c.act('bu_gang', 2);
    const meld = h.c.game.players[0].melds.find((m) => m.type === 'bu_gang');
    expect(meld?.kind).toBe(2);
    h.c.dispose();
  });

  it('听牌浮层按 kind 严格去重', async () => {
    const h = harness(SICHUAN_72, 88);
    h.c.start();
    await wait(20);
    // 清一色听牌型：123 456 789 筒 + 22 条，单钓二条
    const mk = (kind: number, copy: number): number => kind * 4 + copy;
    const tiao = (rank: number, copy: number): number => mk(rank, copy);
    const tong = (rank: number, copy: number): number => mk(9 + rank, copy);
    const hand = [
      tong(0, 0), tong(1, 0), tong(2, 0),
      tong(3, 0), tong(4, 0), tong(5, 0),
      tong(6, 0), tong(7, 0), tong(8, 0),
      tiao(0, 0), tiao(1, 0), tiao(1, 1),
      tiao(3, 0),
    ];
    h.c.game.debugSetup({
      hands: [hand, [], [], []],
      wall: Array.from({ length: 20 }, (_, i) => mk(10 + (i % 8), 1)),
      dealer: 0,
      firstTurn: true,
    });
    h.scene.tap(hand[12]); // 选中单张四条，查看听牌提示
    const st = h.states.at(-1)!;
    const kinds = st.ting.map((t) => t.kind);
    expect(new Set(kinds).size).toBe(kinds.length);
    h.c.dispose();
  });

  it('同牌种对子：双击或上滑第 2 张实例也能正常打出（不触发 deny）', async () => {
    const hand = [
      inst(0, 0), inst(0, 1),
      inst(1, 0), inst(2, 0), inst(3, 0), inst(4, 0), inst(5, 0), inst(6, 0),
      inst(7, 0), inst(8, 0), inst(10, 0), inst(12, 0), inst(14, 0), inst(16, 0),
    ];
    const second = inst(0, 1);
    const setup = (h: Harness): void => {
      h.c.game.debugSetup({
        hands: [hand, [], [], []],
        wall: Array.from({ length: 16 }, (_, i) => inst(10 + (i % 8), 2 + Math.floor(i / 8))),
        dealer: 0,
        firstTurn: true,
      });
    };
    const denies = (h: Harness): number => h.calls.filter((c) => c === 'sfx:deny').length;

    // 双击第 2 张实例
    const h = harness(SICHUAN_72, 301);
    h.c.start();
    await wait(20);
    setup(h);
    // 引擎按牌种去重：合法弃牌里只有第 1 张实例
    const legalTiles = h.c.game.legalActionsFor(0).flatMap((a) => (a.type === 'discard' ? [a.tile] : []));
    expect(legalTiles).toContain(inst(0, 0));
    expect(legalTiles).not.toContain(second);
    const denyBefore = denies(h);
    const logBefore = h.c.game.actionLog.length;
    h.scene.tap(second);
    expect(h.renders.at(-1)?.selected).toBe(second);
    h.scene.tap(second);
    expect(denies(h)).toBe(denyBefore);
    expect(
      h.c.game.actionLog.slice(logBefore).some((a) => a.type === 'discard' && a.seat === 0 && a.tile === second),
    ).toBe(true);
    h.c.dispose();

    // 上滑第 2 张实例
    const h2 = harness(SICHUAN_72, 302);
    h2.c.start();
    await wait(20);
    setup(h2);
    const denyBefore2 = denies(h2);
    const logBefore2 = h2.c.game.actionLog.length;
    h2.scene.swipe(second);
    expect(denies(h2)).toBe(denyBefore2);
    expect(
      h2.c.game.actionLog.slice(logBefore2).some((a) => a.type === 'discard' && a.seat === 0 && a.tile === second),
    ).toBe(true);
    h2.c.dispose();
  });

  it('三张可同时碰和杠；碰后当轮能补杠，手里四张仍能暗杠', async () => {
    const h = harness(SICHUAN_72, 31);
    const hand0 = [
      inst(0, 0), inst(0, 1), inst(0, 2),
      inst(1, 0), inst(1, 1), inst(1, 2), inst(1, 3),
      inst(2, 0), inst(3, 0), inst(4, 0), inst(5, 0), inst(6, 0), inst(8, 0),
    ];
    const hand1 = [
      inst(0, 3),
      inst(7, 0), inst(7, 1), inst(9, 0), inst(9, 1), inst(11, 0), inst(11, 1),
      inst(13, 0), inst(13, 1), inst(15, 0), inst(15, 1), inst(17, 0), inst(17, 1),
    ];
    h.c.game.debugSetup({
      hands: [hand0, hand1, [], []],
      wall: Array.from({ length: 12 }, (_, i) => inst(10 + (i % 6), 2 + Math.floor(i / 6))),
      dealer: 1,
      firstTurn: false,
    });
    const tile = hand1[0];
    h.c.game.apply({ type: 'discard', seat: 1, tile });
    h.c.start();
    await wait(30);
    const claim = h.states.at(-1)!;
    expect(claim.actions.map((a) => a.type)).toEqual(expect.arrayContaining(['pong', 'ming_gang', 'pass']));
    h.c.act('pong');
    await wait(30);
    const turn = h.states.at(-1)!;
    expect(turn.actions.some((a) => a.type === 'bu_gang' && a.kind === 0)).toBe(true);
    expect(turn.actions.some((a) => a.type === 'an_gang' && a.kind === 1)).toBe(true);
    h.c.act('an_gang', 1);
    await wait(30);
    expect(h.c.game.players[0].melds.some((m) => m.type === 'an_gang' && m.kind === 1)).toBe(true);
    h.c.dispose();
  });

  it('摸进的牌渲染在最右侧', async () => {
    const h = harness(SICHUAN_72, 32);
    const hand0 = [0, 2, 4, 6, 8, 10, 12, 14, 16, 3, 5, 7, 9].map((k) => inst(k, 0));
    const drawn = inst(1, 0);
    h.c.game.debugSetup({
      hands: [hand0, [], [], []],
      wall: [drawn, inst(11, 1), inst(13, 1), inst(15, 1)],
      dealer: 0,
      firstTurn: false,
    });
    h.c.start();
    await wait(20);
    const shown = h.renders.at(-1)!.seats[0].hand;
    expect(shown.at(-1)).toBe(drawn);
    expect(h.renders.at(-1)!.seat0HasDrawn).toBe(true);
    h.c.dispose();
  });

  it('碰牌后末打牌标记被清空：lastDiscardTile 为 null', async () => {
    const h = harness(SICHUAN_72, 303);
    h.c.start();
    await wait(20);
    const tile = setupSeat0Pong(h);
    expect(h.c.game.events.some((e) => e.t === 'discard' && e.tile === tile)).toBe(true);
    h.c.act('pong');
    expect(h.c.game.events.some((e) => e.t === 'pong')).toBe(true);
    expect(h.renders.at(-1)?.lastDiscardTile).toBeNull();
    h.c.dispose();
  });

  it('seat0HasDrawn 按 pending 精确判断：碰后为 false、摸牌回合为 true', async () => {
    const h = harness(SICHUAN_72, 304);
    h.c.start();
    await wait(20);
    setupSeat0Pong(h);
    h.c.act('pong');
    const afterPong = h.c.game.pending;
    expect(afterPong?.kind === 'turn' && afterPong.seat === 0 && afterPong.drawn === null).toBe(true);
    expect(h.renders.at(-1)?.seat0HasDrawn).toBe(false);

    // 摸牌回合：庄家非首巡，摸进一张后 pending.drawn 非空
    h.c.game.debugSetup({
      hands: [HAND0_13, [], [], []],
      wall: Array.from({ length: 16 }, (_, i) => inst(10 + (i % 8), 2 + Math.floor(i / 8))),
      dealer: 0,
      firstTurn: false,
    });
    h.scene.hold(null); // 触发一次渲染
    const drawn = h.c.game.pending;
    expect(drawn?.kind === 'turn' && drawn.seat === 0 && drawn.drawn !== null).toBe(true);
    expect(h.renders.at(-1)?.seat0HasDrawn).toBe(true);
    h.c.dispose();
  });

  it('拟人出牌节奏：正常速明显慢于快速，手切思考长于摸切/定缺，碰杠胡后留播报停顿', () => {
    const mid = (): number => 0.5;
    const fastDiscard = computeThinkDelayMs({ speed: 'fast', actionType: 'discard', isObviousDiscard: false, handLength: 10, rand: mid });
    const normalDiscard = computeThinkDelayMs({ speed: 'normal', actionType: 'discard', isObviousDiscard: false, handLength: 10, rand: mid });
    const slowDiscard = computeThinkDelayMs({ speed: 'slow', actionType: 'discard', isObviousDiscard: false, handLength: 10, rand: mid });
    expect(normalDiscard).toBeGreaterThanOrEqual(700);
    expect(fastDiscard).toBeLessThan(normalDiscard);
    expect(slowDiscard).toBeGreaterThan(normalDiscard);

    const obvious = computeThinkDelayMs({ speed: 'normal', actionType: 'discard', isObviousDiscard: true, handLength: 10, rand: mid });
    expect(normalDiscard).toBeGreaterThan(obvious);

    const firstPass = computeThinkDelayMs({ speed: 'normal', actionType: 'pass', isClaimPassRepeat: false, rand: mid });
    const repeatPass = computeThinkDelayMs({ speed: 'normal', actionType: 'pass', isClaimPassRepeat: true, rand: mid });
    expect(firstPass).toBeGreaterThan(repeatPass);

    expect(computePostActionDelayMs('normal', 'pong')).toBeGreaterThan(500);
    expect(computePostActionDelayMs('normal', 'ming_gang')).toBeGreaterThan(computePostActionDelayMs('normal', 'pong'));
    expect(computePostActionDelayMs('normal', 'discard')).toBe(0);
  });
});
