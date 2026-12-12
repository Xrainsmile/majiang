import { describe, expect, it } from 'vitest';
import {
  buildDeck,
  kindOf,
  kindOfInstance,
  mulberry32,
  shuffle,
  tileLabel,
} from '../src/engine/tiles';
import { SICHUAN_72, SICHUAN_108, withOverrides } from '../src/engine/rules';
import { decomposeStandard, isSevenPairs, isWinning, totalTiles } from '../src/engine/decompose';
import { shanten, waitsOf } from '../src/engine/shanten';
import { evaluateWin, winAmount, type MeldInfo } from '../src/engine/fan';
import { Ledger } from '../src/engine/ledger';
import { countsOf, k, WAN, TIAO, TONG } from './helpers';

/** 独立实现的胡牌判定（与引擎算法不同，用于交叉校验） */
function bruteWin(counts: readonly number[], openMelds: number): boolean {
  const need = 4 - openMelds;
  if (totalTiles(counts) !== need * 3 + 2) return false;
  const memo = new Map<string, boolean>();
  const can = (c: number[], left: number): boolean => {
    const key = `${left}|${c.join(',')}`;
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    let i = 0;
    while (i < c.length && c[i] === 0) i += 1;
    let ok = false;
    if (i >= c.length) ok = left === 0;
    else if (left > 0) {
      const r = i % 9;
      if (c[i] >= 3) {
        const d = c.slice();
        d[i] -= 3;
        ok = can(d, left - 1);
      }
      if (!ok && r <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
        const d = c.slice();
        d[i] -= 1;
        d[i + 1] -= 1;
        d[i + 2] -= 1;
        ok = can(d, left - 1);
      }
    }
    memo.set(key, ok);
    return ok;
  };
  for (let p = 0; p < counts.length; p += 1) {
    if (counts[p] < 2) continue;
    const d = counts.slice();
    d[p] -= 2;
    if (can(d, need)) return true;
  }
  return false;
}

function randCounts(rng: () => number, total: number, kinds: number, size: number): number[] {
  const c = new Array<number>(kinds).fill(0);
  let left = size;
  while (left > 0) {
    const idx = Math.floor(rng() * kinds);
    if (c[idx] >= 4) continue;
    c[idx] += 1;
    left -= 1;
  }
  return c;
}

describe('牌张编码', () => {
  it('108 张 / 72 张牌堆规模与实例唯一', () => {
    const d108 = buildDeck(SICHUAN_108.suits);
    const d72 = buildDeck(SICHUAN_72.suits);
    expect(d108).toHaveLength(108);
    expect(d72).toHaveLength(72);
    expect(new Set(d108).size).toBe(108);
    expect(new Set(d72).size).toBe(72);
  });

  it('牌种与花色/点数互相对应', () => {
    for (let suit = 0; suit < 3; suit += 1) {
      for (let rank = 0; rank < 9; rank += 1) {
        const kind = kindOf(suit, rank);
        expect(kind % 9).toBe(rank);
        expect(Math.floor(kind / 9)).toBe(suit);
      }
    }
    expect(tileLabel(SICHUAN_108.suits, k(WAN, 0))).toBe('一万');
    expect(tileLabel(SICHUAN_108.suits, k(TIAO, 8))).toBe('九条');
    expect(tileLabel(SICHUAN_108.suits, k(TONG, 4))).toBe('五筒');
    expect(tileLabel(SICHUAN_72.suits, 0)).toBe('一条');
  });

  it('洗牌不改变牌堆内容', () => {
    const deck = buildDeck(SICHUAN_108.suits);
    const mixed = shuffle(deck, mulberry32(42));
    expect(mixed.slice().sort((a, b) => a - b)).toEqual(deck.slice().sort((a, b) => a - b));
  });

  it('实体牌可还原牌种', () => {
    for (const inst of buildDeck(SICHUAN_108.suits)) {
      expect(kindOfInstance(inst)).toBe(Math.floor(inst / 4));
    }
  });
});

