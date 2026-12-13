import { TILE_H, TILE_THICKNESS, TILE_W } from './tileArt';

/**
 * 牌桌布局（纯函数，不依赖 Pixi，可在 Node 中单测与出预览图）。
 * 坐标系为逻辑像素：左上角 (0,0)，w × h 为画布逻辑尺寸。
 * 视角座位 0 = 玩家（底部），1 = 下家（右），2 = 对家（上），3 = 上家（左）。
 *
 * 分区约定（互不重叠）：
 *   四边各留 pad（= 木框 + HUD 铭牌带），手牌贴边；
 *   手牌内侧是副露带（横向座位占上下带、纵向座位占左右带）；
 *   最中央是弃牌河四块 + 中央信息盘。
 */
export interface Slot {
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  readonly scale: number;
}

export interface Anchor {
  /** 排布中心（手牌）或起点（副露） */
  readonly x: number;
  readonly y: number;
  /** 相邻两张牌的间距（沿展开方向） */
  readonly step: number;
  readonly vertical: boolean;
  readonly rotation: number;
  readonly scale: number;
}

/** 副露带：`scale` 是四杠排满时的缩放，实际张数更少时放到 `maxScale` */
export interface MeldAnchor extends Anchor {
  /** 沿展开方向的可用长度 */
  readonly room: number;
  /** 牌面目标缩放，副露带厚度按这个尺寸预留 */
  readonly maxScale: number;
}

export interface RiverAnchor {
  readonly x: number;
  readonly y: number;
  readonly dx: number;
  readonly dy: number;
  readonly cols: number;
  readonly rows: number;
  readonly rotation: number;
  readonly scale: number;
}

export interface TableLayout {
  readonly w: number;
  readonly h: number;
  readonly scale: number;
  readonly pad: number;
  readonly hand: readonly Anchor[];
  readonly river: readonly RiverAnchor[];
  readonly meld: readonly MeldAnchor[];
  readonly center: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
}

/** 横向座位（0/2）弃牌河：8 列 × 3 行，从左到右再换行 */
export const RIVER_COLS = 8;
export const RIVER_ROWS = 3;
/** 每家弃牌河容量。纵向座位为 3 列 × 8 行，先向下排满一列，再向中央开下一列 */
export const RIVER_SLOTS = RIVER_COLS * RIVER_ROWS;

/** 手牌最多 14 张（含摸进牌的半张间隙） */
const HAND_MAX = 14;
/** 副露最多 4 组 × 4 张 */
const MELD_GROUPS = 4;
const MELD_TILES = 4;
/** 副露组间额外间隙（单位：step） */
const MELD_GROUP_GAP = 0.2;
/** 副露满载时沿展开方向占用的间距数：(4-1) + (4-1)×(4+组间隙) */
const MELD_SPAN = (MELD_TILES - 1) + (MELD_GROUPS - 1) * (MELD_TILES + MELD_GROUP_GAP);
/** 四边为 HUD 座位铭牌预留的宽度（逻辑像素，随 scale 缩放） */
export const HUD_INSET = 22;
/** 侧三家立牌缩放：牌背紧凑，不挤占中央 */
const SIDE_HAND_SCALE = 0.7;
/**
 * 碰/杠目标缩放。一两副用这个尺寸；四杠排满、沿边放不下时再缩小。
 * 弃牌河略收一档，把高度让给副露，避免放大后的碰杠压住河牌。
 */
const MELD_SCALE = 0.72;
const RIVER_SCALE = 0.66;
/** 四杠排满时副露缩放不低于这个比例（相对整桌 scale），避免带厚把满载牌压得比原来更小 */
const MELD_MIN_FIT = 0.42;

/** 以 1024×768 为基准的等比缩放，保证 iPad 常见分辨率下牌面清晰不拥挤 */
export function computeScale(w: number, h: number): number {
  return Math.max(0.55, Math.min(w / 1024, h / 768));
}

/**
 * 牌面沿展开方向的占位边长。
 * 纵向座位旋转 90° 后沿 y 展开，占位仍是牌宽 TILE_W（屏幕上的“高”变成牌宽）。
 */
function alongLength(_vertical: boolean, scale: number): number {
  return TILE_W * scale;
}

/** 牌面垂直于展开方向的占位边长：旋转 90° 后屏幕上的“宽”变成牌高 TILE_H */
function acrossLength(_vertical: boolean, scale: number): number {
  return TILE_H * scale;
}

