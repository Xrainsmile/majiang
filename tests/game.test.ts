import { beforeEach, describe, expect, it } from 'vitest';
import { SICHUAN_72, SICHUAN_108, withOverrides } from '../src/engine/rules';
import { Game } from '../src/engine/game';
import { kindOfInstance, mulberry32 } from '../src/engine/tiles';
import {
  allTiles,
  buildTable,
  farHand,
  hand,
  markUsed,
  resetTiles,
  take,
  TENPAI_ON_11,
  TENPAI72_ON_11,
  typesOf,
} from './helpers';

const W = SICHUAN_108.suits;
const T72 = SICHUAN_72.suits;
const KT108 = 27;
const KT72 = 18;

beforeEach(() => {
  resetTiles();
});

/** 不带换三张/定缺的配置，便于受控摆牌 */
const PLAIN = withOverrides(SICHUAN_108, { swapThree: false, dingque: false });
const PLAIN72 = withOverrides(SICHUAN_72, { swapThree: false, dingque: false });

function setup(
  game: Game,
  table: { hands: number[][]; wall: number[] },
  dealer = 0,
  firstTurn = true,
  dingque?: number[],
): void {
  game.debugSetup({ hands: table.hands, wall: table.wall, dealer, firstTurn, dingque });
}

function tileOfKind(tiles: readonly number[], kind: number): number {
  const found = tiles.find((t) => kindOfInstance(t) === kind);
  if (found === undefined) throw new Error(`手牌中没有牌种 ${kind}`);
  return found;
}

/** 取牌山尾部（杠牌补牌位）的牌 */
function wallTail(game: Game): number {
  return game.wall[game.wall.length - 1];
}

function passClaims(game: Game): void {
  const pending = game.pending;
  if (!pending || (pending.kind !== 'claims' && pending.kind !== 'qiang')) return;
  for (const seat of [...pending.options.keys()]) {
    const now = game.pending;
    if (!now || (now.kind !== 'claims' && now.kind !== 'qiang')) return;
    if (!now.options.has(seat) || now.responses.has(seat)) continue;
    game.apply({ type: 'pass', seat });
  }
}

describe('发牌与开局流程', () => {
  it('108 张：庄 14 张、闲各 13 张、牌山 55 张', () => {
    const g = new Game(SICHUAN_108, 1, { dealer: 0 });
    expect(g.players[0].hand).toHaveLength(14);
    for (const s of [1, 2, 3]) expect(g.players[s].hand).toHaveLength(13);
    expect(g.wall).toHaveLength(55);
    expect(allTiles(g)).toHaveLength(108);
    expect(new Set(allTiles(g)).size).toBe(108);
  });

  it('72 张：庄 14 张、闲各 13 张、牌山 19 张', () => {
    const g = new Game(SICHUAN_72, 2, { dealer: 0 });
    expect(g.players[0].hand).toHaveLength(14);
    for (const s of [1, 2, 3]) expect(g.players[s].hand).toHaveLength(13);
    expect(g.wall).toHaveLength(19);
    expect(new Set(allTiles(g)).size).toBe(72);
  });

  it('换三张：四家各出同花色 3 张，按方向交换且牌张守恒', () => {
    const g = new Game(SICHUAN_108, 3, { dealer: 0, swapDirection: 0 });
    expect(g.phase).toBe('swap');
    const before = allTiles(g).slice().sort((a, b) => a - b);
    for (let i = 0; i < 4; i += 1) {
      const seat = g.actingSeats()[0];
      g.apply({ type: 'swap', seat, tiles: g.legalSwapSets(seat)[0] });
    }
    expect(g.phase).toBe('dingque');
    const ev = g.events.find((e) => e.t === 'swap');
    expect(ev).toBeDefined();
    if (ev?.t === 'swap') {
      for (let s = 0; s < 4; s += 1) expect(ev.received[s]).toHaveLength(3);
    }
    expect(g.players[0].hand).toHaveLength(14);
    for (const s of [1, 2, 3]) expect(g.players[s].hand).toHaveLength(13);
    expect(allTiles(g).slice().sort((a, b) => a - b)).toEqual(before);
  });

  it('换三张拒绝跨花色与数量不符', () => {
    const g = new Game(SICHUAN_108, 4, { dealer: 0, swapDirection: 0 });
    const h = g.players[0].hand;
    const other = h.find((t) => Math.floor(t / 36) !== Math.floor(h[0] / 36));
    expect(other).toBeDefined();
    expect(() => g.apply({ type: 'swap', seat: 0, tiles: [h[0], other!, h[1]] })).toThrow();
    expect(() => g.apply({ type: 'swap', seat: 0, tiles: [h[0], h[1]] })).toThrow();
  });

  it('定缺：四家各选一门后进入出牌阶段', () => {
    const g = new Game(withOverrides(SICHUAN_108, { swapThree: false }), 5, { dealer: 0 });
    expect(g.phase).toBe('dingque');
    for (let i = 0; i < 4; i += 1) {
      const seat = g.actingSeats()[0];
      g.apply({ type: 'dingque', seat, suit: 0 });
    }
    expect(g.phase).toBe('play');
    expect(g.pending).toMatchObject({ kind: 'turn', seat: 0, isFirstTurn: true });
    expect(g.events.some((e) => e.t === 'dingque')).toBe(true);
  });

  it('72 张模式直接开局（无换三张、无定缺）', () => {
    const g = new Game(SICHUAN_72, 6, { dealer: 0 });
    expect(g.phase).toBe('play');
    expect(g.pending).toMatchObject({ kind: 'turn', seat: 0, isFirstTurn: true });
  });
});