describe('胡牌判定', () => {
  it('标准型：4 面子 + 1 将', () => {
    // 123m 456m 789m 123t 55t
    expect(isWinning(countsOf([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 13]), 0)).toBe(true);
  });

  it('暗七对', () => {
    expect(isWinning(countsOf([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6]), 0)).toBe(true);
    expect(isSevenPairs(countsOf([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6]), 0)).toBe(true);
  });

  it('龙七对（四张算两对）', () => {
    expect(isWinning(countsOf([0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5]), 0)).toBe(true);
  });

  it('副露后仍可胡', () => {
    // 2 副露 + 门清 123m 456m 99t
    expect(isWinning(countsOf([0, 1, 2, 3, 4, 5, 13, 13]), 2)).toBe(true);
  });

  it('非胡牌型返回 false', () => {
    expect(isWinning(countsOf([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14]), 0)).toBe(false);
    expect(isWinning(countsOf([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 7]), 0)).toBe(false);
    expect(isWinning(countsOf([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13]), 0)).toBe(false);
  });

  it('拆牌枚举数量正确', () => {
    const d = decomposeStandard(countsOf([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 13]), 0);
    expect(d.length).toBeGreaterThan(0);
    for (const dec of d) {
      expect(dec.concealed).toHaveLength(4);
      expect(dec.sevenPairs).toBe(false);
    }
  });

  it('随机 14 张手牌与独立实现交叉校验（5000 例）', () => {
    const rng = mulberry32(20261111);
    for (let i = 0; i < 5000; i += 1) {
      const counts = randCounts(rng, 27, 27, 14);
      expect(isWinning(counts, 0)).toBe(bruteWin(counts, 0));
    }
  });

  it('随机带副露手牌与独立实现交叉校验（2000 例）', () => {
    const rng = mulberry32(777);
    for (let i = 0; i < 2000; i += 1) {
      const melds = Math.floor(rng() * 4);
      const counts = randCounts(rng, 27, 27, (4 - melds) * 3 + 2);
      expect(isWinning(counts, melds)).toBe(bruteWin(counts, melds));
    }
  });
});

describe('向听数', () => {
  it('成胡牌型为 -1', () => {
    expect(shanten(countsOf([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 13]), 0)).toBe(-1);
    expect(shanten(countsOf([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6]), 0)).toBe(-1);
  });

  it('一向听 / 二向听示例', () => {
    // 123m 456m 789m 12t 55t 9t（14 张）→ 已听 3t
    expect(shanten(countsOf([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 13, 13, 17]), 0)).toBe(0);
    // 123m 456m 78m 12t 55t 9t（13 张）→ 一向听
    expect(shanten(countsOf([0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 13, 13, 17]), 0)).toBe(1);
    // 完全无搭子的 13 张
    expect(shanten(countsOf([0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24]), 0)).toBeGreaterThan(2);
  });

  it('听牌为 0 且 waitsOf 给出一致结果', () => {
    // 123m 456m 789m 99t 2t 4t → 听 3t(牌种 11)
    const counts = countsOf([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 10, 12]);
    expect(shanten(counts, 0)).toBe(0);
    expect(waitsOf(counts, 0)).toEqual([11]);
  });

  it('向听数与胡牌判定一致（随机 3000 例）', () => {
    const rng = mulberry32(99);
    for (let i = 0; i < 3000; i += 1) {
      const melds = Math.floor(rng() * 4);
      const counts = randCounts(rng, 27, 27, (4 - melds) * 3 + 2);
      const s = shanten(counts, melds);
      if (isWinning(counts, melds)) expect(s).toBe(-1);
      else expect(s).toBeGreaterThanOrEqual(0);
    }
  });

  it('向听数随进张单调不增（随机 1000 例）', () => {
    const rng = mulberry32(1234);
    for (let i = 0; i < 1000; i += 1) {
      const counts = randCounts(rng, 27, 27, 13);
      const base = shanten(counts, 0);
      for (let kind = 0; kind < 27; kind += 1) {
        if (counts[kind] >= 4) continue;
        const next = counts.slice();
        next[kind] += 1;
        expect(shanten(next, 0)).toBeLessThanOrEqual(base);
      }
    }
  });
});

