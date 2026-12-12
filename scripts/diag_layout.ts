/** 布局诊断：打印各分辨率下的越界与重叠明细。用法：npx vite-node scripts/diag_layout.ts */
import {
  RIVER_COLS,
  computeLayout,
  slotForHand,
  slotForMeld,
  slotForRiver,
  tileExtent,
  type Slot,
} from '../src/render/layout';

const SIZES: [number, number][] = [
  [1024, 768],
  [1180, 820],
  [1294, 657],
  [1366, 1024],
];

function box(s: Slot): [number, number, number, number] {
  const e = tileExtent(s);
  return [s.x - e.w / 2, s.y - e.h / 2, s.x + e.w / 2, s.y + e.h / 2];
}

function overlap(a: Slot, b: Slot): boolean {
  const [ax0, ay0, ax1, ay1] = box(a);
  const [bx0, by0, bx1, by1] = box(b);
  return ax0 < bx1 && bx0 < ax1 && ay0 < by1 && by0 < ay1;
}

for (const [w, h] of SIZES) {
  const L = computeLayout(w, h);
  console.log(`\n=== ${w}x${h} scale=${L.scale.toFixed(3)} ===`);
  for (let seat = 0; seat < 4; seat += 1) {
    const out: string[] = [];
    for (let i = 0; i < 14; i += 1) {
      const [x0, y0, x1, y1] = box(slotForHand(L, seat, i, 14));
      if (x0 < 0 || y0 < 0 || x1 > w || y1 > h) out.push(`手牌${i}[${x0.toFixed(0)},${y0.toFixed(0)},${x1.toFixed(0)},${y1.toFixed(0)}]`);
    }
    for (let g = 0; g < 4; g += 1) {
      for (let t = 0; t < 4; t += 1) {
        const [x0, y0, x1, y1] = box(slotForMeld(L, seat, g, t));
        if (x0 < 0 || y0 < 0 || x1 > w || y1 > h) out.push(`副露${g}-${t}[${x0.toFixed(0)},${y0.toFixed(0)},${x1.toFixed(0)},${y1.toFixed(0)}]`);
      }
    }
    for (let i = 0; i < RIVER_COLS * 3; i += 1) {
      const [x0, y0, x1, y1] = box(slotForRiver(L, seat, i));
      if (x0 < 0 || y0 < 0 || x1 > w || y1 > h) out.push(`弃牌${i}[${x0.toFixed(0)},${y0.toFixed(0)},${x1.toFixed(0)},${y1.toFixed(0)}]`);
    }
    const hand = Array.from({ length: 14 }, (_, i) => slotForHand(L, seat, i, 14));
    const river = Array.from({ length: RIVER_COLS * 3 }, (_, i) => slotForRiver(L, seat, i));
    const pairs: string[] = [];
    for (let i = 1; i < hand.length; i += 1) if (overlap(hand[i - 1], hand[i])) pairs.push(`手${i - 1}×手${i}`);
    for (let i = 0; i < river.length; i += 1) {
      for (let j = 0; j < hand.length; j += 1) if (overlap(river[i], hand[j])) pairs.push(`弃${i}×手${j}`);
    }
    console.log(`  座位${seat}: 越界 ${out.length} 项 ${out.slice(0, 4).join(' ')} | 重叠 ${pairs.length} 项 ${pairs.slice(0, 4).join(' ')}`);
  }
}
