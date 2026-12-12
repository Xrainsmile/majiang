import { RANK_LABEL, type SuitName } from '../engine/tiles';

/** 牌面绘制尺寸（逻辑像素），纹理按 resolution 倍数放大以适配 Retina */
export const TILE_W = 56;
export const TILE_H = 78;
/** 2.5D 底座外露厚度（象牙中层 + 翡翠背层） */
export const TILE_THICKNESS = 10;
/** 落地阴影占用的画布外扩（逻辑像素） */
export const TILE_SHADOW_PAD = 8;

const FACE_BG = '#f7f2e6';
const FACE_EDGE = '#cfc6b0';
const WAN_COLOR = '#c0392b';
const TIAO_COLOR = '#1f7a3d';
const TONG_COLOR = '#1d4f9c';
const BACK_COLOR = '#1c6b4f';
const IVORY = '#efe7d3';
const IVORY_DARK = '#d2c7ab';
const BACK_DARK = '#0f4a35';

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** 牌面底：象牙白圆角 + 渐变 + 顶部高光 + 内细边（纯 ctx 绘制，可在 Node/浏览器复用） */
export function drawFaceBase(ctx: CanvasRenderingContext2D): void {
  const g = ctx.createLinearGradient(0, 0, 0, TILE_H);
  g.addColorStop(0, '#fffdf6');
  g.addColorStop(0.55, FACE_BG);
  g.addColorStop(1, '#ebe3cf');
  ctx.fillStyle = g;
  roundRect(ctx, 0, 0, TILE_W, TILE_H, 7);
  ctx.fill();
  ctx.strokeStyle = FACE_EDGE;
  ctx.lineWidth = 1.2;
  roundRect(ctx, 0.6, 0.6, TILE_W - 1.2, TILE_H - 1.2, 6.5);
  ctx.stroke();
  // 顶部微高光
  const hl = ctx.createLinearGradient(0, 0, 0, TILE_H * 0.5);
  hl.addColorStop(0, 'rgba(255,255,255,0.6)');
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = hl;
  roundRect(ctx, 2, 2, TILE_W - 4, TILE_H * 0.46, 5);
  ctx.fill();
  // 内边框
  ctx.strokeStyle = 'rgba(160,140,100,0.28)';
  ctx.lineWidth = 0.8;
  roundRect(ctx, 3.4, 3.4, TILE_W - 6.8, TILE_H - 6.8, 4.5);
  ctx.stroke();
}

/** 万字牌：上方汉字数字，下方红色「萬」，带微细装饰线 */
export function drawWan(ctx: CanvasRenderingContext2D, rank: number): void {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#1b1b1b';
  ctx.font = '700 29px "Songti SC", "STSong", "Noto Serif CJK SC", serif';
  ctx.fillText(RANK_LABEL[rank], TILE_W / 2, TILE_H * 0.3);
  ctx.fillStyle = WAN_COLOR;
  ctx.font = '700 28px "Songti SC", "STSong", "Noto Serif CJK SC", serif';
  ctx.fillText('萬', TILE_W / 2, TILE_H * 0.68);
  // 装饰细线
  ctx.strokeStyle = 'rgba(192,57,43,0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(TILE_W * 0.24, TILE_H * 0.485);
  ctx.lineTo(TILE_W * 0.76, TILE_H * 0.485);
  ctx.stroke();
}

/** 竹节条：圆头 + 中间竹节 + 高光 */
function drawStick(ctx: CanvasRenderingContext2D, x: number, y: number, h: number, w: number, color: string): void {
  ctx.fillStyle = color;
  roundRect(ctx, x - w / 2, y, w, h, w / 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.78)';
  ctx.fillRect(x - w / 2 + 0.8, y + h * 0.46, w - 1.6, 1.6);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(x - w / 2 + 1, y + h * 0.16, w - 2, 1);
  ctx.fillRect(x - w / 2 + 1, y + h * 0.78, w - 2, 1);
}