describe('番型计算', () => {
  const cfg = SICHUAN_108;
  const base = (counts: readonly number[], melds: readonly MeldInfo[] = []) => ({
    cfg,
    counts,
    melds,
    winKind: -1,
    zimo: false,
  });

  const pong = (kind: number): MeldInfo => ({ type: 'pong', kind, tiles: [] });
  const gang = (kind: number, type: 'an_gang' | 'ming_gang' | 'bu_gang' = 'an_gang'): MeldInfo => ({
    type,
    kind,
    tiles: [],
  });

  it('平胡 0 番', () => {
    const r = evaluateWin(base(countsOf([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 13])));
    expect(r).not.toBeNull();
    expect(r!.fan).toBe(0);
    expect(r!.multiplier).toBe(1);
    expect(r!.items.map((i) => i.name)).toContain('平胡');
  });

  it('对对胡 1 番', () => {
    const r = evaluateWin(base(countsOf([0, 0, 0, 1, 1, 1, 2, 2, 2, 10, 10, 10, 13, 13])));
    expect(r!.fan).toBe(1);
    expect(r!.multiplier).toBe(2);
  });

  it('将对 3 番（全二五八刻子）', () => {
    const r = evaluateWin(base(countsOf([1, 1, 1, 4, 4, 4, 7, 7, 7, 10, 10, 10, 13, 13])));
    expect(r!.fan).toBe(3);
    expect(r!.items.map((i) => i.name)).toContain('将对');
  });

  it('清一色 2 番', () => {
    const r = evaluateWin(base(countsOf([0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 1, 2, 4, 4])));
    expect(r!.fan).toBe(2);
    expect(r!.items.map((i) => i.name)).toContain('清一色');
  });

  it('暗七对 2 番；龙七对 = 七对 + 根 = 3 番', () => {
    // 跨花色七对：11m 22m 33m 44m 11t 22t 33t
    expect(evaluateWin(base(countsOf([0, 0, 1, 1, 2, 2, 3, 3, 9, 9, 10, 10, 11, 11])))!.fan).toBe(2);
    // 1111m 22m 33m 11t 22t 33t → 暗七对 2 + 根 1 = 3
    const dragon = evaluateWin(base(countsOf([0, 0, 0, 0, 1, 1, 2, 2, 9, 9, 10, 10, 11, 11])))!;
    expect(dragon.fan).toBe(3);
    expect(dragon.items.map((i) => i.name)).toContain('根');
  });

  it('清一色七对 = 4 番', () => {
    const mixed = evaluateWin(base(countsOf([0, 0, 1, 1, 2, 2, 3, 3, 9, 9, 10, 10, 11, 11])))!;
    expect(mixed.items.map((i) => i.name)).not.toContain('清一色');
    expect(mixed.fan).toBe(2);
    // 全万字七对
    const all = evaluateWin(base(countsOf([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6])))!;
    expect(all.items.map((i) => i.name)).toContain('清一色');
    expect(all.fan).toBe(4);
  });

  it('带幺九 2 番', () => {
    // 123m 789m 123t 789t 11m
    const r = evaluateWin(base(countsOf([0, 1, 2, 6, 7, 8, 9, 10, 11, 15, 16, 17, 0, 0])));
    expect(r!.items.map((i) => i.name)).toContain('带幺九');
    expect(r!.fan).toBe(2);
  });

  it('金钩钓 + 对对胡 = 2 番', () => {
    const r = evaluateWin(base(countsOf([13, 13]), [pong(0), pong(1), pong(2), pong(3)]));
    expect(r!.items.map((i) => i.name)).toEqual(expect.arrayContaining(['对对胡', '金钩钓']));
    expect(r!.fan).toBe(2);
  });

  it('根：暗四张 +1 番，明杠/暗杠各 +1 番', () => {
    // 1111m 234m 567m 789t 55t
    const r = evaluateWin(base(countsOf([0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 13, 13])));
    expect(r!.items.map((i) => i.name)).toContain('根');
    // 2 副露（暗杠 6t + 碰 7t）+ 门清 123m 456m 99t
    const withGang = evaluateWin(base(countsOf([0, 1, 2, 3, 4, 5, 13, 13]), [gang(15), pong(16)]));
    expect(withGang!.fan).toBe(1);
    expect(withGang!.items.map((i) => i.name)).toContain('根');
  });

  it('自摸 / 杠上开花 / 杠上炮 / 抢杠胡 / 海底捞月 各 +1 番', () => {
    const counts = countsOf([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 13]);
    expect(evaluateWin({ ...base(counts), zimo: true })!.fan).toBe(1);
    expect(evaluateWin({ ...base(counts), gangShangKaiHua: true })!.fan).toBe(1);
    expect(evaluateWin({ ...base(counts), gangShangPao: true })!.fan).toBe(1);
    expect(evaluateWin({ ...base(counts), qiangGang: true })!.fan).toBe(1);
    expect(evaluateWin({ ...base(counts), haiDi: true })!.fan).toBe(1);
    expect(evaluateWin({ ...base(counts), zimo: true, haiDi: true })!.fan).toBe(2);
  });

  it('封顶 5 番 = 32 倍', () => {
    // 清一色 2 + 对对胡 1 + 根×2 + 自摸 1 = 6 → 封顶 5
    const counts = countsOf([2, 2, 2, 3, 3, 3, 4, 4]);
    const r = evaluateWin({ ...base(counts, [gang(0), gang(1)]), zimo: true })!;
    expect(r.fan).toBeGreaterThan(5);
    expect(r.multiplier).toBe(32);
    expect(r.capped).toBe(true);
  });

  it('不封顶配置按实际番数计', () => {
    const open = withOverrides(cfg, { maxFan: null });
    const counts = countsOf([2, 2, 2, 3, 3, 3, 4, 4]);
    const r = evaluateWin({ ...base(counts, [gang(0), gang(1)]), cfg: open, zimo: true })!;
    expect(r.fan).toBe(6);
    expect(r.multiplier).toBe(2 ** r.fan);
    expect(r.capped).toBe(false);
  });

  it('天胡 / 地胡 直接计满封顶番', () => {
    const counts = countsOf([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 13]);
    expect(evaluateWin({ ...base(counts), tianHu: true })!.multiplier).toBe(32);
    expect(evaluateWin({ ...base(counts), diHu: true })!.multiplier).toBe(32);
  });

  it('不封顶天胡 / 地胡：实际番数高于 5 番时保留原始高番并在 items 前追加标记', () => {
    const open = withOverrides(cfg, { maxFan: null });
    // 清一色 2 + 对对胡 1 + 根×2 + 自摸 1 = 6 番 > 5
    const counts = countsOf([2, 2, 2, 3, 3, 3, 4, 4]);
    const tian = evaluateWin({ ...base(counts, [gang(0), gang(1)]), cfg: open, zimo: true, tianHu: true })!;
    expect(tian.fan).toBe(6);
    expect(tian.multiplier).toBe(2 ** 6);
    expect(tian.capped).toBe(false);
    expect(tian.items[0].name).toBe('天胡');
    // 番数不被标记项重复计入：items 番数之和等于 fan
    expect(tian.items.reduce((s, it) => s + it.fan, 0)).toBe(tian.fan);

    const di = evaluateWin({ ...base(counts, [gang(0), gang(1)]), cfg: open, zimo: true, diHu: true })!;
    expect(di.fan).toBe(6);
    expect(di.multiplier).toBe(2 ** 6);
    expect(di.items[0].name).toBe('地胡');
  });

  it('不封顶天胡 / 地胡：实际番数不超过 5 番时仍按 5 番计', () => {
    const open = withOverrides(cfg, { maxFan: null });
    const counts = countsOf([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 13]);
    const r = evaluateWin({ ...base(counts), cfg: open, tianHu: true })!;
    expect(r.fan).toBe(5);
    expect(r.multiplier).toBe(32);
    expect(r.items.map((i) => i.name)).toEqual(['天胡']);
  });

  it('有封顶时天胡 / 地胡维持封顶番不变（高番牌型也不溢出）', () => {
    const counts = countsOf([2, 2, 2, 3, 3, 3, 4, 4]);
    const r = evaluateWin({ ...base(counts, [gang(0), gang(1)]), zimo: true, tianHu: true })!;
    expect(r.fan).toBe(5);
    expect(r.multiplier).toBe(32);
    expect(r.items).toEqual([{ name: '天胡', fan: 5 }]);
  });

  it('自摸加底模式：金额 = 底分 ×（倍率 + 1）', () => {
    const addFan = withOverrides(cfg, { zimoAddFan: true });
    const addBase = withOverrides(cfg, { zimoAddFan: false });
    const counts = countsOf([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 13]);
    const r1 = evaluateWin({ ...base(counts), cfg: addFan, zimo: true })!;
    const r2 = evaluateWin({ ...base(counts), cfg: addBase, zimo: true })!;
    expect(r1.fan).toBe(1);
    expect(r2.fan).toBe(0);
    expect(winAmount(addFan, r1, true)).toBe(200);
    expect(winAmount(addBase, r2, true)).toBe(200);
    expect(winAmount(addBase, r2, false)).toBe(100);
  });

  it('非胡牌型返回 null', () => {
    expect(evaluateWin(base(countsOf([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14])))).toBeNull();
  });
});

describe('账本', () => {
  it('任何流水下四家净和恒为 0', () => {
    const ledger = new Ledger(4);
    ledger.pay(0, 1, 200, 'zimo');
    ledger.pay(2, 1, 100, 'dianpao');
    ledger.pay(3, 0, 400, 'gang_zhigang');
    ledger.pay(1, 2, 50, 'tuishui');
    expect(ledger.sum).toBe(0);
    expect(ledger.balance).toEqual([200, 250, -50, -400]);
  });

  it('金额为 0 或自我支付不记流水', () => {
    const ledger = new Ledger(4);
    ledger.pay(0, 0, 100, 'zimo');
    ledger.pay(1, 2, 0, 'dianpao');
    expect(ledger.txs).toHaveLength(0);
  });
});