describe('出牌与声明', () => {
  it('碰牌：二张碰出，轮到碰牌方出牌且不摸牌，牌张守恒', () => {
    const rng = mulberry32(11);
    const p1 = hand([
      [20, 2],
      ...Array.from({ length: 11 }, (_, i) => [i, 1] as const),
    ]);
    const dealerHand = [...farHand(13, W, rng, KT108, [20]), ...take(20)];
    const table = buildTable(W, [dealerHand, p1, null, null], 20);
    const g = new Game(PLAIN, 1);
    setup(g, table);
    const total = allTiles(g).length;
    g.apply({ type: 'discard', seat: 0, tile: tileOfKind(dealerHand, 20) });
    expect(g.pending?.kind).toBe('claims');
    expect(typesOf(g.legalActionsFor(1))).toEqual(['pass', 'pong']);
    g.apply({ type: 'pong', seat: 1 });
    expect(g.players[1].melds).toHaveLength(1);
    expect(g.players[1].melds[0].type).toBe('pong');
    expect(g.pending).toMatchObject({ kind: 'turn', seat: 1, drawn: null });
    expect(g.players[0].discards).toHaveLength(0);
    expect(allTiles(g)).toHaveLength(total);
    expect(new Set(allTiles(g)).size).toBe(total);
  });

  it('点炮：按番数结算且牌局继续（血战），胡牌方不再行动', () => {
    const rng = mulberry32(12);
    const p1 = hand(TENPAI_ON_11);
    const dealerHand = [...farHand(13, W, rng, KT108, [11]), ...take(11)];
    const table = buildTable(W, [dealerHand, p1, null, null], 20);
    const g = new Game(PLAIN, 1);
    setup(g, table);
    g.apply({ type: 'discard', seat: 0, tile: tileOfKind(dealerHand, 11) });
    expect(typesOf(g.legalActionsFor(1))).toContain('ron');
    g.apply({ type: 'ron', seat: 1 });
    expect(g.players[1].won).toBe(true);
    expect(g.players[1].win?.from).toBe(0);
    expect(g.ledger.balance[1]).toBe(100); // 平胡 0 番 = 1 倍底分
    expect(g.ledger.balance[0]).toBe(-100);
    expect(g.ledger.sum).toBe(0);
    expect(g.phase).toBe('play');
    expect(g.actingSeats()).not.toContain(1);
  });

  it('一炮多响：两家同时胡点炮牌，分别结算', () => {
    const rng = mulberry32(13);
    const p1 = hand(TENPAI_ON_11);
    const p2 = hand(TENPAI_ON_11);
    const avoid = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    const dealerHand = [...farHand(13, W, rng, KT108, avoid), ...take(11)];
    const table = buildTable(W, [dealerHand, p1, p2, null], 20);
    const g = new Game(PLAIN, 1);
    setup(g, table);
    g.apply({ type: 'discard', seat: 0, tile: tileOfKind(dealerHand, 11) });
    expect(g.pending?.kind).toBe('claims');
    expect(g.pending?.kind === 'claims' ? [...g.pending.options.keys()].sort() : []).toEqual([1, 2]);
    g.apply({ type: 'ron', seat: 1 });
    g.apply({ type: 'ron', seat: 2 });
    expect(g.players[1].won).toBe(true);
    expect(g.players[2].won).toBe(true);
    expect(g.ledger.balance).toEqual([-200, 100, 100, 0]);
    expect(g.ledger.sum).toBe(0);
  });

  it('一炮多响关闭时只算最近一家', () => {
    const rng = mulberry32(14);
    const single = withOverrides(PLAIN, { allowMultiRon: false });
    const p1 = hand(TENPAI_ON_11);
    const p2 = hand(TENPAI_ON_11);
    const avoid = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    const dealerHand = [...farHand(13, W, rng, KT108, avoid), ...take(11)];
    const table = buildTable(W, [dealerHand, p1, p2, null], 20);
    const g = new Game(single, 1);
    setup(g, table);
    g.apply({ type: 'discard', seat: 0, tile: tileOfKind(dealerHand, 11) });
    g.apply({ type: 'ron', seat: 1 });
    g.apply({ type: 'ron', seat: 2 });
    expect(g.players[1].won).toBe(true);
    expect(g.players[2].won).toBe(false);
  });

  it('点炮胡：跳过放炮者下家，由胡牌者下家摸牌', () => {
    const rng = mulberry32(17);
    const p2 = hand(TENPAI_ON_11);
    const junk1 = farHand(13, W, rng, KT108, [11]);
    const dealerHand = [...farHand(13, W, rng, KT108, [11]), ...take(11)];
    const table = buildTable(W, [dealerHand, junk1, p2, null], 20);
    const g = new Game(PLAIN, 1);
    setup(g, table);
    g.apply({ type: 'discard', seat: 0, tile: tileOfKind(dealerHand, 11) });
    const keys = g.pending?.kind === 'claims' ? [...g.pending.options.keys()] : [];
    expect(keys).toContain(2);
    for (const s of keys) {
      if (s !== 2) g.apply({ type: 'pass', seat: s });
    }
    g.apply({ type: 'ron', seat: 2 });
    expect(g.players[2].won).toBe(true);
    // 胡牌者（座位 2）的下家是座位 3，而不是放炮者下家座位 1
    expect(g.pending).toMatchObject({ kind: 'turn', seat: 3 });
    expect(g.players[3].hand).toHaveLength(14);
    expect(g.players[1].hand).toHaveLength(13);
    expect(g.ledger.sum).toBe(0);
  });

  it('一炮多响：由离放炮者最远的胡牌者的下家摸牌', () => {
    const rng = mulberry32(18);
    const p2 = hand(TENPAI_ON_11);
    const p3 = hand(TENPAI_ON_11);
    const junk1 = farHand(13, W, rng, KT108, [11]);
    const dealerHand = [...farHand(13, W, rng, KT108, [11]), ...take(11)];
    const table = buildTable(W, [dealerHand, junk1, p2, p3], 20);
    const g = new Game(PLAIN, 1);
    setup(g, table);
    g.apply({ type: 'discard', seat: 0, tile: tileOfKind(dealerHand, 11) });
    const keys = g.pending?.kind === 'claims' ? [...g.pending.options.keys()] : [];
    expect(keys).toEqual(expect.arrayContaining([2, 3]));
    for (const s of keys) {
      if (s !== 2 && s !== 3) g.apply({ type: 'pass', seat: s });
    }
    g.apply({ type: 'ron', seat: 2 });
    g.apply({ type: 'ron', seat: 3 });
    expect(g.players[2].won).toBe(true);
    expect(g.players[3].won).toBe(true);
    // 最后一位胡牌者（座位 3）的下家是座位 0，而不是放炮者下家座位 1
    expect(g.pending).toMatchObject({ kind: 'turn', seat: 0 });
    expect(g.players[0].hand).toHaveLength(14);
    expect(g.players[1].hand).toHaveLength(13);
    expect(g.ledger.sum).toBe(0);
  });

  it('自摸：其余未胡家各付，自摸 +1 番', () => {
    const rng = mulberry32(15);
    const p1 = hand(TENPAI_ON_11);
    const winTile = take(11);
    const dealerHand = farHand(14, W, rng, KT108, [11]);
    const table = buildTable(W, [dealerHand, p1, null, null], 20, winTile);
    const g = new Game(PLAIN, 1);
    setup(g, table);
    g.players[1].hasDrawn = true; // 排除地胡，聚焦自摸加番
    g.apply({ type: 'discard', seat: 0, tile: dealerHand[0] });
    if (g.pending?.kind === 'claims') {
      for (const s of [...g.pending.options.keys()]) g.apply({ type: 'pass', seat: s });
    }
    expect(g.pending).toMatchObject({ kind: 'turn', seat: 1, drawn: winTile[0] });
    g.apply({ type: 'zimo', seat: 1 });
    expect(g.players[1].won).toBe(true);
    expect(g.players[1].win?.fan.items.map((i) => i.name)).toContain('自摸');
    expect(g.players[1].win?.paid).toBe(3 * 200);
    expect(g.ledger.balance).toEqual([-200, 600, -200, -200]);
    expect(g.ledger.sum).toBe(0);
  });

  it('天胡：庄家起手直接胡，计满封顶番', () => {
    const dealerHand = [...hand(TENPAI_ON_11), ...take(11)];
    const table = buildTable(W, [dealerHand, null, null, null], 20);
    const g = new Game(PLAIN, 1);
    setup(g, table);
    g.apply({ type: 'zimo', seat: 0 });
    expect(g.players[0].win?.flags).toContain('天胡');
    expect(g.players[0].win?.fan.multiplier).toBe(32);
  });

  it('地胡：闲家首次摸牌即胡', () => {
    const rng = mulberry32(16);
    const dealerHand = farHand(14, W, rng, KT108, [11]);
    const p1 = hand(TENPAI_ON_11);
    const winTile = take(11);
    const table = buildTable(W, [dealerHand, p1, null, null], 20, winTile);
    const g = new Game(PLAIN, 1);
    setup(g, table);
    g.apply({ type: 'discard', seat: 0, tile: dealerHand[0] });
    if (g.pending?.kind === 'claims') {
      for (const s of [...g.pending.options.keys()]) g.apply({ type: 'pass', seat: s });
    }
    expect(g.pending).toMatchObject({ kind: 'turn', seat: 1 });
    g.apply({ type: 'zimo', seat: 1 });
    expect(g.players[1].win?.flags).toContain('地胡');
    expect(g.players[1].win?.fan.multiplier).toBe(32);
  });
});

