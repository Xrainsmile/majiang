/** 茶馆四套桌布。菜单 SVG 与牌桌 Canvas 共用同一套路径：罩染色、细线、虚线。 */

import { TABLE_THEMES } from './cosmetics';

export type ThemeArtId = 'classic' | 'celadon' | 'rosewood' | 'festival';
export type ThemeInk = 'gold' | 'jade' | 'vermilion' | 'paper' | 'festive';

export interface DrawCmd {
  readonly op: 'M' | 'L' | 'C' | 'Q' | 'Z';
  readonly n: readonly number[];
}

export interface ArtStroke {
  readonly d: string;
  readonly ink: ThemeInk;
  readonly width: number;
  readonly opacity?: number;
  readonly fill?: ThemeInk;
  readonly fillOpacity?: number;
  /** 缺省沿用 ink。'none' 只留罩染。 */
  readonly stroke?: ThemeInk | 'none';
  readonly dash?: readonly number[];
  readonly closed?: boolean;
}

export interface ArtMotif {
  readonly id: string;
  readonly w: number;
  readonly h: number;
  readonly strokes: readonly ArtStroke[];
}

export interface ArtPlacement {
  readonly motif: string;
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly flipX?: boolean;
  readonly flipY?: boolean;
  readonly opacity?: number;
}

export interface ArtScene {
  readonly id: ThemeArtId;
  readonly w: number;
  readonly h: number;
  readonly gradient: readonly [string, string, string];
  readonly placements: readonly ArtPlacement[];
}

