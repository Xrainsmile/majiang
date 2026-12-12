/**
 * 在 Node 中生成牌面预览图（供人工检查绘制效果，无需浏览器）。
 * 用法：npx vite-node scripts/render_tiles.ts [输出目录]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { SICHUAN_108 } from '../src/engine/rules';
import {
  drawFace,
  drawBack,
  drawSide,
  drawShadow,
  drawGlow,
  TILE_H,
  TILE_SHADOW_PAD,
  TILE_THICKNESS,
  TILE_W,
} from '../src/render/tileArt';

const outDir = process.argv[2] ?? 'preview';
const RES = 3;
const GAP = 6;
const PAD = TILE_SHADOW_PAD;

mkdirSync(outDir, { recursive: true });

function sheet(): void {
  const suits = SICHUAN_108.suits;
  const cols = 9;
  // 末行画牌背、侧面、阴影与发光边框
  const rows = suits.length + 1;
  const w = cols * (TILE_W + GAP) + GAP;
  const h = rows * (TILE_H + GAP) + GAP + PAD * 2;
  const canvas = createCanvas(Math.round(w * RES), Math.round(h * RES));
  const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
  ctx.scale(RES, RES);
  ctx.fillStyle = '#14573f';
  ctx.fillRect(0, 0, w, h);

  suits.forEach((suit, r) => {
    for (let rank = 0; rank < 9; rank += 1) {
      ctx.save();
      ctx.translate(GAP + rank * (TILE_W + GAP), GAP + r * (TILE_H + GAP));
      drawFace(ctx, suit, rank);
      ctx.restore();
    }
  });

  const y = GAP + suits.length * (TILE_H + GAP) + PAD;

  // 2.5D 组合：阴影 + 底座 + 牌背（立牌）
  ctx.save();
  ctx.translate(GAP - PAD, y - PAD);
  drawShadow(ctx);
  ctx.restore();
  ctx.save();
  ctx.translate(GAP, y + TILE_H / 2 - TILE_THICKNESS / 2 + TILE_THICKNESS);
  drawSide(ctx);
  ctx.restore();
  ctx.save();
  ctx.translate(GAP, y);
  drawBack(ctx);
  ctx.restore();

  // 2.5D 组合：阴影 + 底座 + 牌面 + 发光边框（选中抬起）
  const x2 = GAP + (TILE_W + GAP);
  ctx.save();
  ctx.translate(x2 - PAD, y - PAD);
  drawShadow(ctx);
  ctx.restore();
  ctx.save();
  ctx.translate(x2, y + TILE_H / 2 - TILE_THICKNESS / 2 + TILE_THICKNESS);
  drawSide(ctx);
  ctx.restore();
  ctx.save();
  ctx.translate(x2, y);
  drawFace(ctx, suits[0], 0);
  ctx.restore();
  ctx.save();
  ctx.translate(x2 - PAD, y - PAD);
  drawGlow(ctx);
  ctx.restore();

  // 单独的底座厚度条
  ctx.save();
  ctx.translate(GAP + (TILE_W + GAP) * 2, y + TILE_H / 2);
  drawSide(ctx);
  ctx.restore();

  writeFileSync(join(outDir, 'tiles.png'), canvas.toBuffer('image/png'));
  console.log(`已生成 ${join(outDir, 'tiles.png')}（${canvas.width}x${canvas.height}）`);
}

sheet();