describe('刮风下雨', () => {
  it('直杠：放杠方即时付 2 倍底分，随后从牌尾补牌', () => {
    const rng = mulberry32(21);
    const p1 = hand([
      [20, 3],
      ...Array.from({ length: 10 }, (_, i) => [i, 1] as const),
    ]);
    const dealerHand = [...farHand(13, W, rng, KT108, [20]), ...take(20)];
    const table = buildTable(W, [dealerHand, p1, null, null], 20);
    const g = new Game(PLAIN, 1);
    setup(g, table);
    const tail = wallTail(g);
    g.apply({ type: 'discard', seat: 0, tile: tileOfKind(dealerHand, 20) });
    expect(typesOf(g.legalActionsFor(1))).toContain('ming_gang');
    g.apply({ type: 'ming_gang', seat: 1 });
    expect(g.ledger.balance).toEqual([-200, 200, 0, 0]);
    expect(g.players[1].melds[0].type).toBe('ming_gang');
    expect(g.pending).toMatchObject({ kind: 'turn', seat: 1, afterGang: true, drawn: tail });
    expect(g.players[1].hand.at(-1)).toBe(tail);
  });

  it('暗杠：其余未胡家各付 2 倍底分', () => {
    const rng = mulberry32(22);
    const dealerHand = [...take(20, 4), ...farHand(10, W, rng, KT108, [20])];
    const table = buildTable(W, [dealerHand, null, null, null], 20);
    const g = new Game(PLAIN, 1);
    setup(g, table);
    g.apply({ type: 'an_gang', seat: 0, kind: 20 });
    expect(g.players[0].melds[0].type).toBe('an_gang');
    expect(g.ledger.balance).toEqual([600, -200, -200, -200]);
    expect(g.pending).toMatchObject({ kind: 'turn', seat: 0, afterGang: true });
  });

  it('补杠：其余未胡家各付 1 倍底分', () => {
    const rng = mulberry32(23);
    const meldTiles = take(20, 3);
    const dealerHand = [...take(20, 1), ...farHand(10, W, rng, KT108, [20])];
    const table = buildTable(W, [dealerHand, null, null, null], 20);
    const g = new Game(PLAIN, 1);
    setup(g, table);
    g.players[0].melds = [{ type: 'pong', kind: 20, tiles: meldTiles }];
    expect(typesOf(g.legalActionsFor(0))).toContain('bu_gang');
    g.apply({ type: 'bu_gang', seat: 0, kind: 20 });
    expect(g.players[0].melds[0].type).toBe('bu_gang');
    expect(g.ledger.balance).toEqual([300, -100, -100, -100]);
  });

  it('摸进的牌留在最右侧，不按顺序插进手牌', () => {
    const base = hand([
      [0, 1],
      [2, 1],
      [4, 1],
      [6, 1],
      [8, 1],
      [10, 1],
      [12, 1],
      [14, 1],
      [16, 1],
      [18, 1],
      [20, 1],
      [22, 1],
      [24, 1],
    ]);
    const drawn = take(1, 1)[0];
    const table = buildTable(W, [base, null, null, null], 10, [drawn]);
    const g = new Game(PLAIN, 1);
    setup(g, table, 0, false);
    const got = g.players[0].hand;
    expect(got.at(-1)).toBe(drawn);
    const rest = got.slice(0, -1);
    expect(rest).not.toContain(drawn);
    expect([...rest].sort((a, b) => a - b)).toEqual(rest);
  });

  it('三张相同时可碰可杠；碰后当轮可补杠，另有四张仍可暗杠', () => {
    const rng = mulberry32(26);
    const p1 = hand([
      [20, 3],
      [21, 4],
      ...Array.from({ length: 6 }, (_, i) => [i, 1] as const),
    ]);
    const dealerHand = [...farHand(13, W, rng, KT108, [20, 21]), ...take(20)];
    const table = buildTable(W, [dealerHand, p1, null, null], 20);
    const g = new Game(PLAIN, 1);
    setup(g, table);
    g.apply({ type: 'discard', seat: 0, tile: tileOfKind(dealerHand, 20) });
    expect(typesOf(g.legalActionsFor(1))).toEqual(expect.arrayContaining(['pong', 'ming_gang']));
    g.apply({ type: 'pong', seat: 1 });
    expect(g.handCounts(1)[20]).toBe(1);
    expect(g.handCounts(1)[21]).toBe(4);
    const kinds = g.legalActionsFor(1);
    expect(kinds.some((a) => a.type === 'bu_gang' && a.kind === 20)).toBe(true);
    expect(kinds.some((a) => a.type === 'an_gang' && a.kind === 21)).toBe(true);
  });

  it('碰后打出别的牌，下一轮自己摸牌仍可补杠', () => {
    const rng = mulberry32(27);
    const p1 = hand([
      [20, 3],
      ...Array.from({ length: 10 }, (_, i) => [i, 1] as const),
    ]);
    const dealerHand = [...farHand(13, W, rng, KT108, [20]), ...take(20)];
    const table = buildTable(W, [dealerHand, p1, null, null], 20);
    const g = new Game(PLAIN, 1);
    setup(g, table);
    g.apply({ type: 'discard', seat: 0, tile: tileOfKind(dealerHand, 20) });
    g.apply({ type: 'pong', seat: 1 });
    const junk = g.players[1].hand.find((t) => kindOfInstance(t) !== 20)!;
    g.apply({ type: 'discard', seat: 1, tile: junk });
    passClaims(g);
    // 下家、对家、上家各打一轮，再回到碰牌者摸牌
    for (const seat of [2, 3, 0]) {
      expect(g.pending).toMatchObject({ kind: 'turn', seat });
      const tile = g.players[seat].hand.find((t) => kindOfInstance(t) !== 20)!;
      g.apply({ type: 'discard', seat, tile });
      passClaims(g);
    }
    expect(g.pending).toMatchObject({ kind: 'turn', seat: 1 });
    expect(g.pending?.kind === 'turn' && g.pending.drawn).toBeTruthy();
    expect(g.players[1].hand.at(-1)).toBe(g.pending?.kind === 'turn' ? g.pending.drawn : null);
    expect(g.legalActionsFor(1).some((a) => a.type === 'bu_gang' && a.kind === 20)).toBe(true);
  });

  it('碰后回合允许补杠', () => {
    const rng = mulberry32(24);
    const p1 = hand([
      [20, 3],
      ...Array.from({ length: 10 }, (_, i) => [i, 1] as const),
    ]);
    const dealerHand = [...farHand(13, W, rng, KT108, [20]), ...take(20)];
    const table = buildTable(W, [dealerHand, p1, null, null], 20);
    const g = new Game(PLAIN, 1);
    setup(g, table);
    g.apply({ type: 'discard', seat: 0, tile: tileOfKind(dealerHand, 20) });
    g.apply({ type: 'pong', seat: 1 });
    expect(typesOf(g.legalActionsFor(1))).toContain('bu_gang');
    g.apply({ type: 'bu_gang', seat: 1, kind: 20 });
    expect(g.players[1].melds[0].type).toBe('bu_gang');
  });

  it('牌山为空时禁止开杠', () => {
    const rng = mulberry32(25);
    const dealerHand = [...take(20, 4), ...farHand(10, W, rng, KT108, [20])];
    const table = buildTable(W, [dealerHand, null, null, null], 0);
    const g = new Game(PLAIN, 1);
    setup(g, table);
    expect(typesOf(g.legalActionsFor(0))).not.toContain('an_gang');
  });
});