/** 手牌在可用长度内排布：14 张 + 摸牌半张间隙（13.5 个间距），放不下时等比压缩 */
function handStep(avail: number, along: number, gap: number): number {
  const maxStep = (avail - along) / (HAND_MAX - 0.5);
  return Math.max(along, Math.min(along + gap, maxStep));
}

/** 手牌缩放上限：保证 14 张（含间隙）零重叠且不越界 */
function fitHandScale(avail: number, gap: number, want: number): number {
  const alongMax = (avail - (HAND_MAX - 0.5) * gap) / (HAND_MAX + 0.5);
  return Math.max(0.2, Math.min(want, alongMax / TILE_W));
}

/** 从第一张到最后一张的间距数。组间多 0.2 个 step */
function meldSpanUnits(groupSizes: readonly number[]): number {
  if (groupSizes.length === 0) return 0;
  let units = 0;
  for (let g = 0; g < groupSizes.length - 1; g += 1) units += groupSizes[g] + MELD_GROUP_GAP;
  units += groupSizes[groupSizes.length - 1] - 1;
  return Math.max(0, units);
}

/** 牌与牌之间至少留出这一丁点，避免浮点误差把刚好贴住判成重叠 */
const MELD_SLACK = 1e-3;

/** 在可用长度内排开副露。放得下就用目标缩放；放不下先挤间隙，再等比缩小 */
function packMeld(room: number, span: number, maxScale: number, gap: number): { scale: number; step: number } {
  const alongMax = TILE_W * maxScale;
  if (span <= 0) return { scale: maxScale, step: alongMax + gap };
  const stepWant = alongMax + gap;
  if (alongMax + span * stepWant <= room) return { scale: maxScale, step: stepWant };
  if (alongMax * (span + 1) + span * MELD_SLACK <= room) {
    return { scale: maxScale, step: Math.max(alongMax + MELD_SLACK, (room - alongMax) / span) };
  }
  const scale = Math.max(0.2, Math.min(maxScale, (room - span * MELD_SLACK) / ((span + 1) * TILE_W)));
  return { scale, step: TILE_W * scale + MELD_SLACK };
}

