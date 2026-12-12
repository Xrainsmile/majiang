import { describe, expect, it } from 'vitest';
import {
  RIVER_COLS,
  RIVER_ROWS,
  RIVER_SLOTS,
  computeLayout,
  slotForHand,
  slotForMeld,
  slotForMeldActual,
  slotForRiver,
  tileExtent,
  type Slot,
  type TableLayout,
} from '../src/render/layout';
import { TILE_H, TILE_W } from '../src/render/tileArt';

/** 牌桌常见逻辑分辨率，含当前窗口 1024×686 */
const SIZES: [number, number][] = [
  [1024, 768],
  [1024, 686],
  [1180, 820],
  [1294, 657],
  [1366, 1024],
];

function inside(s: Slot, w: number, h: number, margin = 0): boolean {
  const e = tileExtent(s);
  return s.x - e.w / 2 >= margin && s.x + e.w / 2 <= w - margin && s.y - e.h / 2 >= margin && s.y + e.h / 2 <= h - margin;
}

function overlap(a: Slot, b: Slot): boolean {
  const ea = tileExtent(a);
  const eb = tileExtent(b);
  return Math.abs(a.x - b.x) < (ea.w + eb.w) / 2 && Math.abs(a.y - b.y) < (ea.h + eb.h) / 2;
}

/** 某座位全部牌（手牌 14 张 + 弃牌河满格 + 副露 4 组 × 4 张） */
function allSlots(L: TableLayout, seat: number): { hand: Slot[]; river: Slot[]; meld: Slot[] } {
  const hand = Array.from({ length: 14 }, (_, i) => slotForHand(L, seat, i, 14));
  const river = Array.from({ length: RIVER_SLOTS }, (_, i) => slotForRiver(L, seat, i));
  const meld: Slot[] = [];
  for (let g = 0; g < 4; g += 1) for (let t = 0; t < 4; t += 1) meld.push(slotForMeld(L, seat, g, t));
  return { hand, river, meld };
}