describe('抢杠胡与呼叫转移', () => {
  it('抢杠胡：补杠牌被抢，胡牌方 +1 番且杠不成立', () => {
    const rng = mulberry32(31);
    const p1 = hand(TENPAI_ON_11);
    const meldTiles = take(11, 3);
    const dealerHand = [...take(11, 1), ...farHand(10, W, rng, KT108, [11])];
    const table = buildTable(W, [dealerHand, p1, null, null], 20);
    const g = new Game(PLAIN, 1);
    setup(g, table);
    g.players[0].melds = [{ type: 'pong', kind: 11, tiles: meldTiles }];
    const total = allTiles(g).length;
    g.apply({ type: 'bu_gang', seat: 0, kind: 11 });
    expect(g.pending?.kind).toBe('qiang');
    expect(typesOf(g.legalActionsFor(1))).toEqual(['pass', 'ron']);
    g.apply({ type: 'ron', seat: 1 });
    expect(g.players[1].won).toBe(true);
    expect(g.players[1].win?.flags).toContain('抢杠胡');
    expect(g.players[0].melds[0].type).toBe('pong');
    expect(g.ledger.txs.some((t) => t.kind === 'gang_bugang')).toBe(false);
    expect(allTiles(g)).toHaveLength(total);
    expect(new Set(allTiles(g)).size).toBe(total);
  });

  it('呼叫转移：杠后点炮，杠钱转给胡牌方', () => {
    const rng = mulberry32(32);
    const p1 = hand(TENPAI_ON_11);
    const dealerHand = [...take(20, 4), ...farHand(10, W, rng, KT108, [20, 11])];
    const paoTile = take(11);
    const table = buildTable(W, [dealerHand, p1, null, null], 20, [], paoTile);
    const g = new Game(PLAIN, 1);
    setup(g, table);
    g.apply({ type: 'an_gang', seat: 0, kind: 20 });
    expect(g.ledger.balance).toEqual([600, -200, -200, -200]);
    const drawn = g.pending?.kind === 'turn' ? g.pending.drawn : null;
    expect(drawn).toBe(paoTile[0]);
    g.apply({ type: 'discard', seat: 0, tile: drawn! });
    expect(typesOf(g.legalActionsFor(1))).toContain('ron');
    g.apply({ type: 'ron', seat: 1 });
    const transfer = g.ledger.txs.filter((t) => t.kind === 'transfer');
    expect(transfer).toHaveLength(3);
    expect(transfer.every((t) => t.to === 1 && t.from === 0)).toBe(true);
    expect(g.players[1].win?.flags).toContain('杠上炮');
    expect(g.ledger.sum).toBe(0);
  });

  it('抢杠胡：跳过补杠者下家，由胡牌者下家摸牌且牌张守恒', () => {
    const rng = mulberry32(33);
    const p2 = hand(TENPAI_ON_11);
    const junk1 = farHand(13, W, rng, KT108, [11]);
    const meldTiles = take(11, 3);
    const dealerHand = [...take(11, 1), ...farHand(10, W, rng, KT108, [11])];
    const table = buildTable(W, [dealerHand, junk1, p2, null], 20);
    const g = new Game(PLAIN, 1);
    setup(g, table);
    g.players[0].melds = [{ type: 'pong', kind: 11, tiles: meldTiles }];
    const total = allTiles(g).length;
    g.apply({ type: 'bu_gang', seat: 0, kind: 11 });
    expect(g.pending?.kind).toBe('qiang');
    const keys = g.pending?.kind === 'qiang' ? [...g.pending.options.keys()] : [];
    expect(keys).toContain(2);
    for (const s of keys) {
      if (s !== 2) g.apply({ type: 'pass', seat: s });
    }
    g.apply({ type: 'ron', seat: 2 });
    expect(g.players[2].won).toBe(true);
    expect(g.players[2].win?.flags).toContain('抢杠胡');
    expect(g.players[0].melds[0].type).toBe('pong');
    expect(g.players[0].discards).toHaveLength(1);
    expect(kindOfInstance(g.players[0].discards[0])).toBe(11);
    // 胡牌者（座位 2）的下家是座位 3，而不是补杠者下家座位 1
    expect(g.pending).toMatchObject({ kind: 'turn', seat: 3 });
    expect(g.players[3].hand).toHaveLength(14);
    expect(g.players[1].hand).toHaveLength(13);
    expect(allTiles(g)).toHaveLength(total);
    expect(new Set(allTiles(g)).size).toBe(total);
    expect(g.ledger.sum).toBe(0);
  });
});

