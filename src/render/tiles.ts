import { CanvasSource, Texture } from 'pixi.js';
import { RANKS, type SuitName } from '../engine/tiles';
import {
  TILE_H,
  TILE_SHADOW_PAD,
  TILE_THICKNESS,
  TILE_W,
  drawBack,
  drawDim,
  drawFace,
  drawGlow,
  drawShadow,
  drawSide,
} from './tileArt';

export { TILE_H, TILE_THICKNESS, TILE_W } from './tileArt';

export interface TileAtlas {
  readonly resolution: number;
  /** 牌面纹理：键为 `${suitIndex}_${rankIndex}`，逻辑尺寸严格为 TILE_W × TILE_H */
  readonly faces: Map<string, Texture>;
  /** 牌背纹理 */
  readonly back: Texture;
  /** 2.5D 底座（象牙中层 + 翡翠背层），逻辑尺寸 TILE_W × TILE_THICKNESS */
  readonly side: Texture;
  /** 灰化遮罩（缺门牌置灰用） */
  readonly dim: Texture;
  /** 落地阴影，逻辑尺寸 (TILE_W+2pad) × (TILE_H+2pad) */
  readonly shadow: Texture;
  /** 选中/换三张亮金发光边框，同上尺寸 */
  readonly glow: Texture;
  /** 阴影/发光贴图相对牌面中心的外扩（逻辑像素） */
  readonly pad: number;
  destroy(): void;
}

function makeCanvas(w: number, h: number, resolution: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * resolution);
  canvas.height = Math.round(h * resolution);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建 2D 画布上下文');
  ctx.scale(resolution, resolution);
  return { canvas, ctx };
}

/**
 * 用 PixiJS v8 的 CanvasSource 包装物理画布：
 * 物理像素 = 逻辑尺寸 × resolution（Retina 高清），逻辑尺寸保持 TILE_W × TILE_H。
 */
function textureOf(canvas: HTMLCanvasElement, resolution: number): Texture {
  const source = new CanvasSource({ resource: canvas, resolution });
  return new Texture({ source });
}

/** 生成全部牌面纹理（程序化绘制，零外部素材） */
export function buildTileAtlas(suits: readonly SuitName[], resolution = 2): TileAtlas {
  const faces = new Map<string, Texture>();
  for (let s = 0; s < suits.length; s += 1) {
    for (let r = 0; r < RANKS; r += 1) {
      const { canvas, ctx } = makeCanvas(TILE_W, TILE_H, resolution);
      drawFace(ctx, suits[s], r);
      faces.set(`${s}_${r}`, textureOf(canvas, resolution));
    }
  }
  const backCanvas = makeCanvas(TILE_W, TILE_H, resolution);
  drawBack(backCanvas.ctx);
  const sideCanvas = makeCanvas(TILE_W, TILE_THICKNESS, resolution);
  drawSide(sideCanvas.ctx);
  const dimCanvas = makeCanvas(TILE_W, TILE_H, resolution);
  drawDim(dimCanvas.ctx);
  const padW = TILE_W + TILE_SHADOW_PAD * 2;
  const padH = TILE_H + TILE_SHADOW_PAD * 2;
  const shadowCanvas = makeCanvas(padW, padH, resolution);
  drawShadow(shadowCanvas.ctx);
  const glowCanvas = makeCanvas(padW, padH, resolution);
  drawGlow(glowCanvas.ctx);

  return {
    resolution,
    faces,
    back: textureOf(backCanvas.canvas, resolution),
    side: textureOf(sideCanvas.canvas, resolution),
    dim: textureOf(dimCanvas.canvas, resolution),
    shadow: textureOf(shadowCanvas.canvas, resolution),
    glow: textureOf(glowCanvas.canvas, resolution),
    pad: TILE_SHADOW_PAD,
    destroy(): void {
      for (const t of faces.values()) t.destroy(true);
      this.back.destroy(true);
      this.side.destroy(true);
      this.dim.destroy(true);
      this.shadow.destroy(true);
      this.glow.destroy(true);
    },
  };
}

export function faceKey(suit: number, rank: number): string {
  return `${suit}_${rank}`;
}