export function computeLayout(w: number, h: number): TableLayout {
  const s = computeScale(w, h);
  const gap = 2 * s;
  const pad = (12 + HUD_INSET) * s;

  const vertical = [false, true, false, true] as const;
  const sideScale = s * SIDE_HAND_SCALE;
  const seatScale = [s, sideScale, sideScale, sideScale] as const;

  // 各座位手牌带的厚度（垂直于展开方向）：牌面 + 2.5D 底座外露厚度
  const handBand = seatScale.map((sc) => acrossLength(false, sc) + TILE_THICKNESS * sc);
  // 横向手牌行不得侵入左右两家手牌列；纵向手牌列不得越出上下边距
  const availH = w - 2 * (pad + handBand[1]) - gap * 2;
  const availV = h - pad * 2;

  // ---------- 手牌：贴边居中，14 张放不下时压缩缩放 ----------
  const hand: Anchor[] = [0, 1, 2, 3].map((seat) => {
    const v = vertical[seat];
    const avail = v ? availV : availH;
    const sc = fitHandScale(avail, gap, seatScale[seat]);
    const along = alongLength(v, sc);
    const across = acrossLength(v, sc);
    const step = handStep(avail, along, gap);
    if (seat === 0) return { x: w / 2, y: h - pad - across / 2, step, vertical: v, rotation: 0, scale: sc };
    if (seat === 2) return { x: w / 2, y: pad + across / 2, step, vertical: v, rotation: 0, scale: sc };
    if (seat === 1) return { x: w - pad - across / 2, y: h / 2, step, vertical: v, rotation: Math.PI / 2, scale: sc };
    return { x: pad + across / 2, y: h / 2, step, vertical: v, rotation: -Math.PI / 2, scale: sc };
  });

  // ---------- 副露：手牌内侧的第二排。带厚按目标牌面预留，张数少时用满，四杠排满再缩小 ----------
  const want = MELD_SCALE * s;
  const spanFull = 1 + MELD_SPAN;
  const numerV = h - 2 * pad - handBand[0] - handBand[2] - 4 * gap;
  const numerH = w - 2 * pad - 2 * handBand[1] - 4 * gap;
  const classic = Math.max(0.2, Math.min(want, numerV / (TILE_W * spanFull + 2 * TILE_H), numerH / (TILE_W * spanFull + 2 * TILE_H)));
  const minFit = Math.min(want, MELD_MIN_FIT * s);
  const bandRoom = (numer: number): number => (numer - TILE_W * spanFull * minFit) / (2 * TILE_H);
  const grown = Math.min(want, bandRoom(numerV), bandRoom(numerH));
  const bandScale = grown >= classic ? grown : classic;
  const meldAcross = TILE_H * bandScale;

  const topBand = pad + handBand[2] + gap + meldAcross;
  const bottomBand = pad + handBand[0] + gap + meldAcross;
  const leftBand = pad + handBand[3] + gap + meldAcross;
  const rightBand = pad + handBand[1] + gap + meldAcross;

  const meldAvailH = w - leftBand - rightBand - gap * 2;
  const meldAvailV = h - topBand - bottomBand - gap * 2;
  const meld: MeldAnchor[] = [0, 1, 2, 3].map((seat) => {
    const v = vertical[seat];
    const room = v ? meldAvailV : meldAvailH;
    const packed = packMeld(room, MELD_SPAN, bandScale, gap);
    const fitAlong = TILE_W * packed.scale;
    const base = { step: packed.step, vertical: v, scale: packed.scale, room, maxScale: bandScale };
    if (seat === 0) {
      // 玩家：右端起向左展开，位于手牌行上方
      return { ...base, x: w - rightBand - gap - fitAlong / 2, y: h - pad - handBand[0] - gap - meldAcross / 2, rotation: 0 };
    }
    if (seat === 1) {
      // 下家：中央带上沿起向下展开，位于手牌列左侧
      return { ...base, x: w - pad - handBand[1] - gap - meldAcross / 2, y: topBand + gap + fitAlong / 2, rotation: Math.PI / 2 };
    }
    if (seat === 2) {
      // 对家：左端起向右展开，位于手牌行下方
      return { ...base, x: leftBand + gap + fitAlong / 2, y: pad + handBand[2] + gap + meldAcross / 2, rotation: 0 };
    }
    // 上家：中央带下沿起向上展开，位于手牌列右侧
    return { ...base, x: pad + handBand[3] + gap + meldAcross / 2, y: h - bottomBand - gap - fitAlong / 2, rotation: -Math.PI / 2 };
  });

  // ---------- 弃牌河：环绕中央信息盘，比副露略小，把高度让给碰杠 ----------
  const riverScale = RIVER_SCALE * s;
  const rw = TILE_W * riverScale;
  const rh = TILE_H * riverScale;
  const cw = 150 * s;
  const ch = 78 * s;
  const centerTop = h / 2 - ch / 2;
  const centerBottom = h / 2 + ch / 2;

  // 横向座位：8 列 × 3 行
  const hDx = rw + gap;
  const hDy = rh + gap;
  const hWidth = (RIVER_COLS - 1) * hDx + rw;
  const hHeight = (RIVER_ROWS - 1) * hDy + rh;
  // 纵向座位：3 列 × 8 行，牌面旋转 90°。dx 朝中央：下家为负（从右列起向左），上家为正（从左列起向右）
  const vDx = rh + gap;
  const vDy = rw + gap;
  const vWidth = 2 * vDx + rh;
  const vHeight = 7 * vDy + rw;

  const river: RiverAnchor[] = [
    { x: w / 2, y: centerBottom + gap + hHeight / 2, dx: hDx, dy: hDy, cols: RIVER_COLS, rows: RIVER_ROWS, rotation: 0, scale: riverScale },
    {
      x: (w / 2 + hWidth / 2 + gap + (w - rightBand - gap)) / 2,
      y: h / 2,
      dx: -vDx,
      dy: vDy,
      cols: 3,
      rows: RIVER_COLS,
      rotation: Math.PI / 2,
      scale: riverScale,
    },
    { x: w / 2, y: centerTop - gap - hHeight / 2, dx: hDx, dy: hDy, cols: RIVER_COLS, rows: RIVER_ROWS, rotation: 0, scale: riverScale },
    {
      x: (leftBand + gap + (w / 2 - hWidth / 2 - gap)) / 2,
      y: h / 2,
      dx: vDx,
      dy: vDy,
      cols: 3,
      rows: RIVER_COLS,
      rotation: -Math.PI / 2,
      scale: riverScale,
    },
  ];
  void vWidth;
  void vHeight;

  return {
    w,
    h,
    scale: s,
    pad,
    hand,
    river,
    meld,
    center: { x: w / 2 - cw / 2, y: h / 2 - ch / 2, w: cw, h: ch },
  };
}