describe('短牌山边界（72 张）', () => {
  it('牌山 19 张：自动摸打至荒庄，账目守恒', () => {
    const g = new Game(PLAIN72, 7, { dealer: 0 });
    expect(g.wall).toHaveLength(19);
    let guard = 0;
    while (g.phase !== 'ended' && guard < 500) {
      const seat = g.actingSeats()[0];
      const acts = g.legalActionsFor(seat);
      g.apply(acts.find((a) => a.type === 'discard') ?? acts[0]);
      guard += 1;
    }
    expect(g.phase).toBe('ended');
    expect(g.ledger.sum).toBe(0);
    expect(new Set(allTiles(g)).size).toBe(72);
  });

  it('最后 1 张摸牌自摸触发海底捞月', () => {
    const p1 = hand(TENPAI72_ON_11);
    const winTile = take(11);
    const table = buildTable(T72, [null, p1, null, null], 1, winTile);
    const g = new Game(PLAIN72, 1);
    setup(g, table, 1, false);
    // 座位 1 首次摸牌即最后一张，且牌山已空 → 海底捞月
    g.players[1].hasDrawn = true;
    g.pending = { kind: 'turn', seat: 1, drawn: winTile[0], afterGang: false, isFirstTurn: false, firstDraw: false };
    g.players[1].hand = [...p1, ...winTile];
    g.apply({ type: 'zimo', seat: 1 });
    expect(g.players[1].win?.flags).toContain('海底捞月');
    expect(g.ledger.sum).toBe(0);
  });
});

