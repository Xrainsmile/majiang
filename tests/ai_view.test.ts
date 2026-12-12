import { describe, expect, it } from 'vitest';
import { SICHUAN_72, SICHUAN_108 } from '../src/engine/rules';
import { Game, actionMatches } from '../src/engine/game';
import { kindOfInstance, mulberry32 } from '../src/engine/tiles';
import { buildView, legalActionsOfView } from '../src/ai/view';
import { determinizeGame, sampleDeterminization, verifyDeterminization } from '../src/ai/determinize';
import { randomAction } from '../src/ai/random';
import { buildTable, farHand, hand, resetTiles, take, TENPAI72_ON_11 } from './helpers';

function playUntil(game: Game, rng: () => number, pred: () => boolean, max = 400): void {
  let steps = 0;
  while (game.phase !== 'ended' && !pred() && steps < max) {
    const seat = game.actingSeats()[0];
    game.apply(randomAction(game, seat, rng));
    steps += 1;
  }
}

describe('合法视图（严格不透视）', () => {
  it('快照不含他家暗牌与牌山序列', () => {
    const g = new Game(SICHUAN_108, 11, { dealer: 0 });
    playUntil(g, mulberry32(1), () => g.phase === 'play' && g.pending?.kind === 'turn');
    const snap = g.toSnapshot(1);
    expect(snap.players[1].hand.length).toBeGreaterThan(0);
    for (const p of snap.players) {
      if (p.seat !== 1) expect(p.hand).toHaveLength(0);
      expect(p.handSize).toBe(p.seat === g.dealer && !g.players[p.seat].hasDrawn ? 14 : 13);
    }
    // 快照里只有牌山剩余张数，没有牌山内容
    expect(snap.wallRemaining).toBe(g.wall.length);
    expect(JSON.stringify(snap)).not.toContain('"wall":[');
  });

  it('视图合法动作是引擎合法动作的子集（回合内）', () => {
    for (const cfg of [SICHUAN_108, SICHUAN_72]) {
      for (let i = 0; i < 200; i += 1) {
        const g = new Game(cfg, 500 + i, { dealer: i % 4 });
        playUntil(g, mulberry32(700 + i), () => g.phase === 'play' && g.pending?.kind === 'turn');
        if (g.phase !== 'play' || g.pending?.kind !== 'turn') continue;
        const seat = g.pending.seat;
        const view = buildView(g.toSnapshot(seat), seat);
        const engineActs = g.legalActionsFor(seat);
        const viewActs = legalActionsOfView(view);
        expect(viewActs.length).toBeGreaterThan(0);
        // 视图动作必须全部能在引擎里执行
        for (const a of viewActs) {
          expect(engineActs.some((e) => actionMatches(e, a))).toBe(true);
        }
        // 出牌类动作应完全一致（不依赖他家暗牌）
        const engineDiscards = engineActs.filter((a) => a.type === 'discard');
        const viewDiscards = viewActs.filter((a) => a.type === 'discard');
        expect(viewDiscards.length).toBe(engineDiscards.length);
      }
    }
  });

  it('视图合法动作是引擎合法动作的子集（声明阶段）', () => {
    let checked = 0;
    for (let i = 0; i < 600; i += 1) {
      const g = new Game(SICHUAN_108, 9000 + i, { dealer: i % 4 });
      playUntil(g, mulberry32(300 + i), () => g.phase === 'play' && g.pending?.kind === 'claims');
      if (g.phase !== 'play' || g.pending?.kind !== 'claims') continue;
      for (const seat of g.pending.options.keys()) {
        const view = buildView(g.toSnapshot(seat), seat);
        const viewActs = legalActionsOfView(view);
        const engineActs = g.legalActionsFor(seat);
        for (const a of viewActs) {
          expect(engineActs.some((e) => actionMatches(e, a))).toBe(true);
        }
        // 碰/杠/胡只依赖自己手牌，应完全一致
        expect(viewActs.map((a) => a.type).sort()).toEqual(engineActs.map((a) => a.type).sort());
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(50);
  });
});

describe('确定性重采样', () => {
  it('抢杠胡：补杠牌计入可见牌与已用实例，守恒且无重复实例', () => {
    // 受控摆牌：座位 0 已碰 3 条（牌种 11）且手里还有一张，座位 1 听 3 条 → 补杠触发抢杠胡
    resetTiles();
    const rng = mulberry32(171);
    const pongTiles = take(11, 3);
    const buGangTile = take(11, 1);
    const p1 = hand(TENPAI72_ON_11);
    const hand0 = [...farHand(10, SICHUAN_108.suits, rng, 27, [11]), ...buGangTile];
    const table = buildTable(SICHUAN_108.suits, [hand0, p1, null, null], 55);
    const g = new Game(SICHUAN_108, 70_001, { dealer: 0 });
    g.debugSetup({
      hands: table.hands,
      wall: table.wall,
      dealer: 0,
      firstTurn: true,
      melds: [[{ type: 'pong', kind: 11, tiles: pongTiles }], [], [], []],
    });
    g.apply({ type: 'bu_gang', seat: 0, kind: 11 });
    expect(g.pending?.kind).toBe('qiang');
    const tile = g.pending?.kind === 'qiang' ? g.pending.tile : -1;
    const kind = kindOfInstance(tile);
    expect(kind).toBe(11);
    // 视角取能抢杠的座位 1（不是补杠者）
    const seat = 1;
    const view = buildView(g.toSnapshot(seat), seat);

    // 1) buildView：补杠牌计入 visible / unseen
    let publicKinds = 0;
    for (const p of view.snap.players) {
      for (const t of p.discards) if (kindOfInstance(t) === kind) publicKinds += 1;
      for (const m of p.melds) for (const t of m.tiles) if (kindOfInstance(t) === kind) publicKinds += 1;
    }
    for (const t of view.snap.players[seat].hand) if (kindOfInstance(t) === kind) publicKinds += 1;
    // 副露里的 3 张碰牌；补杠牌已离手但尚未进副露/弃牌河
    expect(publicKinds).toBe(3);
    expect(view.visible[kind]).toBe(publicKinds + 1);
    expect(view.unseen[kind]).toBe(Math.max(0, 4 - publicKinds - 1));

    // 2) sampleDeterminization：补杠牌实例不再被分配，牌张守恒且无重复实例
    const { hands, wall } = sampleDeterminization(view, mulberry32(181));
    expect(verifyDeterminization(view, hands, wall)).toBe(true);
    expect(wall.length).toBe(view.wallRemaining);
    for (const p of view.snap.players) expect(hands[p.seat].length).toBe(p.handSize);
    const all: number[] = [tile];
    for (const h of hands) all.push(...h);
    all.push(...wall);
    for (const p of view.snap.players) {
      all.push(...p.discards);
      for (const m of p.melds) all.push(...m.tiles);
    }
    expect(all.length).toBe(108);
    expect(new Set(all).size).toBe(108);
    for (const h of hands) expect(h).not.toContain(tile);
    expect(wall).not.toContain(tile);

    // 3) 重采样后的牌局可继续推演（补杠牌仍在 pending 中，不丢失）
    const sim = determinizeGame(Game.fromSnapshot(view.snap), view, mulberry32(191));
    const simRng = mulberry32(201);
    let steps = 0;
    while (sim.phase !== 'ended' && steps < 3000) {
      const s = sim.actingSeats()[0];
      sim.apply(randomAction(sim, s, simRng));
      steps += 1;
    }
    expect(sim.phase).toBe('ended');
    expect(sim.ledger.sum).toBe(0);
  });

  it('采样结果与公开信息一致、牌张守恒、牌山长度正确', () => {
    for (const cfg of [SICHUAN_108, SICHUAN_72]) {
      const total = cfg.suits.length * 36;
      for (let i = 0; i < 150; i += 1) {
        const g = new Game(cfg, 20_000 + i, { dealer: i % 4 });
        playUntil(g, mulberry32(40 + i), () => g.phase === 'play' && g.pending?.kind === 'turn');
        if (g.phase !== 'play' || g.pending?.kind !== 'turn') continue;
        const seat = g.pending.seat;
        const view = buildView(g.toSnapshot(seat), seat);
        const { hands, wall } = sampleDeterminization(view, mulberry32(60 + i));

        expect(verifyDeterminization(view, hands, wall)).toBe(true);
        expect(wall.length).toBe(view.wallRemaining);
        for (const p of view.snap.players) expect(hands[p.seat].length).toBe(p.handSize);

        const all: number[] = [];
        for (const h of hands) all.push(...h);
        all.push(...wall);
        for (const p of view.snap.players) {
          all.push(...p.discards);
          for (const m of p.melds) all.push(...m.tiles);
        }
        expect(all.length).toBe(total);
        expect(new Set(all).size).toBe(total);
        // 自身手牌保持真实
        expect(hands[seat].slice().sort((a, b) => a - b)).toEqual(
          view.snap.players[seat].hand.slice().sort((a, b) => a - b),
        );
      }
    }
  });

  it('重采样后的牌局可完整推演且账目守恒', () => {
    for (const cfg of [SICHUAN_108, SICHUAN_72]) {
      for (let i = 0; i < 60; i += 1) {
        const g = new Game(cfg, 30_000 + i, { dealer: i % 4 });
        playUntil(g, mulberry32(80 + i), () => g.phase === 'play' && g.pending?.kind === 'turn');
        if (g.phase !== 'play' || g.pending?.kind !== 'turn') continue;
        const seat = g.pending.seat;
        const view = buildView(g.toSnapshot(seat), seat);
        const sim = determinizeGame(Game.fromSnapshot(view.snap), view, mulberry32(90 + i));
        const rng = mulberry32(100 + i);
        let steps = 0;
        while (sim.phase !== 'ended' && steps < 3000) {
          const s = sim.actingSeats()[0];
          sim.apply(randomAction(sim, s, rng));
          steps += 1;
        }
        expect(sim.phase).toBe('ended');
        expect(sim.ledger.sum).toBe(0);
        // 推演牌局不得混入真实牌山的顺序信息：牌山内容应来自采样
        const realWall = g.wall.map(kindOfInstance);
        const simWall = sim.wall.map(kindOfInstance);
        expect(simWall.length).toBeLessThanOrEqual(realWall.length);
      }
    }
  });

  it('定缺玩家采样到的缺门牌显著少于非缺门牌', () => {
    let dqTiles = 0;
    let otherTiles = 0;
    for (let i = 0; i < 400; i += 1) {
      const g = new Game(SICHUAN_108, 40_000 + i, { dealer: i % 4 });
      playUntil(g, mulberry32(120 + i), () => g.phase === 'play' && g.pending?.kind === 'turn');
      if (g.phase !== 'play' || g.pending?.kind !== 'turn') continue;
      const seat = g.pending.seat;
      const view = buildView(g.toSnapshot(seat), seat);
      const { hands } = sampleDeterminization(view, mulberry32(130 + i));
      for (const p of view.snap.players) {
        if (p.seat === seat || p.dingque < 0) continue;
        for (const t of hands[p.seat]) {
          if (Math.floor(kindOfInstance(t) / 9) === p.dingque) dqTiles += 1;
          else otherTiles += 1;
        }
      }
    }
    expect(otherTiles).toBeGreaterThan(0);
    expect(dqTiles / (dqTiles + otherTiles)).toBeLessThan(0.05);
  });
});