/** 八条用的竖竹：两端圆、中缝留白、两道竹节 */
function drawBaVert(ctx: CanvasRenderingContext2D, x: number, y: number, h: number, w: number): void {
  ctx.fillStyle = '#0f4a30';
  roundRect(ctx, x - w / 2 - 0.6, y - 0.4, w + 1.2, h + 0.8, w / 2);
  ctx.fill();
  ctx.fillStyle = TIAO_COLOR;
  roundRect(ctx, x - w / 2, y, w, h, w / 2);
  ctx.fill();
  const sw = Math.max(1.6, w * 0.28);
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  roundRect(ctx, x - sw / 2, y + 2.2, sw, h - 4.4, sw / 2);
  ctx.fill();
  ctx.fillStyle = TIAO_COLOR;
  for (const t of [0.34, 0.66]) {
    const jy = y + h * t;
    roundRect(ctx, x - w / 2 - 0.7, jy - 1.5, w + 1.4, 3, 1.4);
    ctx.fill();
  }
}

/** 斜竹：绿边、白心，两端和折点再点竹节 */
function drawBaDiag(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void {
  const stroke = (color: string, width: number): void => {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.stroke();
  };
  stroke('#0f4a30', 6.4);
  stroke(TIAO_COLOR, 4.8);
  stroke('rgba(255,255,255,0.92)', 1.5);
}

function drawBaKnot(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.fillStyle = '#0f4a30';
  ctx.beginPath();
  ctx.arc(x, y, 2.5, 0, Math.PI * 2);
  ctx.arc(x - 2.3, y, 1.7, 0, Math.PI * 2);
  ctx.arc(x + 2.3, y, 1.7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = TIAO_COLOR;
  ctx.beginPath();
  ctx.arc(x, y, 1.7, 0, Math.PI * 2);
  ctx.arc(x - 2.1, y, 1.15, 0, Math.PI * 2);
  ctx.arc(x + 2.1, y, 1.15, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * 八条：上下各两根平行竖竹，中间分别用人字、倒人字斜竹相接。
 */
function drawBaTiao(ctx: CanvasRenderingContext2D): void {
  const vw = 7.4;
  const vh = 29;
  const left = 10;
  const right = TILE_W - 10;
  drawBaVert(ctx, left, 5, vh, vw);
  drawBaVert(ctx, right, 5, vh, vw);
  drawBaVert(ctx, left, TILE_H - 5 - vh, vh, vw);
  drawBaVert(ctx, right, TILE_H - 5 - vh, vh, vw);

  const apexX = TILE_W / 2;
  const topJoinY = 5 + vh * 0.46;
  const botJoinY = TILE_H - 5 - vh + vh * 0.5;
  drawBaDiag(ctx, left + 3.2, topJoinY, apexX, 9);
  drawBaDiag(ctx, apexX, 9, right - 3.2, topJoinY);
  drawBaDiag(ctx, left + 3.2, botJoinY, apexX, TILE_H - 10);
  drawBaDiag(ctx, apexX, TILE_H - 10, right - 3.2, botJoinY);

  drawBaKnot(ctx, left + 2.4, topJoinY);
  drawBaKnot(ctx, right - 2.4, topJoinY);
  drawBaKnot(ctx, apexX, 9);
  drawBaKnot(ctx, left + 2.4, botJoinY);
  drawBaKnot(ctx, right - 2.4, botJoinY);
  drawBaKnot(ctx, apexX, TILE_H - 10);
}

/** 一条：红线曲线鸟，腹下横一根绿竹 */
function drawBird(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.strokeStyle = TIAO_COLOR;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(12, 64);
  ctx.bezierCurveTo(20, 60, 32, 54, 44, 48);
  ctx.stroke();

  ctx.strokeStyle = WAN_COLOR;
  ctx.lineWidth = 1.55;

  // 头：一片叶形闭环
  ctx.beginPath();
  ctx.moveTo(30, 27);
  ctx.bezierCurveTo(22, 20, 23, 10, 32, 11);
  ctx.bezierCurveTo(41, 12, 43, 20, 38, 26);
  ctx.bezierCurveTo(34, 32, 32, 31, 30, 27);
  ctx.stroke();

  // 冠
  ctx.beginPath();
  ctx.moveTo(31, 12);
  ctx.bezierCurveTo(27, 5, 35, 5, 34, 12);
  ctx.stroke();

  // 背，顺到尾尖并越过绿竹
  ctx.beginPath();
  ctx.moveTo(27, 24);
  ctx.bezierCurveTo(14, 26, 11, 40, 16, 50);
  ctx.bezierCurveTo(19, 57, 23, 62, 29, 66);
  ctx.stroke();

  // 胸，收到尾根
  ctx.beginPath();
  ctx.moveTo(36, 26);
  ctx.bezierCurveTo(42, 34, 38, 46, 28, 52);
  ctx.bezierCurveTo(23, 55, 19, 54, 17, 51);
  ctx.stroke();

  // 翅
  ctx.beginPath();
  ctx.moveTo(23, 33);
  ctx.bezierCurveTo(32, 30, 36, 40, 30, 48);
  ctx.stroke();

  // 喙：短曲线，不画直线
  ctx.beginPath();
  ctx.moveTo(37, 17);
  ctx.bezierCurveTo(40, 15, 43, 14.5, 45, 16);
  ctx.moveTo(37, 20);
  ctx.bezierCurveTo(40, 19.2, 42, 19.6, 44, 21);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(33.5, 18.2, 1.05, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
}

/**
 * 条子牌：一 ~ 九条。
 * 每张牌按行数均分纵向空间，竹节高度 = 行高 - 行距，保证 7/8/9 条零重叠。
 */
export function drawTiao(ctx: CanvasRenderingContext2D, rank: number): void {
  const n = rank + 1;
  if (n === 1) {
    drawBird(ctx);
    return;
  }
  if (n === 8) {
    drawBaTiao(ctx);
    return;
  }
  const cx = TILE_W / 2;
  const top = TILE_H * 0.1;
  const bottom = TILE_H * 0.9;
  const colGap = 13.5;
  const rowGap = 4;

  /** [列(-1/0/1), 行(0 起), 颜色] */
  const rowsOf = (): number[][] => {
    switch (n) {
      case 2:
        return [
          [0, 0],
          [0, 1],
        ];
      case 3:
        return [
          [-1, 0],
          [0, 1],
          [1, 0],
        ];
      case 4:
        return [
          [-1, 0],
          [1, 0],
          [-1, 1],
          [1, 1],
        ];
      case 5:
        return [
          [-1, 0],
          [1, 0],
          [0, 0.5],
          [-1, 1],
          [1, 1],
        ];
      case 6:
        return [
          [-1, 0],
          [0, 0],
          [1, 0],
          [-1, 1],
          [0, 1],
          [1, 1],
        ];
      case 7:
        return [
          [0, 0],
          [-1, 1],
          [0, 1],
          [1, 1],
          [-1, 2],
          [0, 2],
          [1, 2],
        ];
      case 8:
        return [
          [-1, 0],
          [1, 0],
          [0, 0.5],
          [-1, 1],
          [1, 1],
          [0, 1.5],
          [-1, 2],
          [1, 2],
        ];
      default:
        return [
          [-1, 0],
          [0, 0],
          [1, 0],
          [-1, 1],
          [0, 1],
          [1, 1],
          [-1, 2],
          [0, 2],
          [1, 2],
        ];
    }
  };

  const pts = rowsOf();
  const rows = n >= 7 ? 3 : n === 5 ? 2 : n === 2 || n === 3 || n === 4 ? 2 : 2;
  const rowH = (bottom - top - (rows - 1) * rowGap) / rows;
  const stickH = n === 5 ? rowH : rowH;
  const stickW = n >= 9 ? 7.4 : n >= 7 ? 7.8 : 8.4;

  for (const [col, row] of pts) {
    const x = cx + col * colGap;
    const y = top + row * (rowH + rowGap);
    // 5 条正中竖竹为红；7 条最上 1 根为红；9 条中间一列为红
    const color =
      (n === 5 && col === 0) || (n === 7 && row === 0) || (n === 9 && col === 0) ? WAN_COLOR : TIAO_COLOR;
    drawStick(ctx, x, y, stickH, stickW, color);
  }
}

/** 筒子牌：一 ~ 九筒用同心圆饼表示 */
export function drawTong(ctx: CanvasRenderingContext2D, rank: number): void {
  const n = rank + 1;
  const cx = TILE_W / 2;
  const cy = TILE_H / 2;

  const drawCircle = (x: number, y: number, color: string, r: number): void => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.88)';
    ctx.lineWidth = Math.max(1.1, r * 0.2);
    ctx.beginPath();
    ctx.arc(x, y, r * 0.56, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.beginPath();
    ctx.arc(x, y, r * 0.18, 0, Math.PI * 2);
    ctx.fill();
  };

  if (n === 1) {
    // 一筒：大饼
    ctx.fillStyle = TONG_COLOR;
    ctx.beginPath();
    ctx.arc(cx, cy, 19, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = WAN_COLOR;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, 6.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#f7f2e6';
    ctx.beginPath();
    ctx.arc(cx, cy, 2.6, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  /** [列(-1/0/1), 行(0 起), 颜色, 额外纵向偏移(像素)] */
  type P = [number, number, string, number?];
  const B = TONG_COLOR;
  const R = WAN_COLOR;
  const G = TIAO_COLOR;
  let pts: P[];
  let rows: number;
  switch (n) {
    case 2:
      rows = 2;
      pts = [
        [0, 0, B],
        [0, 1, B],
      ];
      break;
    case 3:
      rows = 3;
      pts = [
        [-1, 0, B],
        [0, 1, R],
        [1, 2, B],
      ];
      break;
    case 4:
      rows = 2;
      pts = [
        [-1, 0, B],
        [1, 0, G],
        [-1, 1, G],
        [1, 1, B],
      ];
      break;
    case 5:
      rows = 3;
      pts = [
        [-1, 0, B],
        [1, 0, G],
        [0, 1, R],
        [-1, 2, G],
        [1, 2, B],
      ];
      break;
    case 6:
      // 六筒：上 2 绿 + 下 4 红
      rows = 3;
      pts = [
        [-1, 0, G],
        [1, 0, G],
        [-1, 1, R],
        [1, 1, R],
        [-1, 2, R],
        [1, 2, R],
      ];
      break;
    case 7:
      // 七筒：上 3 斜排绿 + 下 4 饼（蓝/红）
      rows = 3;
      pts = [
        [-1, 0, G, 5],
        [0, 0, G, 0],
        [1, 0, G, -5],
        [-1, 1, B],
        [1, 1, R],
        [-1, 2, B],
        [1, 2, R],
      ];
      break;
    case 8:
      // 八筒：2 列 × 4 行，恰好 8 个
      rows = 4;
      pts = [
        [-1, 0, B],
        [1, 0, B],
        [-1, 1, B],
        [1, 1, B],
        [-1, 2, B],
        [1, 2, B],
        [-1, 3, B],
        [1, 3, B],
      ];
      break;
    default:
      // 九筒：3 列 × 3 行
      rows = 3;
      pts = [
        [-1, 0, B],
        [0, 0, B],
        [1, 0, B],
        [-1, 1, R],
        [0, 1, R],
        [1, 1, R],
        [-1, 2, G],
        [0, 2, G],
        [1, 2, G],
      ];
      break;
  }

  const top = TILE_H * 0.12;
  const bottom = TILE_H * 0.88;
  const rowGap = n === 8 ? 1.5 : 3;
  const rowH = (bottom - top - (rows - 1) * rowGap) / rows;
  const r = Math.min(rowH / 2 - 0.4, n === 8 ? 7.6 : n >= 9 ? 7.8 : 8.6);
  const colGap = n === 8 ? 13.5 : n >= 9 ? 14.5 : 15.5;
  for (const [c, row, color, dy = 0] of pts) {
    drawCircle(cx + c * colGap, top + row * (rowH + rowGap) + rowH / 2 + dy, color, r);
  }
}

/** 牌背（翡翠绿 + 双层描边） */
export function drawBack(ctx: CanvasRenderingContext2D): void {
  const g = ctx.createLinearGradient(0, 0, 0, TILE_H);
  g.addColorStop(0, '#2a8a66');
  g.addColorStop(1, BACK_COLOR);
  ctx.fillStyle = g;
  roundRect(ctx, 0, 0, TILE_W, TILE_H, 7);
  ctx.fill();
  ctx.strokeStyle = BACK_DARK;
  ctx.lineWidth = 2;
  roundRect(ctx, 4, 4, TILE_W - 8, TILE_H - 8, 5);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.2)';
  ctx.lineWidth = 1;
  roundRect(ctx, 8, 8, TILE_W - 16, TILE_H - 16, 3);
  ctx.stroke();
  // 顶部牌肩高光（立牌上缘）
  const hl = ctx.createLinearGradient(0, 0, 0, 10);
  hl.addColorStop(0, 'rgba(255,255,255,0.45)');
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = hl;
  roundRect(ctx, 1, 1, TILE_W - 2, 9, 5);
  ctx.fill();
}

/**
 * 2.5D 底座：位于牌面下方外露的双层立体厚度（上象牙白 + 下翡翠绿背层）。
 * 画布尺寸 TILE_W × TILE_THICKNESS。
 */
export function drawSide(ctx: CanvasRenderingContext2D): void {
  const half = TILE_THICKNESS / 2;
  // 象牙中层
  const g = ctx.createLinearGradient(0, 0, 0, half);
  g.addColorStop(0, IVORY);
  g.addColorStop(1, IVORY_DARK);
  ctx.fillStyle = g;
  roundRect(ctx, 0, 0, TILE_W, half + 3, 5);
  ctx.fill();
  // 翡翠绿背层
  const b = ctx.createLinearGradient(0, half, 0, TILE_THICKNESS);
  b.addColorStop(0, '#237a5a');
  b.addColorStop(1, BACK_DARK);
  ctx.fillStyle = b;
  roundRect(ctx, 0, half - 1, TILE_W, half, 5);
  ctx.fill();
  // 分层线
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(1, half - 1, TILE_W - 2, 1);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(0, TILE_THICKNESS - 1.6, TILE_W, 1.6);
}

/** 落地阴影：画布尺寸 (TILE_W + 2×pad) × (TILE_H + 2×pad) */
export function drawShadow(ctx: CanvasRenderingContext2D): void {
  const pad = TILE_SHADOW_PAD;
  ctx.save();
  ctx.filter = 'blur(4px)';
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  roundRect(ctx, pad + 2, pad + 5, TILE_W - 4, TILE_H - 4, 9);
  ctx.fill();
  ctx.restore();
}

/** 选中/换三张高亮：亮金色发光边框，画布尺寸 (TILE_W + 2×pad) × (TILE_H + 2×pad) */
export function drawGlow(ctx: CanvasRenderingContext2D): void {
  const pad = TILE_SHADOW_PAD;
  ctx.save();
  ctx.shadowColor = 'rgba(255,214,102,0.95)';
  ctx.shadowBlur = 8;
  ctx.strokeStyle = '#ffd45c';
  ctx.lineWidth = 3;
  roundRect(ctx, pad - 1, pad - 1, TILE_W + 2, TILE_H + 2, 8);
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = '#fff3bf';
  ctx.lineWidth = 1;
  roundRect(ctx, pad - 0.5, pad - 0.5, TILE_W + 1, TILE_H + 1, 7.5);
  ctx.stroke();
}

/** 缺门置灰遮罩 */
export function drawDim(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = 'rgba(20,24,22,0.55)';
  roundRect(ctx, 0, 0, TILE_W, TILE_H, 7);
  ctx.fill();
}

/** 按花色与点数把牌面画到给定上下文（原点为牌面左上角） */
export function drawFace(ctx: CanvasRenderingContext2D, suit: SuitName, rank: number): void {
  drawFaceBase(ctx);
  if (suit === 'wan') drawWan(ctx, rank);
  else if (suit === 'tiao') drawTiao(ctx, rank);
  else drawTong(ctx, rank);
}