describe('荒庄结算', () => {
  it('查大叫：未听牌者按听牌者最大可能番数赔付', () => {
    const rng = mulberry32(41);
    const p1 = hand(TENPAI_ON_11);
    const avoid = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    const junk = () => farHand(13, W, rng, KT108, avoid);
    const table = buildTable(W, [junk(), p1, junk(), junk()], 0);
    const g = new Game(PLAIN, 1);
    setup(g, table, 0, false); // 牌山为空 → 直接进入荒庄结算
    expect(g.phase).toBe('ended');
    expect(g.players[1].win).toBeNull();
    const chadajiao = g.ledger.txs.filter((t) => t.kind === 'chadajiao');
    expect(chadajiao.length).toBeGreaterThan(0);
    expect(chadajiao.every((t) => t.to === 1)).toBe(true);
    expect(g.ledger.balance[1]).toBeGreaterThan(0);
    expect(g.ledger.sum).toBe(0);
  });

  it('退税：未听牌者退还本局已收杠钱', () => {
    const rng = mulberry32(42);
    const p1 = hand(TENPAI_ON_11);
    const dealerHand = [...take(20, 4), ...farHand(10, W, rng, KT108, [20, 11])];
    const table = buildTable(W, [dealerHand, p1, null, null], 1);
    const g = new Game(PLAIN, 1);
    setup(g, table);
    g.apply({ type: 'an_gang', seat: 0, kind: 20 });
    const drawn = g.pending?.kind === 'turn' ? g.pending.drawn : null;
    expect(drawn).not.toBeNull();
    g.apply({ type: 'discard', seat: 0, tile: drawn! });
    for (let guard = 0; guard < 50 && g.phase === 'play'; guard += 1) {
      const seat = g.actingSeats()[0];
      const acts = g.legalActionsFor(seat);
      g.apply(acts.find((a) => a.type === 'discard') ?? acts.find((a) => a.type === 'pass') ?? acts[0]);
    }
    expect(g.phase).toBe('ended');
    const tuishui = g.ledger.txs.filter((t) => t.kind === 'tuishui');
    expect(tuishui.length).toBeGreaterThan(0);
    expect(tuishui.every((t) => t.from === 0)).toBe(true);
    expect(g.ledger.sum).toBe(0);
  });

  it('查花猪：未打完缺门者赔封顶番', () => {
    const rng = mulberry32(43);
    const dq = withOverrides(SICHUAN_108, { swapThree: false });
    const p1 = hand(TENPAI_ON_11);
    const wanKinds = [0, 1, 2, 3, 4, 5, 6, 7, 8];
    const junk = () => farHand(13, W, rng, KT108, wanKinds);
    const table = buildTable(W, [junk(), p1, junk(), junk()], 0);
    const g = new Game(dq, 1);
    setup(g, table, 0, false, [0, 0, 0, 0]);
    expect(g.phase).toBe('ended');
    const huazhu = g.ledger.txs.filter((t) => t.kind === 'huazhu');
    expect(huazhu.some((t) => t.from === 1)).toBe(true);
    expect(g.ledger.sum).toBe(0);
  });

  it('定缺后缺门牌不可碰杠', () => {
    const rng = mulberry32(44);
    const dq = withOverrides(SICHUAN_108, { swapThree: false });
    const p1 = hand([
      [20, 2],
      ...Array.from({ length: 11 }, (_, i) => [i, 1] as const),
    ]);
    const dealerHand = [...farHand(13, W, rng, KT108, [20]), ...take(20)];
    const table = buildTable(W, [dealerHand, p1, null, null], 20);
    const g = new Game(dq, 1);
    // 座位 1 定缺筒（花色下标 2），打出的正是筒 → 不可碰
    setup(g, table, 0, true, [0, 2, 0, 0]);
    g.apply({ type: 'discard', seat: 0, tile: tileOfKind(dealerHand, 20) });
    expect(g.pending?.kind).not.toBe('claims');
  });

  it('缺门未打完不可胡牌', () => {
    const rng = mulberry32(45);
    const dq = withOverrides(SICHUAN_108, { swapThree: false });
    const p1 = hand(TENPAI_ON_11);
    const dealerHand = [...farHand(13, W, rng, KT108, [11]), ...take(11)];
    const table = buildTable(W, [dealerHand, p1, null, null], 20);
    const g = new Game(dq, 1);
    // 座位 1 定缺条（花色下标 1），但手牌含条 → 不可胡
    setup(g, table, 0, true, [0, 1, 0, 0]);
    g.apply({ type: 'discard', seat: 0, tile: tileOfKind(dealerHand, 11) });
    if (g.pending?.kind === 'claims') {
      expect(typesOf(g.legalActionsFor(1))).not.toContain('ron');
    }
  });

  it('查花猪：已胡退场玩家不再参与花猪赔付（也不收赔）', () => {
    const rng = mulberry32(46);
    const dq = withOverrides(SICHUAN_108, { swapThree: false });
    // 座位 1 听 3 条（定缺筒，手里无筒 → 可点炮胡）；座位 2 手牌含万且定缺万 → 花猪
    const p1 = hand(TENPAI_ON_11);
    const p2 = hand([
      [0, 1],
      [1, 1],
      [2, 1],
      [3, 1],
      [4, 1],
      [5, 1],
      [6, 1],
      [7, 1],
      [8, 1],
      [20, 2],
      [21, 2],
    ]);
    // 庄家手牌避开万与 3 条，定缺万 → 不是花猪；座位 3 不定缺（-1）→ 不是花猪
    const dealerHand = [...farHand(13, W, rng, KT108, [0, 1, 2, 3, 4, 5, 6, 7, 8, 11]), ...take(11)];
    const table = buildTable(W, [dealerHand, p1, p2, null], 0); // 牌山为空 → 点炮后直接荒庄
    const g = new Game(dq, 1);
    setup(g, table, 0, true, [0, 2, 0, -1]);
    g.apply({ type: 'discard', seat: 0, tile: tileOfKind(dealerHand, 11) });
    expect(typesOf(g.legalActionsFor(1))).toContain('ron');
    const keys = g.pending?.kind === 'claims' ? [...g.pending.options.keys()] : [];
    for (const s of keys) {
      if (s !== 1) g.apply({ type: 'pass', seat: s });
    }
    g.apply({ type: 'ron', seat: 1 });
    expect(g.players[1].won).toBe(true);
    // 胡牌者下家（座位 2）起手摸牌 → 牌山为空 → 进入荒庄结算
    expect(g.phase).toBe('ended');
    const huazhu = g.ledger.txs.filter((t) => t.kind === 'huazhu');
    // 花猪（座位 2）只赔仍在场的 0、3，绝不向已胡退场的座位 1 赔付
    expect(huazhu).toHaveLength(2);
    expect(huazhu.every((t) => t.from === 2 && t.to !== 1)).toBe(true);
    expect(huazhu.map((t) => t.to).sort()).toEqual([0, 3]);
    expect(g.ledger.balance[1]).toBe(100); // 座位 1 只收点炮钱（平胡 0 番）
    expect(g.ledger.sum).toBe(0);
  });
});