export interface ThemeArtCanvas {
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  scale(x: number, y: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  bezierCurveTo(cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number): void;
  closePath(): void;
  stroke(): void;
  fill(): void;
  setLineDash(segments: number[]): void;
  globalAlpha: number;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  fillStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  lineJoin: CanvasLineJoin;
  lineCap: CanvasLineCap;
}

interface FeltPlacement {
  readonly motif: string;
  readonly anchor: 'nw' | 'ne' | 'sw' | 'se';
  /** 以短边的这个比例作为线稿长边 */
  readonly frac: number;
  readonly flipX?: boolean;
  readonly flipY?: boolean;
  readonly opacity?: number;
  readonly dx?: number;
  readonly dy?: number;
}

interface Mark {
  readonly opacity?: number;
  readonly fill?: ThemeInk;
  readonly fillOpacity?: number;
  readonly stroke?: ThemeInk | 'none';
  readonly dash?: readonly number[];
  readonly closed?: boolean;
  readonly width?: number;
}

const CARD_W = 360;
const CARD_H = 128;
const BACK_W = 1440;
const BACK_H = 900;
const KAPPA = 0.5523;

const HIGHLIGHT: Record<ThemeArtId, string> = {
  classic: '#1b6b4e',
  celadon: '#2a7580',
  rosewood: '#6e3425',
  festival: '#94252f',
};

const INK: Record<ThemeArtId, Record<ThemeInk, string>> = {
  classic: {
    gold: '#f0d48a',
    jade: '#d7efe4',
    vermilion: '#e07a68',
    paper: '#f6f1e4',
    festive: '#ffb0a4',
  },
  celadon: {
    gold: '#e8c36a',
    jade: '#d7f3ea',
    vermilion: '#e07a68',
    paper: '#f4fffb',
    festive: '#ffb0a4',
  },
  rosewood: {
    gold: '#e8c068',
    jade: '#f0d8c4',
    vermilion: '#e05a47',
    paper: '#f6e6d4',
    festive: '#d9483b',
  },
  festival: {
    gold: '#ffd56a',
    jade: '#ffe1c4',
    vermilion: '#ff6b5a',
    paper: '#fff4e8',
    festive: '#ff4d4d',
  },
};

const FELT_ALPHA: Record<ThemeArtId, number> = {
  classic: 0.18,
  celadon: 0.22,
  rosewood: 0.22,
  festival: 0.24,
};

export function themeIdFromTableBg(tableBg: string): ThemeArtId {
  const bg = tableBg.trim().toLowerCase();
  const found = TABLE_THEMES.find((item) => item.tableBg.toLowerCase() === bg);
  if (found?.id === 'celadon' || found?.id === 'rosewood' || found?.id === 'festival') return found.id;
  return 'classic';
}

export function canonicalThemeId(id: string | undefined, tableBg = ''): ThemeArtId {
  if (id === 'classic' || id === 'celadon' || id === 'rosewood' || id === 'festival') return id;
  return themeIdFromTableBg(tableBg);
}

export function inkColor(themeId: string, ink: ThemeInk): string {
  return INK[canonicalThemeId(themeId)][ink];
}

export function themeWoodFrame(themeId: string): {
  readonly outerTop: string;
  readonly outerBottom: string;
  readonly innerTop: string;
  readonly innerBottom: string;
} {
  const id = canonicalThemeId(themeId);
  if (id === 'celadon') {
    return { outerTop: '#4a4632', outerBottom: '#2c2a1c', innerTop: '#7c7652', innerBottom: '#4c4830' };
  }
  if (id === 'rosewood') {
    return { outerTop: '#6a3020', outerBottom: '#2e120c', innerTop: '#9a5840', innerBottom: '#5c3020' };
  }
  if (id === 'festival') {
    return { outerTop: '#7a3828', outerBottom: '#3a1610', innerTop: '#b06840', innerBottom: '#6a3424' };
  }
  return { outerTop: '#4a2f1c', outerBottom: '#2c1a0e', innerTop: '#7a5030', innerBottom: '#4f321d' };
}

export function parseSvgPath(d: string): DrawCmd[] {
  const re = /([MLHVQCZmlhvqcz])|([-+]?(?:\d+\.\d+|\d+\.|\.\d+|\d+)(?:[eE][-+]?\d+)?)/g;
  type Tok = { readonly k: 'c'; readonly v: string } | { readonly k: 'n'; readonly v: number };
  const tokens: Tok[] = [];
  for (const match of d.matchAll(re)) {
    if (match[1]) tokens.push({ k: 'c', v: match[1] });
    else tokens.push({ k: 'n', v: Number(match[2]) });
  }
  const cmds: DrawCmd[] = [];
  let i = 0;
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let op = 'M';
  let rel = false;
  const hasNum = (): boolean => i < tokens.length && tokens[i].k === 'n';
  const num = (): number => {
    const tok = tokens[i];
    i += 1;
    if (!tok || tok.k !== 'n') throw new Error('主题线稿路径数字缺失');
    return tok.v;
  };
  while (i < tokens.length) {
    const tok = tokens[i];
    if (tok.k === 'c') {
      op = tok.v.toUpperCase();
      rel = tok.v !== op;
      i += 1;
    }
    if (op === 'Z') {
      cmds.push({ op: 'Z', n: [] });
      cx = sx;
      cy = sy;
      continue;
    }
    if (!hasNum()) break;
    if (op === 'H') {
      const x = rel ? cx + num() : num();
      cmds.push({ op: 'L', n: [x, cy] });
      cx = x;
      continue;
    }
    if (op === 'V') {
      const y = rel ? cy + num() : num();
      cmds.push({ op: 'L', n: [cx, y] });
      cy = y;
      continue;
    }
    const arity = op === 'M' || op === 'L' ? 2 : op === 'Q' ? 4 : op === 'C' ? 6 : -1;
    if (arity < 0) throw new Error(`主题线稿不支持路径命令 ${op}`);
    const raw: number[] = [];
    for (let k = 0; k < arity; k += 1) raw.push(num());
    const abs = rel ? raw.map((value, index) => value + (index % 2 === 0 ? cx : cy)) : raw;
    const drawOp = op === 'Q' ? 'Q' : op === 'C' ? 'C' : op === 'M' ? 'M' : 'L';
    cmds.push({ op: drawOp, n: abs });
    if (op === 'M') {
      sx = abs[0];
      sy = abs[1];
      op = 'L';
    }
    cx = abs[abs.length - 2];
    cy = abs[abs.length - 1];
  }
  return cmds;
}

export function traceSvgPath(ctx: ThemeArtCanvas, d: string): void {
  ctx.beginPath();
  for (const cmd of parseSvgPath(d)) {
    if (cmd.op === 'M') ctx.moveTo(cmd.n[0], cmd.n[1]);
    else if (cmd.op === 'L') ctx.lineTo(cmd.n[0], cmd.n[1]);
    else if (cmd.op === 'Q') ctx.quadraticCurveTo(cmd.n[0], cmd.n[1], cmd.n[2], cmd.n[3]);
    else if (cmd.op === 'C') ctx.bezierCurveTo(cmd.n[0], cmd.n[1], cmd.n[2], cmd.n[3], cmd.n[4], cmd.n[5]);
    else ctx.closePath();
  }
}

function f(v: number): string {
  const r = Math.round(v * 10) / 10;
  if (r === 0) return '0';
  return String(r);
}

function pair(x: number, y: number): string {
  return `${f(x)} ${f(y)}`;
}

function ink(d: string, color: ThemeInk, opts: Mark = {}): ArtStroke {
  const filled = opts.fill !== undefined;
  return {
    d,
    ink: color,
    width: opts.width ?? (filled && opts.stroke === 'none' ? 0 : 1.05),
    ...(opts.opacity !== undefined ? { opacity: opts.opacity } : {}),
    ...(filled ? { fill: opts.fill, fillOpacity: opts.fillOpacity ?? 0.2, closed: opts.closed ?? true } : {}),
    ...(opts.stroke ? { stroke: opts.stroke } : {}),
    ...(opts.dash ? { dash: opts.dash } : {}),
    ...(opts.closed && !filled ? { closed: true } : {}),
  };
}

function wash(d: string, color: ThemeInk, fillOpacity: number, opacity?: number): ArtStroke {
  return ink(d, color, { fill: color, fillOpacity, stroke: 'none', width: 0, opacity, closed: true });
}

function pen(d: string, color: ThemeInk, width: number, opacity?: number, dash?: readonly number[]): ArtStroke {
  return ink(d, color, { width, opacity, dash });
}

function poly(points: Array<[number, number]>, close = false): string {
  const body = points.map((p, index) => `${index === 0 ? 'M' : 'L'} ${pair(p[0], p[1])}`).join(' ');
  return close ? `${body} Z` : body;
}

function ellipse(cx: number, cy: number, rx: number, ry: number): string {
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  return [
    `M ${pair(cx - rx, cy)}`,
    `C ${pair(cx - rx, cy - ky)} ${pair(cx - kx, cy - ry)} ${pair(cx, cy - ry)}`,
    `C ${pair(cx + kx, cy - ry)} ${pair(cx + rx, cy - ky)} ${pair(cx + rx, cy)}`,
    `C ${pair(cx + rx, cy + ky)} ${pair(cx + kx, cy + ry)} ${pair(cx, cy + ry)}`,
    `C ${pair(cx - kx, cy + ry)} ${pair(cx - rx, cy + ky)} ${pair(cx - rx, cy)}`,
    'Z',
  ].join(' ');
}

function lancet(x: number, y: number, ang: number, len: number, wid: number): string {
  const dx = Math.cos(ang) * len;
  const dy = Math.sin(ang) * len;
  const px = -Math.sin(ang) * wid;
  const py = Math.cos(ang) * wid;
  const c = (t: number, b: number): string => pair(x + dx * t + px * b, y + dy * t + py * b);
  return `M ${pair(x, y)} C ${c(0.14, 0.25)} ${c(0.36, 1)} ${pair(x + dx, y + dy)} C ${c(0.36, -1)} ${c(0.14, -0.25)} ${pair(x, y)} Z`;
}

function petal(x: number, y: number, ang: number, len: number, wid: number): string {
  const dx = Math.cos(ang) * len;
  const dy = Math.sin(ang) * len;
  const px = -Math.sin(ang) * wid;
  const py = Math.cos(ang) * wid;
  const c = (t: number, b: number): string => pair(x + dx * t + px * b, y + dy * t + py * b);
  return `M ${pair(x, y)} C ${c(0.2, 0.35)} ${c(0.55, 1.15)} ${pair(x + dx, y + dy)} C ${c(0.55, -1.15)} ${c(0.2, -0.35)} ${pair(x, y)} Z`;
}

function vein(x: number, y: number, ang: number, len: number): string {
  return `M ${pair(x + Math.cos(ang) * len * 0.12, y + Math.sin(ang) * len * 0.12)} L ${pair(x + Math.cos(ang) * len * 0.78, y + Math.sin(ang) * len * 0.78)}`;
}

function rectPath(x: number, y: number, w: number, h: number): string {
  return `M ${pair(x, y)} H ${f(x + w)} V ${f(y + h)} H ${f(x)} Z`;
}

function quad(x0: number, y0: number, cx: number, cy: number, x1: number, y1: number): string {
  return `M ${pair(x0, y0)} Q ${pair(cx, cy)} ${pair(x1, y1)}`;
}

function bez(
  x0: number,
  y0: number,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  x1: number,
  y1: number,
): string {
  return `M ${pair(x0, y0)} C ${pair(c1x, c1y)} ${pair(c2x, c2y)} ${pair(x1, y1)}`;
}

/** 竹叶：沿短茎错开的窄披针，不是放射状团花。 */
function leafSpray(
  x: number,
  y: number,
  aim: number,
  count: number,
  len: number,
  color: ThemeInk,
  fillOpacity: number,
  opacity = 1,
): ArtStroke[] {
  const out: ArtStroke[] = [];
  const stem = len * 0.42;
  out.push(pen(
    `M ${pair(x, y)} L ${pair(x + Math.cos(aim) * stem, y + Math.sin(aim) * stem)}`,
    color,
    0.65,
    opacity,
  ));
  const n = Math.max(1, count);
  for (let i = 0; i < n; i += 1) {
    const along = stem * (n === 1 ? 0.7 : 0.18 + (0.78 * i) / (n - 1));
    const ox = x + Math.cos(aim) * along;
    const oy = y + Math.sin(aim) * along;
    const side = i % 2 === 0 ? 1 : -1;
    const ang = aim + side * (0.42 + (i % 3) * 0.05);
    const leafLen = len * (0.55 + (i % 2) * 0.32);
    const wid = Math.max(1.3, leafLen * 0.105);
    out.push(ink(lancet(ox, oy, ang, leafLen, wid), color, {
      width: 0.6,
      fill: color,
      fillOpacity,
      opacity,
    }));
    out.push(pen(vein(ox, oy, ang, leafLen), color, 0.45, opacity * 0.85));
  }
  return out;
}

interface CulmSpec {
  readonly x: number;
  readonly y0: number;
  readonly y1: number;
  readonly lean: number;
  readonly w0: number;
  readonly w1: number;
  readonly nodes: number;
  readonly opacity: number;
  readonly fillOpacity: number;
  readonly color: ThemeInk;
  readonly sheen: boolean;
  readonly fans: readonly { readonly t: number; readonly aim: number; readonly spread: number; readonly count: number; readonly len: number }[];
}

function culmPath(spec: CulmSpec): string {
  const { x, y0, y1, lean, w0, w1 } = spec;
  const x1 = x + lean;
  return [
    `M ${pair(x - w0, y0)}`,
    `Q ${pair(x + lean * 0.45 - (w0 + w1) * 0.5, (y0 + y1) * 0.5)} ${pair(x1 - w1, y1)}`,
    `L ${pair(x1 + w1, y1)}`,
    `Q ${pair(x + lean * 0.45 + (w0 + w1) * 0.5, (y0 + y1) * 0.5)} ${pair(x + w0, y0)}`,
    'Z',
  ].join(' ');
}

function addCulm(out: ArtStroke[], spec: CulmSpec): void {
  out.push(ink(culmPath(spec), spec.color, {
    width: 0.85,
    fill: spec.color,
    fillOpacity: spec.fillOpacity,
    opacity: spec.opacity,
  }));
  if (spec.sheen) {
    const x1 = spec.x + spec.lean;
    out.push(pen(
      quad(
        spec.x - spec.w0 * 0.28,
        spec.y0 + (spec.y1 - spec.y0) * 0.06,
        spec.x + spec.lean * 0.4 - spec.w1 * 0.1,
        (spec.y0 + spec.y1) * 0.5,
        x1 - spec.w1 * 0.22,
        spec.y1 - (spec.y1 - spec.y0) * 0.05,
      ),
      'paper',
      0.6,
      spec.opacity * 0.45,
    ));
  }
  const first = 1 / (spec.nodes + 1);
  for (let i = 1; i <= spec.nodes; i += 1) {
    const t = first + ((i - 1) / Math.max(1, spec.nodes - 1)) * (0.86 - first);
    const y = spec.y0 + (spec.y1 - spec.y0) * t;
    const w = spec.w0 + (spec.w1 - spec.w0) * t;
    const cx = spec.x + spec.lean * t;
    const slant = Math.max(0.8, w * 0.55);
    out.push(pen(
      quad(cx - w * 1.05, y + slant * 0.35, cx + w * 0.1, y - slant, cx + w * 1.05, y - slant * 0.15),
      spec.color,
      0.7,
      spec.opacity,
    ));
    out.push(pen(
      quad(cx - w * 0.9, y + slant * 0.35 + w * 0.55, cx, y + w * 0.15, cx + w * 0.95, y + w * 0.35),
      spec.color,
      0.55,
      spec.opacity * 0.85,
    ));
  }
  for (const fan of spec.fans) {
    const y = spec.y0 + (spec.y1 - spec.y0) * fan.t;
    const cx = spec.x + spec.lean * fan.t;
    out.push(...leafSpray(cx, y, fan.aim, fan.count, fan.len, spec.color, Math.min(0.48, spec.fillOpacity + 0.2), spec.opacity));
  }
}

function ridge(x: number, y: number, w: number, amp: number, color: ThemeInk, fillOpacity: number, opacity = 1): ArtStroke {
  return wash(
    [
      `M ${pair(x, y + amp * 0.65)}`,
      `C ${pair(x + w * 0.16, y - amp * 0.15)} ${pair(x + w * 0.28, y + amp * 0.45)} ${pair(x + w * 0.4, y + amp * 0.05)}`,
      `C ${pair(x + w * 0.52, y - amp * 0.35)} ${pair(x + w * 0.66, y + amp * 0.2)} ${pair(x + w * 0.78, y - amp * 0.05)}`,
      `C ${pair(x + w * 0.9, y - amp * 0.28)} ${pair(x + w * 0.97, y + amp * 0.1)} ${pair(x + w, y + amp * 0.4)}`,
      `L ${pair(x + w, y + amp * 1.35)} L ${pair(x, y + amp * 1.35)} Z`,
    ].join(' '),
    color,
    fillOpacity,
    opacity,
  );
}

function ripples(x: number, y: number, w: number, amp: number, color: ThemeInk, width: number, opacity: number, dash: readonly number[]): ArtStroke[] {
  const out: ArtStroke[] = [];
  const waves = 3;
  for (let row = 0; row < waves; row += 1) {
    const yy = y + row * (amp * 2.1 + 3);
    const steps = Math.max(4, Math.round(w / 36));
    let d = `M ${pair(x, yy)}`;
    const step = w / steps;
    for (let i = 0; i < steps; i += 1) {
      const x0 = x + i * step;
      const dir = (i + row) % 2 === 0 ? -amp : amp * 0.65;
      d += ` Q ${pair(x0 + step * 0.5, yy + dir)} ${pair(x0 + step, yy)}`;
    }
    out.push(pen(d, color, width, opacity * (1 - row * 0.18), dash));
  }
  return out;
}

function bridgeArt(x: number, y: number, w: number, h: number): ArtStroke[] {
  const out: ArtStroke[] = [];
  const deckL = x + w * 0.12;
  const deckR = x + w * 0.88;
  const cx = (deckL + deckR) / 2;
  const rx = (deckR - deckL) * 0.5;
  const springY = y + h * 0.74;
  const crown = y + h * 0.5;
  const ry = Math.max(10, springY - crown);
  const deckMidY = y + h * 0.36;
  const deckEndY = y + h * 0.5;
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  const soffitAt = (spring: number): string => [
    `M ${pair(cx - rx, spring)}`,
    `C ${pair(cx - rx, spring - ky)} ${pair(cx - kx, spring - ry)} ${pair(cx, spring - ry)}`,
    `C ${pair(cx + kx, spring - ry)} ${pair(cx + rx, spring - ky)} ${pair(cx + rx, spring)}`,
  ].join(' ');
  const soffit = soffitAt(springY);
  const spandrel = `${soffit} L ${pair(deckR, deckEndY)} Q ${pair(cx, deckMidY)} ${pair(deckL, deckEndY)} Z`;
  out.push(ink(spandrel, 'gold', { width: 1.05, fill: 'gold', fillOpacity: 0.3 }));
  out.push(pen(soffit, 'jade', 1.2));
  out.push(pen(quad(deckL, deckEndY, cx, deckMidY, deckR, deckEndY), 'gold', 1.2));

  const joints = Math.max(5, Math.min(9, Math.round(w / 32)));
  for (let i = 0; i < joints; i += 1) {
    const deg = -52 + (104 * i) / Math.max(1, joints - 1);
    const a = (deg * Math.PI) / 180;
    const px = cx + Math.sin(a) * rx;
    const py = springY - Math.cos(a) * ry;
    const vx = Math.sin(a);
    const vy = -Math.cos(a);
    const tick = Math.min(h * 0.07, 12);
    out.push(pen(
      `M ${pair(px, py)} L ${pair(px + vx * tick, py + vy * tick)}`,
      'gold',
      i === Math.floor(joints / 2) ? 1.05 : 0.7,
      0.75,
    ));
  }

  const railDy = h * 0.08;
  const sample = (t: number): [number, number] => {
    const u = 1 - t;
    return [
      u * u * deckL + 2 * u * t * cx + t * t * deckR,
      u * u * deckEndY + 2 * u * t * deckMidY + t * t * deckEndY,
    ];
  };
  const railPts: Array<[number, number]> = [];
  for (let i = 0; i <= 10; i += 1) {
    const [px, py] = sample(0.04 + (0.92 * i) / 10);
    railPts.push([px, py - railDy]);
  }
  out.push(pen(poly(railPts), 'gold', 0.95));
  for (const t of [0.08, 0.24, 0.4, 0.5, 0.6, 0.76, 0.92]) {
    const [px, py] = sample(t);
    const top = py - railDy;
    const cap = Math.max(1.6, Math.min(3.2, h * 0.02));
    out.push(pen(`M ${pair(px, py - 1)} L ${pair(px, top)}`, 'jade', 0.8, 0.9));
    out.push(ink(rectPath(px - cap, top - cap * 0.9, cap * 2, cap * 0.9), 'gold', {
      width: 0.6,
      fill: 'gold',
      fillOpacity: 0.35,
    }));
  }

  const pier = (side: number): void => {
    const springX = cx + side * rx;
    const outer = springX + side * w * 0.045;
    const foot = y + h * 0.9;
    out.push(ink(
      poly([
        [springX, springY - 1],
        [outer, springY + h * 0.015],
        [outer, foot],
        [springX - side * w * 0.01, foot],
      ], true),
      'gold',
      { width: 0.85, fill: 'gold', fillOpacity: 0.16 },
    ));
    out.push(pen(`M ${pair(outer, springY + h * 0.06)} L ${pair(springX, springY + h * 0.05)}`, 'gold', 0.6, 0.65));
  };
  pier(-1);
  pier(1);

  for (const [shift, alpha] of [[11, 0.28], [18, 0.16]] as const) {
    out.push(pen(soffitAt(springY + shift), 'paper', 0.65, alpha, [2.2, 3.6]));
  }
  out.push(...ripples(x + w * 0.04, y + h * 0.86, w * 0.92, Math.max(1.6, h * 0.016), 'paper', 0.75, 0.5, [2.2, 3.4]));
  return out;
}

function horizonArt(w: number, h: number): ArtStroke[] {
  return [
    ridge(6, h * 0.08, w * 0.72, h * 0.16, 'jade', 0.14, 0.9),
    ridge(w * 0.28, h * 0.12, w * 0.7, h * 0.12, 'paper', 0.1, 0.75),
    wash(
      `M ${pair(w * 0.08, h * 0.34)} C ${pair(w * 0.28, h * 0.22)} ${pair(w * 0.62, h * 0.2)} ${pair(w * 0.92, h * 0.32)} C ${pair(w * 0.6, h * 0.4)} ${pair(w * 0.3, h * 0.42)} ${pair(w * 0.08, h * 0.34)} Z`,
      'jade',
      0.08,
    ),
    ...ripples(10, h * 0.86, w - 20, Math.max(1.5, h * 0.018), 'jade', 0.7, 0.4, [3, 4.5]),
  ];
}

function bambooCard(): ArtStroke[] {
  const out: ArtStroke[] = [];
  const fans = (
    aim: number,
    len: number,
    count: number,
    t: number,
    spread = 0.7,
  ) => [{ t, aim, spread, count, len }];
  const specs: CulmSpec[] = [
    { x: 18, y0: 8, y1: 124, lean: 6, w0: 1.15, w1: 1.9, nodes: 4, opacity: 0.42, fillOpacity: 0.1, color: 'jade', sheen: false, fans: [] },
    { x: 36, y0: 2, y1: 126, lean: -4, w0: 1.2, w1: 2, nodes: 5, opacity: 0.5, fillOpacity: 0.12, color: 'jade', sheen: false, fans: fans(-2.4, 16, 3, 0.22, 0.55) },
    { x: 56, y0: 6, y1: 126, lean: 3, w0: 1.7, w1: 3.1, nodes: 5, opacity: 0.92, fillOpacity: 0.26, color: 'jade', sheen: true, fans: [...fans(-2.35, 24, 4, 0.16), ...fans(-0.85, 22, 4, 0.34), ...fans(2.45, 18, 3, 0.58)] },
    { x: 78, y0: 0, y1: 128, lean: -6, w0: 1.8, w1: 3.4, nodes: 6, opacity: 1, fillOpacity: 0.3, color: 'jade', sheen: true, fans: [...fans(-1.15, 26, 5, 0.12, 0.62), ...fans(-2.5, 22, 4, 0.3), ...fans(-0.7, 20, 4, 0.5)] },
    { x: 102, y0: 10, y1: 124, lean: 5, w0: 1.45, w1: 2.6, nodes: 5, opacity: 0.78, fillOpacity: 0.2, color: 'jade', sheen: true, fans: [...fans(-0.95, 20, 4, 0.2), ...fans(-2.2, 18, 3, 0.46)] },
    { x: 124, y0: 4, y1: 120, lean: -3, w0: 1.2, w1: 2.1, nodes: 4, opacity: 0.48, fillOpacity: 0.12, color: 'jade', sheen: false, fans: fans(-2.2, 15, 3, 0.24, 0.5) },
    { x: 146, y0: 14, y1: 122, lean: 4, w0: 1.05, w1: 1.7, nodes: 4, opacity: 0.36, fillOpacity: 0.09, color: 'paper', sheen: false, fans: [] },
  ];
  for (const spec of specs) addCulm(out, spec);
  return out;
}

function bambooTall(x: number, top: number, bottom: number, flip: boolean): ArtStroke[] {
  const out: ArtStroke[] = [];
  const span = bottom - top;
  const side = flip ? -1 : 1;
  const base = flip ? x : x;
  const specs: Array<{ dx: number; lean: number; fade: boolean; crown: boolean }> = [
    { dx: 12, lean: 10, fade: true, crown: false },
    { dx: 32, lean: -8, fade: true, crown: false },
    { dx: 52, lean: 6, fade: false, crown: true },
    { dx: 74, lean: -12, fade: false, crown: true },
    { dx: 96, lean: 8, fade: false, crown: true },
    { dx: 118, lean: -6, fade: true, crown: false },
    { dx: 140, lean: 11, fade: false, crown: true },
    { dx: 162, lean: -9, fade: false, crown: true },
    { dx: 184, lean: 5, fade: true, crown: false },
  ];
  for (const item of specs) {
    const cx = base + item.dx;
    const aimL = side > 0 ? -2.4 : -0.75;
    const aimR = side > 0 ? -0.75 : -2.4;
    const fans = item.crown
      ? [
          { t: 0.08, aim: -Math.PI / 2 + side * 0.15, spread: 0.7, count: 4, len: 34 },
          { t: 0.22, aim: aimL, spread: 0.62, count: 5, len: 40 },
          { t: 0.4, aim: aimR, spread: 0.58, count: 4, len: 32 },
          { t: 0.62, aim: aimL, spread: 0.5, count: 3, len: 26 },
        ]
      : item.fade
        ? []
        : [{ t: 0.3, aim: aimL, spread: 0.5, count: 3, len: 24 }];
    addCulm(out, {
      x: cx,
      y0: top + (item.fade ? span * 0.04 : 0),
      y1: bottom - (item.fade ? span * 0.02 : 0),
      lean: item.lean * side,
      w0: item.fade ? 1.3 : 2,
      w1: item.fade ? 2.4 : 4.6,
      nodes: item.fade ? 6 : 9,
      opacity: item.fade ? 0.38 : 0.9,
      fillOpacity: item.fade ? 0.09 : 0.22,
      color: 'jade',
      sheen: !item.fade,
      fans,
    });
  }
  return out;
}

/** 回纹角花 + 如意。size 是边长，笔画粗细不随边长放大。 */
function fretPattern(ox: number, oy: number, size: number, flipX = false, flipY = false): ArtStroke[] {
  const p = (nx: number, ny: number): [number, number] => {
    const x = flipX ? 1 - nx : nx;
    const y = flipY ? 1 - ny : ny;
    return [ox + x * size, oy + y * size];
  };
  const lineN = (pts: Array<[number, number]>): string => poly(pts.map((pt) => p(pt[0], pt[1])));
  const out: ArtStroke[] = [];
  out.push(wash(poly([p(0, 0), p(0.92, 0), p(0.16, 0.16), p(0, 0.92)], true), 'gold', 0.1));
  out.push(pen(lineN([[0.05, 0.7], [0.05, 0.05], [0.7, 0.05]]), 'gold', size > 140 ? 1.45 : 1.25));
  out.push(pen(lineN([[0.11, 0.7], [0.11, 0.11], [0.7, 0.11]]), 'gold', 0.7, 0.72));
  const key: Array<[number, number]> = [
    [0.18, 0.6], [0.6, 0.6], [0.6, 0.18], [0.28, 0.18], [0.28, 0.5], [0.5, 0.5], [0.5, 0.28], [0.36, 0.28], [0.36, 0.42],
  ];
  out.push(pen(lineN(key), 'gold', 1.05));
  if (size > 140) {
    const inner: Array<[number, number]> = [
      [0.22, 0.55], [0.55, 0.55], [0.55, 0.22], [0.32, 0.22], [0.32, 0.46], [0.46, 0.46], [0.46, 0.32],
    ];
    out.push(pen(lineN(inner), 'gold', 0.65, 0.6));
  }
  if (size > 120) {
    const headA = p(0.78, 0.22);
    const headB = p(0.22, 0.78);
    out.push(ink(ruyiHead(headA[0], headA[1], size * 0.11), 'gold', { width: 0.85, fill: 'gold', fillOpacity: 0.16 }));
    out.push(ink(ruyiHead(headB[0], headB[1], size * 0.1), 'gold', { width: 0.85, fill: 'gold', fillOpacity: 0.16 }));
  }
  const diamond = (nx: number, ny: number, r: number): string => poly([
    p(nx, ny - r), p(nx + r, ny), p(nx, ny + r), p(nx - r, ny),
  ], true);
  out.push(ink(diamond(0.62, 0.16, 0.025), 'gold', { width: 0.6, fill: 'gold', fillOpacity: 0.45 }));
  out.push(ink(diamond(0.16, 0.62, 0.025), 'gold', { width: 0.6, fill: 'gold', fillOpacity: 0.45 }));
  return out;
}

function plaqueArt(): ArtStroke[] {
  return [
    wash(
      `M 24 16 C 90 4, 180 2, 270 8 C 320 12, 348 24, 340 32 C 250 24, 120 26, 36 34 Z`,
      'jade',
      0.1,
    ),
    wash(
      `M 30 108 C 110 98, 230 96, 330 108 C 240 116, 120 118, 30 108 Z`,
      'jade',
      0.08,
    ),
    pen(rectPath(8, 7, CARD_W - 16, CARD_H - 14), 'gold', 1.15, 0.78),
    pen(rectPath(13, 12, CARD_W - 26, CARD_H - 24), 'gold', 0.65, 0.4),
    pen(`M 70 12 H 290`, 'gold', 0.55, 0.28),
    pen(`M 70 ${f(CARD_H - 12)} H 290`, 'gold', 0.55, 0.28),
  ];
}

function classicMargin(): ArtStroke[] {
  const out: ArtStroke[] = [
    wash(
      `M 70 78 C 280 24, 620 18, 860 46 C 1100 22, 1320 36, 1380 84 C 1100 120, 640 116, 70 78 Z`,
      'jade',
      0.09,
    ),
    wash(
      `M 90 820 C 320 860, 700 868, 1040 834 C 1240 868, 1360 840, 1360 820 C 1000 790, 420 786, 90 820 Z`,
      'jade',
      0.07,
    ),
    pen(rectPath(36, 32, BACK_W - 72, BACK_H - 64), 'gold', 1.15, 0.72),
    pen(rectPath(44, 40, BACK_W - 88, BACK_H - 80), 'gold', 0.65, 0.38),
  ];
  const s = 168;
  const m = 56;
  out.push(...fretPattern(m, m, s, false, false));
  out.push(...fretPattern(BACK_W - m - s, m, s, true, false));
  out.push(...fretPattern(m, BACK_H - m - s, s, false, true));
  out.push(...fretPattern(BACK_W - m - s, BACK_H - m - s, s, true, true));
  return out;
}

function celadonMargin(): ArtStroke[] {
  const out: ArtStroke[] = [
    ridge(0, 36, 520, 54, 'jade', 0.13),
    ridge(980, 28, 460, 48, 'paper', 0.1, 0.8),
    ridge(180, 70, 1080, 36, 'jade', 0.06, 0.7),
    wash(
      `M 0 150 C 180 90, 420 110, 640 150 C 420 190, 160 200, 0 150 Z`,
      'jade',
      0.07,
    ),
    ...bambooTall(8, 36, 860, false),
    ...bambooTall(1236, 48, 520, true),
    ...bridgeArt(1040, 560, 360, 210),
    ...ripples(20, 830, 560, 3.2, 'paper', 0.8, 0.4, [3, 4]),
    ...ripples(860, 842, 540, 2.8, 'jade', 0.75, 0.35, [2.4, 4]),
  ];
  return out;
}

function flyingPoints(x0: number, x1: number, y: number, lift: number): Array<[number, number]> {
  const horn = Math.max(10, (x1 - x0) * 0.11);
  const left = x0 - horn;
  const right = x1 + horn;
  const pts: Array<[number, number]> = [];
  const n = 18;
  for (let i = 0; i <= n; i += 1) {
    const t = i / n;
    const edge = Math.min(t, 1 - t) / 0.14;
    const kick = edge >= 1 ? 0 : (1 - edge) ** 2;
    pts.push([left + (right - left) * t, y - lift * kick]);
  }
  return pts;
}

/** 屋檐中段平直，只在两端翘起。rise 是脊到檐的高度。 */
function eaveBand(
  x0: number,
  x1: number,
  y: number,
  rise: number,
  lift: number,
  color: ThemeInk,
  tiles: number,
): ArtStroke[] {
  const out: ArtStroke[] = [];
  const inset = (x1 - x0) * 0.07;
  const eave = flyingPoints(x0, x1, y, lift);
  const ridge = flyingPoints(x0 + inset, x1 - inset, y - rise, lift * 0.42);
  out.push(ink(poly([...eave, ...[...ridge].reverse()], true), color, { width: 1.05, fill: color, fillOpacity: 0.18 }));
  out.push(pen(poly(eave), 'gold', 1.15));
  out.push(pen(poly(ridge), 'gold', 0.9, 0.9));
  const mid = ridge[Math.floor(ridge.length / 2)];
  const finial = Math.max(7, lift * 0.55);
  out.push(pen(poly([[mid[0] - 2.4, mid[1]], [mid[0], mid[1] - finial], [mid[0] + 2.4, mid[1]]]), 'gold', 0.85));
  const step = Math.max(1, Math.floor((eave.length - 4) / Math.max(4, tiles)));
  for (let i = 2; i < eave.length - 2; i += step) {
    const [px, py] = eave[i];
    const ri = Math.min(ridge.length - 1, Math.max(0, Math.round((i / (eave.length - 1)) * (ridge.length - 1))));
    const [rx, ry] = ridge[ri];
    out.push(pen(`M ${pair(rx, ry + 1)} L ${pair(px, py - 1)}`, color, 0.55, 0.5));
    out.push(pen(quad(px - 3.1, py, px, py + 4.2, px + 3.1, py), 'gold', 0.6, 0.72));
  }
  return out;
}

function latticeArt(x: number, y: number, w: number, h: number): ArtStroke[] {
  const out: ArtStroke[] = [];
  out.push(wash(rectPath(x, y, w, h), 'gold', 0.2));
  out.push(pen(rectPath(x, y, w, h), 'gold', 1.2));
  out.push(pen(rectPath(x + 3, y + 3, w - 6, h - 6), 'vermilion', 0.75, 0.85));
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;
  const r = Math.min(w, h) * 0.22;
  for (let i = 0; i < 4; i += 1) {
    const ang = (i * Math.PI) / 2;
    out.push(ink(petal(cx, cy, ang, r * 0.95, r * 0.62), 'vermilion', {
      width: 0.7,
      fill: 'gold',
      fillOpacity: 0.22,
    }));
  }
  out.push(ink(ellipse(cx, cy, r * 0.24, r * 0.24), 'gold', { width: 0.6, fill: 'gold', fillOpacity: 0.55 }));
  const shards: Array<Array<[number, number]>> = [
    [[0.05, 0.08], [0.28, 0.06], [0.22, 0.28], [0.06, 0.22]],
    [[0.05, 0.78], [0.2, 0.62], [0.3, 0.9], [0.06, 0.94]],
    [[0.72, 0.06], [0.94, 0.08], [0.9, 0.26], [0.7, 0.22]],
    [[0.68, 0.7], [0.9, 0.62], [0.94, 0.92], [0.7, 0.88]],
  ];
  for (const shard of shards) {
    out.push(ink(poly(shard.map((pt) => [x + pt[0] * w, y + pt[1] * h]), true), 'vermilion', {
      width: 0.7,
      fill: 'gold',
      fillOpacity: 0.05,
    }));
  }
  return out;
}

function teaArt(x: number, y: number, w: number, h: number): ArtStroke[] {
  const out: ArtStroke[] = [];
  const tableY = y + h * 0.72;
  const potW = w * 0.36;
  const potH = h * 0.58;
  const potX = x + w * 0.22;
  const potY = tableY - potH * 0.9;
  const map = (nx: number, ny: number): [number, number] => [potX + nx * potW, potY + ny * potH];
  out.push(ink(
    [
      `M ${pair(...map(0.22, 0.86))}`,
      `C ${pair(...map(0.08, 0.86))} ${pair(...map(0.06, 0.62))} ${pair(...map(0.18, 0.46))}`,
      `C ${pair(...map(0.28, 0.32))} ${pair(...map(0.42, 0.28))} ${pair(...map(0.55, 0.3))}`,
      `C ${pair(...map(0.72, 0.28))} ${pair(...map(0.9, 0.4))} ${pair(...map(0.86, 0.58))}`,
      `C ${pair(...map(0.84, 0.74))} ${pair(...map(0.7, 0.9))} ${pair(...map(0.55, 0.9))}`,
      `L ${pair(...map(0.22, 0.86))} Z`,
    ].join(' '),
    'vermilion',
    { width: 1.05, fill: 'vermilion', fillOpacity: 0.38 },
  ));
  out.push(ink(
    [
      `M ${pair(...map(0.78, 0.42))}`,
      `C ${pair(...map(0.98, 0.34))} ${pair(...map(1.16, 0.42))} ${pair(...map(1.18, 0.56))}`,
      `L ${pair(...map(1.08, 0.6))}`,
      `C ${pair(...map(1.04, 0.5))} ${pair(...map(0.92, 0.48))} ${pair(...map(0.76, 0.52))}`,
      'Z',
    ].join(' '),
    'vermilion',
    { width: 0.9, fill: 'vermilion', fillOpacity: 0.32 },
  ));
  out.push(pen(bez(...map(0.2, 0.44), ...map(-0.02, 0.36), ...map(-0.04, 0.7), ...map(0.18, 0.78)), 'vermilion', 1.05));
  out.push(pen(bez(...map(0.22, 0.52), ...map(0.08, 0.48), ...map(0.06, 0.66), ...map(0.2, 0.7)), 'gold', 0.7, 0.85));
  out.push(pen(poly([map(0.3, 0.32), map(0.34, 0.2), map(0.68, 0.2), map(0.72, 0.32)]), 'gold', 0.9));
  out.push(ink(ellipse(...map(0.51, 0.14), potW * 0.07, potH * 0.08), 'gold', { width: 0.65, fill: 'gold', fillOpacity: 0.45 }));
  out.push(pen(`M ${pair(...map(0.24, 0.58))} Q ${pair(...map(0.5, 0.5))} ${pair(...map(0.78, 0.56))}`, 'gold', 0.7, 0.8));
  for (const nx of [0.32, 0.5, 0.7]) {
    const [fx, fy] = map(nx, 0.94);
    out.push(pen(`M ${pair(fx, fy)} L ${pair(fx, fy + h * 0.05)}`, 'gold', 0.8, 0.75));
  }
  out.push(pen(
    bez(...map(0.42, 0.18), ...map(0.34, -0.02), ...map(0.5, -0.16), ...map(0.46, -0.32)),
    'paper',
    0.7,
    0.6,
  ));
  out.push(pen(
    bez(...map(0.58, 0.16), ...map(0.66, 0.0), ...map(0.54, -0.12), ...map(0.62, -0.28)),
    'paper',
    0.65,
    0.45,
  ));

  const cupX = x + w * 0.68;
  const cupW = w * 0.24;
  const cupH = h * 0.2;
  const rim = tableY - cupH * 0.15;
  out.push(ink(
    [
      `M ${pair(cupX, rim)}`,
      `C ${pair(cupX, rim + cupH)} ${pair(cupX + cupW, rim + cupH)} ${pair(cupX + cupW, rim)}`,
      `C ${pair(cupX + cupW * 0.72, rim - cupH * 0.22)} ${pair(cupX + cupW * 0.28, rim - cupH * 0.22)} ${pair(cupX, rim)}`,
      'Z',
    ].join(' '),
    'gold',
    { width: 0.9, fill: 'paper', fillOpacity: 0.18 },
  ));
  out.push(pen(
    `M ${pair(cupX + cupW * 0.12, rim - cupH * 0.05)} Q ${pair(cupX + cupW * 0.5, rim - cupH * 0.45)} ${pair(cupX + cupW * 0.88, rim - cupH * 0.05)}`,
    'gold',
    0.8,
  ));
  out.push(ink(ellipse(cupX + cupW * 0.5, rim - cupH * 0.48, cupW * 0.06, cupH * 0.12), 'gold', {
    width: 0.55,
    fill: 'gold',
    fillOpacity: 0.4,
  }));
  out.push(ink(
    ellipse(cupX + cupW * 0.5, tableY + cupH * 0.08, cupW * 0.62, cupH * 0.16),
    'gold',
    { width: 0.75, fill: 'gold', fillOpacity: 0.1 },
  ));
  out.push(pen(
    bez(cupX + cupW * 0.42, rim - cupH * 0.5, cupX + cupW * 0.3, rim - cupH * 0.9, cupX + cupW * 0.55, rim - cupH * 1.15, cupX + cupW * 0.48, rim - cupH * 1.45),
    'paper',
    0.65,
    0.55,
  ));
  out.push(ink(
    poly([
      [x + w * 0.02, tableY],
      [x + w * 0.98, tableY],
      [x + w * 0.94, tableY + h * 0.08],
      [x + w * 0.06, tableY + h * 0.08],
    ], true),
    'gold',
    { width: 0.9, fill: 'gold', fillOpacity: 0.12 },
  ));
  const apronY = tableY + h * 0.08;
  out.push(pen(
    `M ${pair(x + w * 0.08, apronY)} Q ${pair(x + w * 0.5, apronY + h * 0.1)} ${pair(x + w * 0.92, apronY)}`,
    'vermilion',
    0.85,
    0.85,
  ));
  out.push(pen(
    `M ${pair(x + w * 0.18, apronY)} L ${pair(x + w * 0.14, apronY + h * 0.16)} M ${pair(x + w * 0.82, apronY)} L ${pair(x + w * 0.86, apronY + h * 0.16)}`,
    'gold',
    0.8,
  ));
  out.push(pen(`M ${pair(x + w * 0.04, tableY + h * 0.2)} H ${f(x + w * 0.96)}`, 'vermilion', 0.75, 0.7));
  return out;
}

function hallArt(x: number, y: number, w: number, h: number): ArtStroke[] {
  const out: ArtStroke[] = [];
  out.push(wash(ellipse(x + w * 0.48, y + h * 0.62, w * 0.28, h * 0.22), 'gold', 0.16));
  out.push(...eaveBand(x + w * 0.1, x + w * 0.9, y + h * 0.3, h * 0.1, h * 0.08, 'vermilion', Math.max(8, Math.round(w / 18))));
  out.push(...eaveBand(x + w * 0.02, x + w * 0.98, y + h * 0.46, h * 0.1, h * 0.09, 'vermilion', Math.max(10, Math.round(w / 14))));
  const colY = y + h * 0.48;
  const foot = y + h * 0.94;
  for (const nx of [0.16, 0.8]) {
    const cx = x + w * nx;
    out.push(pen(`M ${pair(cx, colY)} L ${pair(cx, foot)}`, 'vermilion', 1.35));
    out.push(ink(rectPath(cx - 4, foot - 3, 8, 5), 'gold', { width: 0.6, fill: 'gold', fillOpacity: 0.25 }));
  }
  const winX = x + w * 0.24;
  const winY = y + h * 0.5;
  const winW = w * 0.5;
  const winH = h * 0.34;
  out.push(wash(rectPath(winX, winY, winW, winH), 'gold', 0.22));
  out.push(pen(rectPath(winX, winY, winW, winH), 'gold', 1.05));
  out.push(pen(`M ${pair(x + w * 0.1, foot)} H ${f(x + w * 0.9)}`, 'vermilion', 1.15));
  out.push(wash(
    `M ${pair(x + w * 0.12, foot)} Q ${pair(x + w * 0.5, foot + h * 0.05)} ${pair(x + w * 0.88, foot)} L ${pair(x + w * 0.8, foot + h * 0.02)} Q ${pair(x + w * 0.5, foot + h * 0.04)} ${pair(x + w * 0.18, foot)} Z`,
    'gold',
    0.08,
  ));
  return out;
}

function rosewoodMargin(): ArtStroke[] {
  const out: ArtStroke[] = [];
  out.push(wash(ellipse(180, 280, 220, 160), 'gold', 0.1));
  out.push(wash(ellipse(1260, 260, 200, 140), 'vermilion', 0.08));
  out.push(...eaveBand(36, 520, 148, 40, 26, 'vermilion', 14));
  out.push(...eaveBand(12, 560, 228, 46, 32, 'vermilion', 16));
  out.push(...eaveBand(920, 1404, 148, 38, 24, 'vermilion', 12));
  out.push(...eaveBand(900, 1428, 226, 44, 30, 'vermilion', 14));
  out.push(...latticeArt(70, 250, 250, 280));
  out.push(pen(`M 62 250 L 62 620`, 'vermilion', 1.4));
  out.push(pen(`M 328 250 L 328 620`, 'vermilion', 1.4));
  out.push(pen(`M 40 630 H 360`, 'vermilion', 1.2, 0.8));
  out.push(...latticeArt(1088, 250, 200, 230));
  out.push(...teaArt(24, 640, 280, 150));
  out.push(...teaArt(1120, 680, 250, 130));
  out.push(wash(ellipse(200, 420, 90, 60), 'gold', 0.12));
  return out;
}

function lanternArt(cx: number, top: number, u: number): ArtStroke[] {
  const out: ArtStroke[] = [];
  const bodyTop = top + 18 * u;
  const bodyH = 52 * u;
  const bodyBot = bodyTop + bodyH;
  const rx = 30 * u;
  const capH = 10 * u;
  out.push(pen(`M ${pair(cx, top)} L ${pair(cx, top + 8 * u)}`, 'gold', 0.9));
  out.push(pen(`M ${pair(cx - 8 * u, top + 8 * u)} H ${f(cx + 8 * u)}`, 'gold', 0.9));
  const topCap = poly([
    [cx - rx * 0.42, bodyTop - capH],
    [cx + rx * 0.42, bodyTop - capH],
    [cx + rx * 0.78, bodyTop],
    [cx - rx * 0.78, bodyTop],
  ], true);
  out.push(ink(topCap, 'gold', { width: 0.9, fill: 'gold', fillOpacity: 0.32 }));
  const bumps = u > 1.6 ? 7 : 5;
  for (let i = 0; i < bumps; i += 1) {
    const t = (i + 0.5) / bumps;
    const bx = cx - rx * 0.7 + rx * 1.4 * t;
    out.push(pen(quad(bx - 3.2 * u, bodyTop, bx, bodyTop + 4.2 * u, bx + 3.2 * u, bodyTop), 'gold', 0.65, 0.85));
  }
  const body = [
    `M ${pair(cx - rx * 0.72, bodyTop)}`,
    `C ${pair(cx - rx * 1.08, bodyTop + bodyH * 0.18)} ${pair(cx - rx, bodyTop + bodyH * 0.55)} ${pair(cx - rx * 0.7, bodyBot)}`,
    `C ${pair(cx - rx * 0.36, bodyBot + bodyH * 0.03)} ${pair(cx + rx * 0.36, bodyBot + bodyH * 0.03)} ${pair(cx + rx * 0.7, bodyBot)}`,
    `C ${pair(cx + rx, bodyTop + bodyH * 0.55)} ${pair(cx + rx * 1.08, bodyTop + bodyH * 0.18)} ${pair(cx + rx * 0.72, bodyTop)}`,
    `C ${pair(cx + rx * 0.32, bodyTop - bodyH * 0.02)} ${pair(cx - rx * 0.32, bodyTop - bodyH * 0.02)} ${pair(cx - rx * 0.72, bodyTop)}`,
    'Z',
  ].join(' ');
  out.push(ink(body, 'festive', { width: 1.15, fill: 'festive', fillOpacity: 0.4, stroke: 'gold' }));
  out.push(wash(ellipse(cx, bodyTop + bodyH * 0.48, rx * 0.42, bodyH * 0.28), 'gold', 0.34));
  const ribN = u > 1.6 ? 6 : 4;
  for (let i = 0; i < ribN; i += 1) {
    const t = (i + 0.5) / ribN - 0.5;
    const ox = t * rx * 1.15;
    const bow = (0.5 - Math.abs(t)) * rx * 0.18;
    out.push(pen(
      bez(cx + ox * 0.55, bodyTop + 2, cx + ox - bow, bodyTop + bodyH * 0.35, cx + ox - bow, bodyTop + bodyH * 0.7, cx + ox * 0.5, bodyBot - 2),
      'gold',
      0.65,
      0.7,
    ));
  }
  out.push(ink(ellipse(cx, bodyTop + bodyH * 0.48, rx * 0.28, bodyH * 0.2), 'gold', {
    width: 0.8,
    fill: 'gold',
    fillOpacity: 0.12,
  }));
  const botCap = poly([
    [cx - rx * 0.78, bodyBot],
    [cx + rx * 0.78, bodyBot],
    [cx + rx * 0.4, bodyBot + capH],
    [cx - rx * 0.4, bodyBot + capH],
  ], true);
  out.push(ink(botCap, 'gold', { width: 0.9, fill: 'gold', fillOpacity: 0.3 }));
  for (let i = 0; i < bumps; i += 1) {
    const t = (i + 0.5) / bumps;
    const bx = cx - rx * 0.68 + rx * 1.36 * t;
    out.push(pen(quad(bx - 3 * u, bodyBot, bx, bodyBot - 4 * u, bx + 3 * u, bodyBot), 'gold', 0.6, 0.8));
  }
  const strands = u > 1.6 ? 9 : 7;
  const tasselTop = bodyBot + capH;
  for (let i = 0; i < strands; i += 1) {
    const t = i / (strands - 1) - 0.5;
    const sx = cx + t * rx * 0.7;
    const len = (28 + (0.5 - Math.abs(t)) * 16) * u;
    const sway = (t * 10 + (i % 2 === 0 ? 3 : -2)) * u;
    out.push(pen(
      bez(sx, tasselTop, sx + sway, tasselTop + len * 0.45, sx - sway * 0.35, tasselTop + len * 0.72, sx + sway * 0.2, tasselTop + len),
      i % 2 === 0 ? 'festive' : 'gold',
      0.75,
      0.9,
    ));
    out.push(ink(ellipse(sx + sway * 0.25, tasselTop + len * 0.42, 1.3 * Math.min(u, 1.4), 1.7 * Math.min(u, 1.4)), 'gold', {
      width: 0.5,
      fill: 'gold',
      fillOpacity: 0.5,
    }));
  }
  return out;
}

function capsule(x: number, y: number, ang: number, len: number, rad: number): string {
  const dx = Math.cos(ang);
  const dy = Math.sin(ang);
  const px = -dy;
  const py = dx;
  const hx = dx * (len / 2);
  const hy = dy * (len / 2);
  const ox = px * rad;
  const oy = py * rad;
  const a: [number, number] = [x - hx + ox, y - hy + oy];
  const b: [number, number] = [x + hx + ox, y + hy + oy];
  const c: [number, number] = [x + hx - ox, y + hy - oy];
  const d: [number, number] = [x - hx - ox, y - hy - oy];
  const b1: [number, number] = [b[0] + dx * rad * KAPPA, b[1] + dy * rad * KAPPA];
  const c1: [number, number] = [c[0] + dx * rad * KAPPA, c[1] + dy * rad * KAPPA];
  const d1: [number, number] = [d[0] - dx * rad * KAPPA, d[1] - dy * rad * KAPPA];
  const a1: [number, number] = [a[0] - dx * rad * KAPPA, a[1] - dy * rad * KAPPA];
  return `M ${pair(a[0], a[1])} L ${pair(b[0], b[1])} C ${pair(b1[0], b1[1])} ${pair(c1[0], c1[1])} ${pair(c[0], c[1])} L ${pair(d[0], d[1])} C ${pair(d1[0], d1[1])} ${pair(a1[0], a1[1])} ${pair(a[0], a[1])} Z`;
}

function crackerArt(x: number, y: number, h: number, u = 1): ArtStroke[] {
  const out: ArtStroke[] = [];
  const cx = x + 22 * u;
  out.push(pen(
    `M ${pair(cx, y + 4 * u)} C ${pair(cx + 8 * u, y + 16 * u)} ${pair(cx - 8 * u, y + 24 * u)} ${pair(cx, y + 36 * u)} C ${pair(cx + 6 * u, y + h * 0.45)} ${pair(cx - 4 * u, y + h * 0.6)} ${pair(cx, y + h * 0.78)}`,
    'gold',
    0.9,
  ));
  out.push(pen(
    `M ${pair(cx, y + 12 * u)} C ${pair(cx - 11 * u, y + 2 * u)} ${pair(cx - 12 * u, y + 16 * u)} ${pair(cx - 2 * u, y + 14 * u)} C ${pair(cx + 12 * u, y + 12 * u)} ${pair(cx + 12 * u, y + 2 * u)} ${pair(cx, y + 10 * u)}`,
    'gold',
    0.85,
  ));
  out.push(ink(ellipse(cx, y + 12 * u, 2.2 * u, 2.2 * u), 'festive', { width: 0.5, fill: 'festive', fillOpacity: 0.7 }));
  const rows = u > 1.4 ? 7 : 5;
  for (let i = 0; i < rows; i += 1) {
    const t = 0.16 + (i / Math.max(1, rows - 1)) * 0.6;
    const yy = y + h * t;
    const tilt = i % 2 === 0 ? 0.5 : -0.46;
    const side = i % 2 === 0 ? -1 : 1;
    const ang = Math.PI / 2 + tilt;
    const px = cx + side * 11 * u;
    const len = (18 + (i % 3) * 2) * u;
    const rad = 4.4 * u;
    out.push(ink(capsule(px, yy, ang, len, rad), 'festive', {
      width: 0.8,
      fill: 'festive',
      fillOpacity: i % 2 === 0 ? 0.5 : 0.38,
      stroke: 'gold',
    }));
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    const pxn = -dy;
    const pyn = dx;
    out.push(pen(
      `M ${pair(px - dx * 2 + pxn * rad * 0.8, yy - dy * 2 + pyn * rad * 0.8)} L ${pair(px - dx * 2 - pxn * rad * 0.8, yy - dy * 2 - pyn * rad * 0.8)}`,
      'gold',
      0.9,
    ));
    out.push(pen(
      `M ${pair(px + dx * 3 + pxn * rad * 0.65, yy + dy * 3 + pyn * rad * 0.65)} L ${pair(px + dx * 3 - pxn * rad * 0.65, yy + dy * 3 - pyn * rad * 0.65)}`,
      'gold',
      0.7,
      0.8,
    ));
    out.push(pen(`M ${pair(px - dx * len * 0.45, yy - dy * len * 0.45)} L ${pair(cx + side * 4, yy - 8)}`, 'gold', 0.55, 0.7));
  }
  const burstY = y + h * 0.9;
  const burstX = cx + 2 * u;
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    const len = (i % 2 === 0 ? 11 : 6) * u;
    out.push(pen(
      `M ${pair(burstX, burstY)} L ${pair(burstX + Math.cos(a) * len, burstY + Math.sin(a) * len)}`,
      i % 2 === 0 ? 'gold' : 'festive',
      0.75,
      0.85,
    ));
  }
  out.push(ink(ellipse(burstX, burstY, 1.8 * u, 1.8 * u), 'gold', { width: 0.4, fill: 'gold', fillOpacity: 0.8 }));
  out.push(pen(`M ${pair(burstX - 8 * u, burstY + 6 * u)} L ${pair(burstX - 14 * u, burstY + 12 * u)}`, 'gold', 0.6, 0.7));
  out.push(pen(`M ${pair(burstX + 7 * u, burstY + 5 * u)} L ${pair(burstX + 14 * u, burstY + 10 * u)}`, 'festive', 0.6, 0.7));
  return out;
}