/**
 * 手牌槽位。
 * hasGap 缺省时按「手牌张数 % 3 === 2 且 > 2」判定：刚摸牌（含碰/杠后的 11/8/5 张）
 * 最后一张与前面留半张牌宽间隙；13 张等整手牌不留间隙。
 */
export function slotForHand(
  layout: TableLayout,
  seat: number,
  index: number,
  count: number,
  hasGap?: boolean,
): Slot {
  const f = layout.hand[seat];
  const gap = hasGap ?? (count % 3 === 2 && count > 2);
  const drawnIndex = gap ? count - 1 : count;
  // 刚摸进的牌额外外移半张牌宽，与手牌留出间隙
  const gapOffset = gap && index >= drawnIndex ? 0.5 : 0;
  const total = count + (gap ? 0.5 : 0);
  // 第 index 张相对排布中心的偏移（单位：间距）
  const pos = index - (total - 1) / 2 + gapOffset;
  const start = pos * f.step;
  return {
    x: f.vertical ? f.x : f.x + start,
    y: f.vertical ? f.y + start : f.y,
    rotation: f.rotation,
    scale: f.scale,
  };
}

/**
 * 弃牌河槽位。
 * 横向座位（0/2）按行从左到右；纵向座位（1/3）按列从上到下，列满后再向中央开下一列。
 */
export function slotForRiver(layout: TableLayout, seat: number, index: number): Slot {
  const f = layout.river[seat];
  const downFirst = seat === 1 || seat === 3;
  const col = downFirst ? Math.floor(index / f.rows) : index % f.cols;
  const row = downFirst ? index % f.rows : Math.floor(index / f.cols);
  return {
    x: f.x + (col - (f.cols - 1) / 2) * f.dx,
    y: f.y + (row - (f.rows - 1) / 2) * f.dy,
    rotation: f.rotation,
    scale: f.scale,
  };
}

const FULL_MELDS: readonly number[] = [MELD_TILES, MELD_TILES, MELD_TILES, MELD_TILES];

/**
 * 副露槽位。第 g 组第 t 张；组与组之间留额外间隙。
 * 玩家（0）与上家（3）朝负方向展开，下家（1）与对家（2）朝正方向展开。
 * `groupSizes` 为这一家实际各组张数。不满四杠时放大到 `maxScale`，外沿与满载时对齐。
 */
export function slotForMeldActual(
  layout: TableLayout,
  seat: number,
  groupIndex: number,
  tileIndex: number,
  groupSizes: readonly number[],
): Slot {
  const f = layout.meld[seat];
  const packed = packMeld(f.room, meldSpanUnits(groupSizes), f.maxScale, 2 * layout.scale);
  const dir = seat === 0 || seat === 3 ? -1 : 1;
  const shift = dir * (TILE_W * (packed.scale - f.scale)) / 2;
  const groupGap = packed.step * MELD_GROUP_GAP;
  let along = tileIndex * packed.step;
  for (let g = 0; g < groupIndex; g += 1) along += groupSizes[g] * packed.step + groupGap;
  return {
    x: f.vertical ? f.x : f.x + shift + dir * along,
    y: f.vertical ? f.y + shift + dir * along : f.y,
    rotation: f.rotation,
    scale: packed.scale,
  };
}

/** 四杠排满时的副露槽位，供越界测试使用 */
export function slotForMeld(layout: TableLayout, seat: number, groupIndex: number, tileIndex: number): Slot {
  return slotForMeldActual(layout, seat, groupIndex, tileIndex, FULL_MELDS);
}

/** 牌面在给定缩放下的外接尺寸（用于越界检查与预览图绘制） */
export function tileExtent(slot: Slot): { w: number; h: number } {
  const rotated = Math.abs(Math.sin(slot.rotation)) > 0.5;
  return {
    w: (rotated ? TILE_H : TILE_W) * slot.scale,
    h: (rotated ? TILE_W : TILE_H) * slot.scale,
  };
}

export const TILE_SIZE = { w: TILE_W, h: TILE_H, thickness: TILE_THICKNESS };
