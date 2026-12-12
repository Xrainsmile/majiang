/**
 * 生成 PWA 主屏幕图标（192/512）。
 * 用法：npx vite-node scripts/make_icons.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { TILE_H, TILE_W, drawFace } from '../src/render/tileArt';

const outDir = 'public/icons';
mkdirSync(outDir, { recursive: true });

for (const size of [192, 512]) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
  ctx.fillStyle = '#0f3d2e';
  ctx.fillRect(0, 0, size, size);

  // 居中放一张五筒牌，带轻微倾角
  const scale = (size * 0.62) / TILE_H;
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.rotate(-0.12);
  ctx.scale(scale, scale);
  ctx.translate(-TILE_W / 2, -TILE_H / 2);
  drawFace(ctx, 'tong', 4);
  ctx.restore();

  writeFileSync(`${outDir}/icon-${size}.png`, canvas.toBuffer('image/png'));
  console.log(`已生成 ${outDir}/icon-${size}.png`);
}