function catmull(points: Array<[number, number]>, move: boolean): string {
  if (points.length < 2) return '';
  let d = move ? `M ${pair(points[0][0], points[0][1])}` : '';
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${pair(c1x, c1y)} ${pair(c2x, c2y)} ${pair(p2[0], p2[1])}`;
  }
  return d;
}

/** 如意云头：开口逗号螺旋，不闭合成圆盘。供角花使用。 */
function ruyiHead(x: number, y: number, s: number): string {
  const p = (nx: number, ny: number): string => pair(x + nx * s, y + ny * s);
  return [
    `M ${p(0.62, 0.02)}`,
    `C ${p(0.22, -0.92)} ${p(-1.02, -0.72)} ${p(-0.92, 0.08)}`,
    `C ${p(-0.8, 0.78)} ${p(0.08, 0.98)} ${p(0.58, 0.28)}`,
    `C ${p(0.28, 0.42)} ${p(0.02, 0.12)} ${p(0.62, 0.02)}`,
    'Z',
  ].join(' ');
}

/**
 * 一条祥云：云头螺旋收进渐细的 S 形云尾，尾端再卷一个小云头。
 * head 为云头半径；amp 为波幅，负值翻转上下。
 */
function xiangyun(x: number, y: number, len: number, amp: number, head: number, flip = false): ArtStroke[] {
  const cap = Math.max(6, Math.min(Math.abs(head), len * 0.26));
  const wave = amp;
  const hx = x + cap * 0.92;
  const hy = y;
  const at = (nx: number, ny: number): [number, number] => [hx + nx * cap, hy + ny * cap];
  const spine = (t: number): [number, number] => {
    const sx = hx + cap * 0.42 + (len - cap * 1.55) * t;
    const sy = hy + Math.sin(t * Math.PI * 1.35) * wave * (0.35 + t * 0.65);
    return [sx, sy];
  };
  const taper = (t: number): number => {
    const neck = cap * (0.16 * (1 - t) ** 0.55 + 0.035);
    const scallop = t < 0.06 ? 1 : 1 + 0.7 * Math.sin(t * Math.PI * 2) ** 2;
    return neck * scallop;
  };
  const samples = 14;
  const upper: Array<[number, number]> = [];
  const lower: Array<[number, number]> = [];
  for (let i = 0; i <= samples; i += 1) {
    const t = i / samples;
    const [sx, sy] = spine(t);
    const [nx0, ny0] = spine(Math.max(0, t - 0.04));
    const [nx1, ny1] = spine(Math.min(1, t + 0.04));
    let tx = nx1 - nx0;
    let ty = ny1 - ny0;
    const mag = Math.hypot(tx, ty) || 1;
    tx /= mag;
    ty /= mag;
    const half = taper(t);
    upper.push([sx - ty * half, sy + tx * half]);
    lower.push([sx + ty * half, sy - tx * half]);
  }
  const tail = spine(1);
  const [px, py] = spine(0.9);
  let tx = tail[0] - px;
  let ty = tail[1] - py;
  const mag = Math.hypot(tx, ty) || 1;
  tx /= mag;
  ty /= mag;
  const curl = cap * 0.34;
  const hook: Array<[number, number]> = [
    lower[lower.length - 1],
    [tail[0] + tx * curl * 0.55 - ty * curl * 0.15, tail[1] + ty * curl * 0.55 + tx * curl * 0.15],
    [tail[0] + tx * curl * 0.95 + ty * curl * 0.35, tail[1] + ty * curl * 0.95 - tx * curl * 0.35],
    [tail[0] + tx * curl * 0.25 + ty * curl * 0.72, tail[1] + ty * curl * 0.25 - tx * curl * 0.72],
    upper[upper.length - 1],
  ];
  const headPath = [
    `M ${pair(upper[0][0], upper[0][1])}`,
    `C ${pair(...at(0.02, -0.78))} ${pair(...at(-0.88, -0.86))} ${pair(...at(-1.02, -0.02))}`,
    `C ${pair(...at(-1.12, 0.78))} ${pair(...at(-0.08, 1.02))} ${pair(lower[0][0], lower[0][1])}`,
  ].join(' ');
  const body = [
    catmull(lower, false),
    catmull(hook, false),
    catmull([...upper].reverse(), false),
    'Z',
  ].join(' ');
  const inner = [
    `M ${pair(...at(-0.08, 0.18))}`,
    `C ${pair(...at(-0.58, 0.48))} ${pair(...at(-0.72, -0.08))} ${pair(...at(-0.18, -0.46))}`,
    `C ${pair(...at(0.12, -0.62))} ${pair(...at(0.28, -0.08))} ${pair(...at(0.04, 0.08))}`,
  ].join(' ');
  const cx = x + len / 2;
  const mirror = (d: string): string => {
    if (!flip) return d;
    return parseSvgPath(d).map((cmd) => {
      if (cmd.op === 'Z') return 'Z';
      const nums: string[] = [];
      for (let i = 0; i < cmd.n.length; i += 2) nums.push(pair(2 * cx - cmd.n[i], cmd.n[i + 1]));
      return `${cmd.op} ${nums.join(' ')}`;
    }).join(' ');
  };
  const outline = mirror(`${headPath} ${body}`);
  return [
    ink(outline, 'gold', { width: 0.85, fill: 'gold', fillOpacity: 0.14 }),
    pen(mirror(inner), 'gold', 0.62, 0.72),
  ];
}

function blossom(cx: number, cy: number, r: number, fillInk: ThemeInk, fillOpacity: number): ArtStroke[] {
  const out: ArtStroke[] = [];
  for (let i = 0; i < 5; i += 1) {
    const ang = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
    out.push(ink(petal(cx, cy, ang, r, r * 0.5), fillInk, {
      width: 0.65,
      fill: fillInk,
      fillOpacity,
      stroke: 'gold',
    }));
  }
  out.push(ink(ellipse(cx, cy, Math.max(1.2, r * 0.16), Math.max(1.2, r * 0.16)), 'gold', {
    width: 0.55,
    fill: 'gold',
    fillOpacity: 0.75,
  }));
  return out;
}

function cloudArt(w: number, h: number): ArtStroke[] {
  const out: ArtStroke[] = [];
  const unit = Math.max(1, h / 90);
  const head = Math.min(h * 0.24, Math.max(h * 0.16, w * 0.09));
  const amp = Math.min(h * 0.14, Math.max(head * 0.7, w * 0.035));
  out.push(...xiangyun(w * 0.14, h * 0.26, w * 0.74, amp, head));
  out.push(...xiangyun(w * 0.22, h * 0.46, w * 0.58, -amp * 0.72, head * 0.62, true));
  out.push(pen(
    bez(w * 0.96, h * 0.62, w * 0.7, h * 0.4, w * 0.4, h * 0.78, w * 0.06, h * 0.48),
    'vermilion',
    1.05,
  ));
  out.push(pen(bez(w * 0.72, h * 0.55, w * 0.6, h * 0.42, w * 0.5, h * 0.5, w * 0.42, h * 0.4), 'vermilion', 0.75, 0.8));
  out.push(pen(bez(w * 0.28, h * 0.58, w * 0.22, h * 0.7, w * 0.16, h * 0.62, w * 0.1, h * 0.74), 'vermilion', 0.7, 0.75));
  const flowers: Array<[number, number, number, ThemeInk, number]> = [
    [w * 0.9, h * 0.62, 7.5 * unit, 'gold', 0.5],
    [w * 0.7, h * 0.48, 6.5 * unit, 'jade', 0.42],
    [w * 0.5, h * 0.7, 8 * unit, 'gold', 0.46],
    [w * 0.3, h * 0.52, 6 * unit, 'paper', 0.4],
    [w * 0.12, h * 0.68, 6.5 * unit, 'gold', 0.48],
  ];
  for (const [fx, fy, r, tone, alpha] of flowers) out.push(...blossom(fx, fy, r, tone, alpha));
  return out;
}

function festivalMargin(): ArtStroke[] {
  const out: ArtStroke[] = [];
  out.push(wash(ellipse(160, 180, 140, 90), 'gold', 0.08));
  out.push(wash(ellipse(1280, 170, 130, 80), 'festive', 0.08));
  out.push(...lanternArt(130, 16, 2.15));
  out.push(...lanternArt(1310, 20, 2));
  out.push(...crackerArt(18, 340, 500, 2.15));
  out.push(...crackerArt(1310, 360, 470, 2.05));
  const topCloud = cloudArt(360, 118);
  out.push(...topCloud.map((item, index) => shiftStroke(item, 540, 6, index)));
  out.push(...blossom(120, 780, 14, 'gold', 0.4));
  out.push(...blossom(210, 820, 11, 'jade', 0.35));
  out.push(...blossom(1240, 790, 13, 'gold', 0.4));
  out.push(...blossom(1340, 840, 10, 'paper', 0.35));
  out.push(pen(bez(20, 820, 80, 760, 160, 800, 250, 740), 'vermilion', 1.05, 0.85));
  out.push(pen(bez(1420, 830, 1340, 780, 1280, 820, 1180, 750), 'vermilion', 1.05, 0.85));
  return out;
}

function shiftStroke(item: ArtStroke, dx: number, dy: number, _index: number): ArtStroke {
  const d = parseSvgPath(item.d).map((cmd) => {
    if (cmd.op === 'Z') return 'Z';
    const nums: string[] = [];
    for (let i = 0; i < cmd.n.length; i += 2) nums.push(pair(cmd.n[i] + dx, cmd.n[i + 1] + dy));
    return `${cmd.op} ${nums.join(' ')}`;
  }).join(' ');
  return { ...item, d };
}

const MOTIFS = new Map<string, ArtMotif>();

function motif(item: ArtMotif): ArtMotif {
  MOTIFS.set(item.id, item);
  return item;
}

motif({ id: 'fret', w: 48, h: 48, strokes: fretPattern(0, 0, 48) });
motif({ id: 'plaque', w: CARD_W, h: CARD_H, strokes: plaqueArt() });
motif({ id: 'horizon', w: CARD_W, h: CARD_H, strokes: horizonArt(CARD_W, CARD_H) });
motif({ id: 'bamboo', w: 168, h: CARD_H, strokes: bambooCard() });
motif({ id: 'bridge', w: 224, h: 120, strokes: bridgeArt(0, 0, 224, 120) });
motif({ id: 'teahouse', w: 250, h: CARD_H, strokes: hallArt(0, 0, 250, CARD_H) });
motif({ id: 'lattice', w: 108, h: 46, strokes: latticeArt(0, 0, 108, 46) });
motif({ id: 'teapot', w: 180, h: 74, strokes: teaArt(0, 0, 180, 74) });
motif({ id: 'lantern', w: 96, h: CARD_H, strokes: lanternArt(48, 2, 1) });
motif({ id: 'firecracker', w: 70, h: CARD_H, strokes: crackerArt(6, 2, 122) });
motif({ id: 'cloud', w: 210, h: 112, strokes: cloudArt(210, 112) });
motif({ id: 'classic-margin', w: BACK_W, h: BACK_H, strokes: classicMargin() });
motif({ id: 'celadon-scene', w: BACK_W, h: BACK_H, strokes: celadonMargin() });
motif({ id: 'rosewood-scene', w: BACK_W, h: BACK_H, strokes: rosewoodMargin() });
motif({ id: 'festival-scene', w: BACK_W, h: BACK_H, strokes: festivalMargin() });

export function motifByName(name: string): ArtMotif {
  const found = MOTIFS.get(name);
  if (!found) throw new Error(`没有这幅线稿: ${name}`);
  return found;
}

function gradientOf(id: ThemeArtId): readonly [string, string, string] {
  const theme = TABLE_THEMES.find((item) => item.id === id) ?? TABLE_THEMES[0];
  return [theme.feltDark, theme.tableBg, HIGHLIGHT[id]];
}

const CARD: Record<ThemeArtId, readonly ArtPlacement[]> = {
  classic: [
    { motif: 'plaque', x: 0, y: 0, scale: 1 },
    { motif: 'fret', x: 12, y: 10, scale: 1 },
    { motif: 'fret', x: CARD_W - 12 - 48, y: 10, scale: 1, flipX: true },
    { motif: 'fret', x: 12, y: CARD_H - 10 - 48, scale: 1, flipY: true },
    { motif: 'fret', x: CARD_W - 12 - 48, y: CARD_H - 10 - 48, scale: 1, flipX: true, flipY: true },
  ],
  celadon: [
    { motif: 'horizon', x: 0, y: 0, scale: 1 },
    { motif: 'bridge', x: 136, y: 6, scale: 1 },
    { motif: 'bamboo', x: 0, y: 0, scale: 1 },
  ],
  rosewood: [
    { motif: 'teahouse', x: 0, y: 0, scale: 1 },
    { motif: 'lattice', x: 62, y: 66, scale: 1 },
    { motif: 'teapot', x: 146, y: 52, scale: 1 },
  ],
  festival: [
    { motif: 'cloud', x: 78, y: 6, scale: 1 },
    { motif: 'firecracker', x: 286, y: 0, scale: 1 },
    { motif: 'lantern', x: 2, y: 0, scale: 1 },
  ],
};

const BACKDROP: Record<ThemeArtId, readonly ArtPlacement[]> = {
  classic: [{ motif: 'classic-margin', x: 0, y: 0, scale: 1 }],
  celadon: [{ motif: 'celadon-scene', x: 0, y: 0, scale: 1 }],
  rosewood: [{ motif: 'rosewood-scene', x: 0, y: 0, scale: 1 }],
  festival: [{ motif: 'festival-scene', x: 0, y: 0, scale: 1 }],
};

const FELT: Record<ThemeArtId, readonly FeltPlacement[]> = {
  classic: [
    { motif: 'fret', anchor: 'nw', frac: 0.16 },
    { motif: 'fret', anchor: 'ne', frac: 0.16, flipX: true },
    { motif: 'fret', anchor: 'sw', frac: 0.16, flipY: true },
    { motif: 'fret', anchor: 'se', frac: 0.16, flipX: true, flipY: true },
  ],
  celadon: [
    { motif: 'bamboo', anchor: 'nw', frac: 0.22 },
    { motif: 'bridge', anchor: 'ne', frac: 0.2 },
    { motif: 'bridge', anchor: 'sw', frac: 0.18, flipX: true },
    { motif: 'bamboo', anchor: 'se', frac: 0.2, flipX: true },
  ],
  rosewood: [
    { motif: 'teahouse', anchor: 'nw', frac: 0.24 },
    { motif: 'teapot', anchor: 'ne', frac: 0.16 },
    { motif: 'lattice', anchor: 'sw', frac: 0.14 },
    { motif: 'teahouse', anchor: 'se', frac: 0.22, flipX: true },
  ],
  festival: [
    { motif: 'cloud', anchor: 'nw', frac: 0.14, dx: 0.04, dy: 0.02, opacity: 0.7 },
    { motif: 'cloud', anchor: 'se', frac: 0.12, dx: -0.05, dy: -0.04, opacity: 0.65 },
    { motif: 'lantern', anchor: 'nw', frac: 0.2 },
    { motif: 'firecracker', anchor: 'ne', frac: 0.2 },
    { motif: 'firecracker', anchor: 'sw', frac: 0.18, flipX: true },
    { motif: 'lantern', anchor: 'se', frac: 0.18, flipX: true },
  ],
};

export function themeScene(themeId: string, variant: 'card' | 'backdrop'): ArtScene {
  const id = canonicalThemeId(themeId);
  const wide = variant === 'backdrop';
  return {
    id,
    w: wide ? BACK_W : CARD_W,
    h: wide ? BACK_H : CARD_H,
    gradient: gradientOf(id),
    placements: wide ? BACKDROP[id] : CARD[id],
  };
}

export function themeArtMotifIds(themeId: string, variant: 'card' | 'backdrop' | 'felt' = 'card'): readonly string[] {
  const id = canonicalThemeId(themeId);
  const names = variant === 'felt' ? FELT[id].map((item) => item.motif) : themeScene(id, variant).placements.map((item) => item.motif);
  return [...new Set(names)];
}

function paintMotif(
  ctx: ThemeArtCanvas,
  themeId: ThemeArtId,
  item: ArtMotif,
  x: number,
  y: number,
  scale: number,
  flipX = false,
  flipY = false,
  opacity = 1,
): void {
  const mag = Math.abs(scale) || 1;
  ctx.save();
  ctx.translate(x, y);
  if (flipX || flipY) {
    ctx.translate(flipX ? item.w * scale : 0, flipY ? item.h * scale : 0);
    ctx.scale(flipX ? -scale : scale, flipY ? -scale : scale);
  } else {
    ctx.scale(scale, scale);
  }
  const base = ctx.globalAlpha * opacity;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const line of item.strokes) {
    traceSvgPath(ctx, line.d);
    if (line.closed) ctx.closePath();
    ctx.setLineDash(line.dash?.length ? line.dash.map((seg) => seg / mag) : []);
    if (line.fill && (line.fillOpacity ?? 1) > 0) {
      ctx.fillStyle = INK[themeId][line.fill];
      ctx.globalAlpha = base * (line.opacity ?? 1) * (line.fillOpacity ?? 1);
      ctx.fill();
    }
    const tone = line.stroke === 'none' ? undefined : (line.stroke ?? line.ink);
    if (tone && line.width > 0) {
      ctx.lineWidth = line.width / mag;
      ctx.strokeStyle = INK[themeId][tone];
      ctx.globalAlpha = base * (line.opacity ?? 1);
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);
  ctx.restore();
}

export function paintArtScene(ctx: ThemeArtCanvas, scene: ArtScene, alpha = 1): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  for (const place of scene.placements) {
    paintMotif(
      ctx,
      scene.id,
      motifByName(place.motif),
      place.x,
      place.y,
      place.scale,
      place.flipX,
      place.flipY,
      place.opacity ?? 1,
    );
  }
  ctx.restore();
}

/** 在绒面圆角区域内画边角水墨。调用方负责裁剪；透明度 0.18–0.24。 */
export function drawThemeFeltArt(
  ctx: ThemeArtCanvas,
  themeId: string,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  if (w <= 0 || h <= 0) return;
  const id = canonicalThemeId(themeId);
  const unit = Math.min(w, h);
  ctx.save();
  ctx.globalAlpha = FELT_ALPHA[id];
  for (const place of FELT[id]) {
    const item = motifByName(place.motif);
    const scale = (unit * place.frac) / Math.max(item.w, item.h);
    const mw = item.w * scale;
    const mh = item.h * scale;
    const inset = unit * 0.015;
    let px = x + inset;
    let py = y + inset;
    if (place.anchor === 'ne' || place.anchor === 'se') px = x + w - inset - mw;
    if (place.anchor === 'sw' || place.anchor === 'se') py = y + h - inset - mh;
    px += (place.dx ?? 0) * w;
    py += (place.dy ?? 0) * h;
    paintMotif(ctx, id, item, px, py, scale, place.flipX, place.flipY, place.opacity ?? 1);
  }
  ctx.restore();
}
