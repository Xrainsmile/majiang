/**
 * 生成整桌布局预览图（Node 端，无需浏览器），用于肉眼核验布局。
 * 用法：npx vite-node scripts/preview_table.ts [宽] [高] [输出文件]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { SICHUAN_108 } from '../src/engine/rules';
import { Game } from '../src/engine/game';
import { kindOfInstance, rankOf, suitOf } from '../src/engine/tiles';
import { drawBack, drawFace, TILE_H, TILE_W } from '../src/render/tileArt';
import {
  RIVER_COLS,
  computeLayout,
  slotForHand,
  slotForMeldActual,
  slotForRiver,
  type Slot,
} from '../src/render/layout';

const W = Number(process.argv[2] ?? 1294);
const H = Number(process.argv[3] ?? 657);
const out = process.argv[4] ?? 'preview/table.png';
const RES = 2;

const L = computeLayout(W, H);
const canvas = createCanvas(Math.round(W * RES), Math.round(H * RES));
const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
ctx.scale(RES, RES);

// 牌桌底：与 TableScene.drawFelt 保持一致
ctx.fillStyle = '#0a2a20';
ctx.fillRect(0, 0, W, H);
const s = L.scale;
ctx.fillStyle = '#5a3a22';
ctx.beginPath();
ctx.roundRect(10 * s, 10 * s, W - 20 * s, H - 20 * s, 22 * s);
ctx.fill();
ctx.fillStyle = '#14573f';
ctx.beginPath();
ctx.roundRect(22 * s, 22 * s, W - 44 * s, H - 44 * s, 16 * s);
ctx.fill();
ctx.fillStyle = 'rgba(10,42,32,0.72)';
ctx.beginPath();
ctx.roundRect(L.center.x, L.center.y, L.center.w, L.center.h, 14 * s);
ctx.fill();
ctx.strokeStyle = 'rgba(232,195,106,0.5)';
ctx.lineWidth = 1.5;
ctx.stroke();
ctx.fillStyle = '#f6f1e4';
ctx.font = `700 ${24 * s}px sans-serif`;
ctx.textAlign = 'center';
ctx.textBaseline = 'middle';
ctx.fillText('余 55', W / 2, H / 2 - 10 * s);

function drawTile(slot: Slot, tile: number | null, dimmed = false): void {
  ctx.save();
  ctx.translate(slot.x, slot.y);
  ctx.rotate(slot.rotation);
  ctx.scale(slot.scale, slot.scale);
  ctx.translate(-TILE_W / 2, -TILE_H / 2);
  if (tile === null) drawBack(ctx);
  else {
    drawFace(ctx, SICHUAN_108.suits[suitOf(kindOfInstance(tile))], rankOf(kindOfInstance(tile)));
    if (dimmed) {
      ctx.fillStyle = 'rgba(20,24,22,0.55)';
      ctx.beginPath();
      ctx.roundRect(0, 0, TILE_W, TILE_H, 7);
      ctx.fill();
    }
  }
  ctx.restore();
}

// 用真实牌局摆一桌：各家手牌、副露、弃牌河都取自引擎
const game = new Game(SICHUAN_108, 20241212, { dealer: 0 });
for (const p of game.players) p.dingque = 0;

for (let seat = 0; seat < 4; seat += 1) {
  const p = game.players[seat];
  // 手牌：玩家明牌，他家牌背
  const count = p.hand.length;
  for (let i = 0; i < count; i += 1) {
    const slot = slotForHand(L, seat, i, count);
    if (seat === 0) drawTile(slot, p.hand[i], suitOf(kindOfInstance(p.hand[i])) === p.dingque);
    else drawTile(slot, null);
  }
  // 弃牌河：取前 8 张示意
  const river = p.hand.slice(0, RIVER_COLS);
  river.forEach((tile, i) => drawTile(slotForRiver(L, seat, i), tile));
  // 副露：摆两组示意（碰 + 杠），按实际张数取槽位
  const meldTiles = p.hand.slice(0, 7);
  const meldGroups = [3, 4];
  for (let g = 0; g < meldGroups.length; g += 1) {
    for (let t = 0; t < meldGroups[g]; t += 1) {
      const tile = meldTiles[g * 3 + t];
      if (tile === undefined) continue;
      drawTile(slotForMeldActual(L, seat, g, t, meldGroups), tile);
    }
  }
}

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, canvas.toBuffer('image/png'));
console.log(`已生成 ${out}（${canvas.width}x${canvas.height}，逻辑 ${W}x${H}）`);