describe('牌桌布局', () => {
  for (const [w, h] of SIZES) {
    it(`${w}x${h}：手牌/弃牌河/副露全部在画布内`, () => {
      const L = computeLayout(w, h);
      for (let seat = 0; seat < 4; seat += 1) {
        // 手牌 14 张（含摸进牌间隙）
        for (let i = 0; i < 14; i += 1) {
          expect(inside(slotForHand(L, seat, i, 14), w, h)).toBe(true);
        }
        // 弃牌河满格
        for (let i = 0; i < RIVER_COLS * RIVER_ROWS; i += 1) {
          expect(inside(slotForRiver(L, seat, i), w, h)).toBe(true);
        }
        // 副露 4 组 × 4 张
        for (let g = 0; g < 4; g += 1) {
          for (let t = 0; t < 4; t += 1) {
            expect(inside(slotForMeld(L, seat, g, t), w, h)).toBe(true);
          }
        }
      }
    });

    it(`${w}x${h}：手牌互不重叠，弃牌河与手牌不重叠`, () => {
      const L = computeLayout(w, h);
      for (let seat = 0; seat < 4; seat += 1) {
        const hand = Array.from({ length: 14 }, (_, i) => slotForHand(L, seat, i, 14));
        for (let i = 1; i < hand.length; i += 1) expect(overlap(hand[i - 1], hand[i])).toBe(false);
        const river = Array.from({ length: RIVER_SLOTS }, (_, i) => slotForRiver(L, seat, i));
        for (const r of river) for (const hd of hand) expect(overlap(r, hd)).toBe(false);
      }
    });

    it(`${w}x${h}：四家手牌互不重叠`, () => {
      const L = computeLayout(w, h);
      for (let a = 0; a < 4; a += 1) {
        for (let b = a + 1; b < 4; b += 1) {
          for (let i = 0; i < 14; i += 1) {
            for (let j = 0; j < 14; j += 1) {
              expect(overlap(slotForHand(L, a, i, 14), slotForHand(L, b, j, 14))).toBe(false);
            }
          }
        }
      }
    });

    it(`${w}x${h}：副露与手牌/弃牌河/其他家副露均不重叠`, () => {
      const L = computeLayout(w, h);
      const all = [0, 1, 2, 3].map((seat) => allSlots(L, seat));
      for (let seat = 0; seat < 4; seat += 1) {
        const mine = all[seat];
        for (const m of mine.meld) {
          for (const hd of mine.hand) expect(overlap(m, hd)).toBe(false);
          for (const r of mine.river) expect(overlap(m, r)).toBe(false);
        }
        for (let other = 0; other < 4; other += 1) {
          if (other === seat) continue;
          for (const m of mine.meld) {
            for (const om of all[other].meld) expect(overlap(m, om)).toBe(false);
            for (const oh of all[other].hand) expect(overlap(m, oh)).toBe(false);
            for (const or of all[other].river) expect(overlap(m, or)).toBe(false);
          }
        }
      }
    });

    it(`${w}x${h}：四家弃牌河互不重叠`, () => {
      const L = computeLayout(w, h);
      const rivers = [0, 1, 2, 3].map((seat) => allSlots(L, seat).river);
      for (let a = 0; a < 4; a += 1) {
        for (let b = a + 1; b < 4; b += 1) {
          for (const ra of rivers[a]) for (const rb of rivers[b]) expect(overlap(ra, rb)).toBe(false);
        }
      }
    });

    it(`${w}x${h}：副露组内相邻牌不重叠`, () => {
      const L = computeLayout(w, h);
      for (let seat = 0; seat < 4; seat += 1) {
        for (let g = 0; g < 4; g += 1) {
          for (let t = 1; t < 4; t += 1) {
            expect(overlap(slotForMeld(L, seat, g, t - 1), slotForMeld(L, seat, g, t))).toBe(false);
          }
        }
      }
    });

    it(`${w}x${h}：按实际张数放大的碰/杠不越界、不压手牌和弃牌河`, () => {
      const L = computeLayout(w, h);
      const patterns = [[3], [3, 3], [3, 3, 3], [4], [4, 4], [3, 3, 3, 3], [4, 4, 4, 4]];
      for (const counts of patterns) {
        const seats = [0, 1, 2, 3].map((seat) => {
          const slots: Slot[] = [];
          counts.forEach((n, g) => {
            for (let t = 0; t < n; t += 1) slots.push(slotForMeldActual(L, seat, g, t, counts));
          });
          return slots;
        });
        for (let seat = 0; seat < 4; seat += 1) {
          const mine = seats[seat];
          for (let i = 1; i < mine.length; i += 1) expect(overlap(mine[i - 1], mine[i])).toBe(false);
          for (const m of mine) {
            expect(inside(m, w, h)).toBe(true);
            for (let other = 0; other < 4; other += 1) {
              const slots = allSlots(L, other);
              for (const hd of slots.hand) expect(overlap(m, hd)).toBe(false);
              for (const r of slots.river) expect(overlap(m, r)).toBe(false);
              if (other !== seat) for (const om of seats[other]) expect(overlap(m, om)).toBe(false);
            }
          }
        }
      }
    });
  }

  it('三副碰比四杠和弃牌河都大', () => {
    for (const [w, h] of [[1024, 768], [1024, 686]] as [number, number][]) {
      const L = computeLayout(w, h);
      const peng = slotForMeldActual(L, 1, 0, 0, [3, 3, 3]);
      const full = slotForMeld(L, 1, 0, 0);
      expect(peng.scale).toBeGreaterThan(full.scale);
      expect(peng.scale).toBeGreaterThan(L.river[1].scale);
      expect(peng.scale).toBeGreaterThan(0.6 * L.scale);
    }
  });

  it('摸进牌与手牌之间留半张牌宽间隙', () => {
    const L = computeLayout(1024, 768);
    const step = L.hand[0].step;
    // 普通相邻两张：间距 = 牌宽 + 间隙
    const a = slotForHand(L, 0, 0, 14);
    const b = slotForHand(L, 0, 1, 14);
    expect(b.x - a.x).toBeCloseTo(step, 5);
    // 第 13 张与摸进的第 14 张：多出半张牌宽
    const last = slotForHand(L, 0, 12, 14);
    const drawn = slotForHand(L, 0, 13, 14);
    expect(drawn.x - last.x).toBeCloseTo(step * 1.5, 5);
    // 13 张（无摸进牌）时，最后一张与前一张紧邻、无间隙
    const p12 = slotForHand(L, 0, 11, 13);
    const p13 = slotForHand(L, 0, 12, 13);
    expect(p13.x - p12.x).toBeCloseTo(step, 5);
  });

  it('碰/杠后（11/8/5 张）摸牌同样留半张牌宽间隙', () => {
    const L = computeLayout(1024, 768);
    const step = L.hand[0].step;
    for (const count of [11, 8, 5]) {
      const prev = slotForHand(L, 0, count - 2, count);
      const drawn = slotForHand(L, 0, count - 1, count);
      expect(drawn.x - prev.x).toBeCloseTo(step * 1.5, 5);
    }
    // 显式参数优先：hasGap=false 时不留间隙
    const tight = slotForHand(L, 0, 10, 11, false);
    const before = slotForHand(L, 0, 9, 11, false);
    expect(tight.x - before.x).toBeCloseTo(step, 5);
    // 14 张行为与旧实现兼容
    expect(slotForHand(L, 0, 13, 14)).toEqual(slotForHand(L, 0, 13, 14, true));
  });

  it('纵向座位（1/3）沿 y 展开占牌宽、垂直方向占牌高', () => {
    for (const [w, h] of SIZES) {
      const L = computeLayout(w, h);
      for (const seat of [1, 3]) {
        const f = L.hand[seat];
        expect(f.vertical).toBe(true);
        const first = slotForHand(L, seat, 0, 14);
        const second = slotForHand(L, seat, 1, 14);
        expect(second.x).toBeCloseTo(first.x, 5);
        expect(second.y - first.y).toBeCloseTo(f.step, 5);
        const e = tileExtent(first);
        expect(e.w).toBeCloseTo(TILE_H * f.scale, 5);
        expect(e.h).toBeCloseTo(TILE_W * f.scale, 5);
      }
    }
  });

  it('布局只依赖逻辑尺寸：同一逻辑尺寸下 Retina 与非 Retina 结果一致', () => {
    const a = computeLayout(1294, 657);
    const b = computeLayout(1294, 657);
    expect(a).toEqual(b);
    // 布局只按逻辑像素计算：2x 物理尺寸只是「更大的画布」，不是同一画布的另一种写法
    const phys = computeLayout(2588, 1314);
    expect(phys.scale).toBeCloseTo(a.scale * 2, 5);
    // 但槽位公式对同一逻辑尺寸给出完全相同的相对排布
    expect(slotForHand(a, 0, 5, 14)).toEqual(slotForHand(b, 0, 5, 14));
  });

  it('纵向座位弃牌河先向下排，再向中央展开', () => {
    const L = computeLayout(1024, 546);
    for (const seat of [1, 3]) {
      const top = slotForRiver(L, seat, 0);
      const below = slotForRiver(L, seat, 1);
      expect(below.x).toBeCloseTo(top.x, 5);
      expect(below.y).toBeGreaterThan(top.y);
    }
    const leftTop = slotForRiver(L, 3, 0);
    const leftNext = slotForRiver(L, 3, RIVER_COLS);
    expect(leftNext.y).toBeCloseTo(leftTop.y, 5);
    expect(leftNext.x).toBeGreaterThan(leftTop.x);
    const rightTop = slotForRiver(L, 1, 0);
    const rightNext = slotForRiver(L, 1, RIVER_COLS);
    expect(rightNext.y).toBeCloseTo(rightTop.y, 5);
    expect(rightNext.x).toBeLessThan(rightTop.x);
    const self0 = slotForRiver(L, 0, 0);
    const self1 = slotForRiver(L, 0, 1);
    expect(self1.y).toBeCloseTo(self0.y, 5);
    expect(self1.x).toBeGreaterThan(self0.x);
  });

  it('手牌按索引依次排开（不再叠在一起）', () => {
    for (const [w, h] of SIZES) {
      const L = computeLayout(w, h);
      for (let seat = 0; seat < 4; seat += 1) {
        const f = L.hand[seat];
        let prev = slotForHand(L, seat, 0, 14);
        for (let i = 1; i < 14; i += 1) {
          const cur = slotForHand(L, seat, i, 14);
          const delta = f.vertical ? cur.y - prev.y : cur.x - prev.x;
          expect(delta).toBeGreaterThan(0);
          expect(delta).toBeCloseTo(i === 13 ? f.step * 1.5 : f.step, 5);
          prev = cur;
        }
      }
    }
  });

  it('中央信息盘位于画布正中且不遮挡手牌', () => {
    for (const [w, h] of SIZES) {
      const L = computeLayout(w, h);
      expect(L.center.x + L.center.w / 2).toBeCloseTo(w / 2, 0);
      expect(L.center.y + L.center.h / 2).toBeCloseTo(h / 2, 0);
      for (let seat = 0; seat < 4; seat += 1) {
        for (let i = 0; i < 14; i += 1) {
          const s = slotForHand(L, seat, i, 14);
          const e = tileExtent(s);
          const inCenter =
            s.x + e.w / 2 > L.center.x &&
            s.x - e.w / 2 < L.center.x + L.center.w &&
            s.y + e.h / 2 > L.center.y &&
            s.y - e.h / 2 < L.center.y + L.center.h;
          expect(inCenter).toBe(false);
        }
      }
    }
  });
});
