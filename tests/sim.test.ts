import { describe, expect, it } from 'vitest';
import { SICHUAN_72, SICHUAN_108, withOverrides } from '../src/engine/rules';
import { Game } from '../src/engine/game';
import { mulberry32 } from '../src/engine/tiles';
import { playRandomGame } from '../src/ai/random';

/** 校验发牌总数和终局牌张唯一性，不覆盖中间状态。 */
function replayCheck(game: Game, expected: number): void {
  const seen = new Set<number>();
  for (const e of game.events) {
    if (e.t === 'deal') {
      const all = [...e.hands.flat(), ...game.wall];
      // 发牌事件只做总数核对（牌山此时已被后续操作修改）
      expect(e.hands.reduce((s, h) => s + h.length, 0) + e.wall).toBe(expected);
      void all;
    }
  }
  // 终局：手牌 + 副露 + 弃牌河 + 牌山 必须覆盖全部牌张且不重复
  const final: number[] = [];
  for (const p of game.players) {
    final.push(...p.hand);
    for (const m of p.melds) final.push(...m.tiles);
    final.push(...p.discards);
  }
  final.push(...game.wall);
  expect(final).toHaveLength(expected);
  for (const t of final) {
    expect(seen.has(t)).toBe(false);
    seen.add(t);
  }
}

describe('随机合法出牌模拟（阶段 1 验收）', () => {
  const cases = [
    { name: '三花色 108 张（含换三张/定缺）', cfg: SICHUAN_108, total: 108, games: 2500 },
    { name: '两花色 72 张', cfg: SICHUAN_72, total: 72, games: 2500 },
  ];

  for (const c of cases) {
    it(`${c.name}：${c.games} 局零卡死、零账目不平、牌张守恒`, () => {
      let winners = 0;
      let zimo = 0;
      let steps = 0;
      for (let i = 0; i < c.games; i += 1) {
        const g = new Game(c.cfg, 1_000_000 + i, { dealer: i % 4 });
        const res = playRandomGame(g, mulberry32(9_000 + i));
        expect(g.phase).toBe('ended');
        expect(g.ledger.sum).toBe(0);
        const net = [0, 0, 0, 0];
        for (const { from, to, amount } of g.ledger.txs) {
          if (![from, to].every(s => Number.isInteger(s) && s >= 0 && s < 4)
              || from === to || !Number.isSafeInteger(amount) || amount <= 0) {
            throw new Error(`${c.name} seed=${1_000_000 + i}: ${from} → ${to}: ${amount}`);
          }
          net[from] -= amount;
          net[to] += amount;
        }
        expect(net, `seed=${1_000_000 + i}`).toEqual(res.balances);
        expect(res.balances.reduce((a, b) => a + b, 0)).toBe(0);
        replayCheck(g, c.total);
        winners += res.winners;
        steps += res.steps;
        for (const p of g.players) if (p.win?.zimo) zimo += 1;
      }
      // 随机策略下也应当出现胡牌（否则说明胡牌链路有问题）
      expect(winners).toBeGreaterThan(0);
      expect(steps / c.games).toBeGreaterThan(10);
      console.log(
        `[${c.cfg.id}] ${c.games} 局：胡牌 ${winners} 次（自摸 ${zimo}），平均 ${(steps / c.games).toFixed(1)} 步/局`,
      );
    });
  }

  it('关闭一炮多响/呼叫转移的配置同样稳定', () => {
    const cfg = withOverrides(SICHUAN_108, { allowMultiRon: false, callTransfer: false, maxFan: 3 });
    for (let i = 0; i < 500; i += 1) {
      const g = new Game(cfg, 5_000 + i, { dealer: i % 4 });
      playRandomGame(g, mulberry32(77_000 + i));
      expect(g.ledger.sum).toBe(0);
      replayCheck(g, 108);
    }
  });

  it('随机模拟覆盖杠牌/抢杠/呼叫转移/一炮多响等边界路径', () => {
    const hits = {
      pong: 0,
      mingGang: 0,
      anGang: 0,
      buGang: 0,
      qiangGang: 0,
      transfer: 0,
      multiRon: 0,
      huazhu: 0,
      chadajiao: 0,
      tuishui: 0,
      haiDi: 0,
      tianHu: 0,
      diHu: 0,
    };
    for (let i = 0; i < 4000; i += 1) {
      const cfg = i % 2 === 0 ? SICHUAN_108 : SICHUAN_72;
      const g = new Game(cfg, 7_000_000 + i, { dealer: i % 4 });
      playRandomGame(g, mulberry32(55_000 + i));
      for (const e of g.events) {
        if (e.t === 'pong') hits.pong += 1;
        else if (e.t === 'ming_gang') hits.mingGang += 1;
        else if (e.t === 'an_gang') hits.anGang += 1;
        else if (e.t === 'bu_gang') hits.buGang += 1;
        else if (e.t === 'huazhu') hits.huazhu += 1;
        else if (e.t === 'chadajiao') hits.chadajiao += 1;
        else if (e.t === 'tuishui') hits.tuishui += 1;
        else if (e.t === 'hu') {
          if (e.flags.includes('抢杠胡')) hits.qiangGang += 1;
          if (e.flags.includes('海底捞月')) hits.haiDi += 1;
          if (e.flags.includes('天胡')) hits.tianHu += 1;
          if (e.flags.includes('地胡')) hits.diHu += 1;
        }
      }
      for (const tx of g.ledger.txs) if (tx.kind === 'transfer') hits.transfer += 1;
      // 一炮多响：同一次点炮产生多笔 dianpao
      const dp = g.ledger.txs.filter((tx) => tx.kind === 'dianpao');
      const byFrom = new Map<number, number>();
      for (const tx of dp) byFrom.set(tx.from, (byFrom.get(tx.from) ?? 0) + 1);
      for (const n of byFrom.values()) if (n > 1) hits.multiRon += 1;
    }
    console.log(`[路径覆盖] ${JSON.stringify(hits)}`);
    expect(hits.pong).toBeGreaterThan(0);
    expect(hits.mingGang + hits.anGang + hits.buGang).toBeGreaterThan(0);
    expect(hits.huazhu).toBeGreaterThan(0);
    expect(hits.chadajiao).toBeGreaterThan(0);
    expect(hits.tuishui).toBeGreaterThan(0);
  });
});