describe('牌张守恒（受控摆牌）', () => {
  it('摆牌后场上牌张唯一且总数正确', () => {
    const rng = mulberry32(51);
    const dealerHand = [...take(20, 4), ...farHand(10, W, rng, KT108, [20])];
    const table = buildTable(W, [dealerHand, null, null, null], 20);
    const g = new Game(PLAIN, 1);
    setup(g, table);
    const total = allTiles(g).length;
    expect(total).toBe(table.wall.length + table.hands.reduce((s, h) => s + h.length, 0));
    expect(new Set(allTiles(g)).size).toBe(total);
  });
});

describe('换三张私有记忆（快照）', () => {
  it('快照只含视角座位自己的换出/换入牌，clone 与 fromSnapshot 一致且不泄露他家', () => {
    const g = new Game(SICHUAN_108, 3, { dealer: 0, swapDirection: 0 });
    expect(g.phase).toBe('swap');
    for (let i = 0; i < 4; i += 1) {
      const seat = g.actingSeats()[0];
      g.apply({ type: 'swap', seat, tiles: g.legalSwapSets(seat)[0] });
    }
    const ev = g.events.find((e) => e.t === 'swap');
    if (ev?.t !== 'swap') throw new Error('缺少换三张事件');

    for (const seat of [0, 1, 2, 3]) {
      const snap = g.toSnapshot(seat);
      expect(snap.swapMemory).toEqual({
        direction: ev.direction,
        given: ev.picks[seat],
        received: ev.received[seat],
      });
      // 只有本人三项字段，不含他家换牌
      expect(Object.keys(snap.swapMemory!).sort()).toEqual(['direction', 'given', 'received']);
      expect(snap.swapMemory!.given).toHaveLength(3);
      expect(snap.swapMemory!.received).toHaveLength(3);
      // clone 后一致
      expect(g.clone().toSnapshot(seat).swapMemory).toEqual(snap.swapMemory);
      // fromSnapshot 往返一致，且不会把视角记忆泄露给其他视角
      const back = Game.fromSnapshot(snap);
      expect(back.toSnapshot(seat).swapMemory).toEqual(snap.swapMemory);
      expect(back.toSnapshot((seat + 1) % 4).swapMemory).toBeNull();
    }
  });

  it('换三张未完成或关闭时 swapMemory 为 null', () => {
    const swapping = new Game(SICHUAN_108, 3, { dealer: 0, swapDirection: 0 });
    expect(swapping.phase).toBe('swap');
    expect(swapping.toSnapshot(0).swapMemory).toBeNull();

    const plain = new Game(withOverrides(SICHUAN_108, { swapThree: false }), 5, { dealer: 0 });
    expect(plain.toSnapshot(0).swapMemory).toBeNull();
  });
});
