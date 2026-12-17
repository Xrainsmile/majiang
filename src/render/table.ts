import { Application, CanvasSource, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import gsap from 'gsap';
import { kindOfInstance, rankOf, suitOf, type SuitName } from '../engine/tiles';
import type { MeldInfo } from '../engine/fan';
import { buildTileAtlas, faceKey, TILE_H, TILE_W, type TileAtlas } from './tiles';
import { canonicalThemeId, drawThemeFeltArt, themeWoodFrame } from '../player/themeArt';
import {
  computeLayout,
  slotForHand,
  slotForMeldActual,
  slotForRiver,
  type Slot,
  type TableLayout,
} from './layout';

/** 视角座位 0 = 玩家（底部），1 = 下家（右），2 = 对家（上），3 = 上家（左） */
export interface SeatView {
  /** 玩家视角下自己的手牌（实例）；他家为空数组，只给数量 */
  readonly hand: readonly number[];
  readonly handCount: number;
  readonly melds: readonly MeldInfo[];
  readonly discards: readonly number[];
  readonly dingque: number;
  readonly won: boolean;
  readonly label: string;
}

export interface TableState {
  readonly suits: readonly SuitName[];
  readonly seats: readonly SeatView[];
  readonly wallRemaining: number;
  readonly currentSeat: number | null;
  /** 玩家选中的手牌实例 */
  readonly selected: number | null;
  /** 换三张阶段已选中的手牌实例 */
  readonly swapSelected: readonly number[];
  /** 最后打出的牌（叠加金色指示标记） */
  readonly lastDiscardTile: number | null;
  /** 玩家手牌是否处于刚摸牌状态（末张与前面留半张牌宽间隙） */
  readonly seat0HasDrawn: boolean;
  /** 牌池速览高亮的牌种 */
  readonly highlightKinds: readonly number[];
}

type TileMode = 'play' | 'inspect' | 'none';

interface TileSprite {
  readonly key: number;
  /** 实体牌实例；占位立牌为 null */
  readonly tile: number | null;
  readonly root: Container;
  readonly shadow: Sprite;
  readonly base: Sprite;
  readonly face: Sprite;
  readonly dim: Sprite;
  readonly glow: Sprite;
  last: Slot | null;
  faceKey: string | null;
  mode: TileMode;
}

/** 他家立牌占位精灵的键空间，与实体牌编号不重叠 */
const PLACEHOLDER_BASE = 1_000_000;
/** 选中/换三张抬起高度（逻辑像素，按布局缩放） */
const LIFT = 16;
const WINDS = ['南', '东', '北', '西'] as const;

export class TableScene {
  readonly app = new Application();
  onTileTap: ((tile: number) => void) | null = null;
  onTileSwipe: ((tile: number) => void) | null = null;
  onTileHold: ((tile: number | null) => void) | null = null;

  private atlas!: TileAtlas;
  private readonly felt = new Sprite();
  private readonly center = new Container();
  private readonly turnGlow = new Graphics();
  private readonly tilesLayer = new Container();
  private readonly markerLayer = new Container();
  private readonly marker = new Graphics();
  private readonly sprites = new Map<number, TileSprite>();
  private readonly bound = new Set<number>();
  private wallText!: Text;
  private turnText!: Text;
  private feltTexture: Texture | null = null;
  private layout: TableLayout = computeLayout(1024, 768);
  private ready = false;
  private lastState: TableState | null = null;

  private tableBg = '#0f3d2e';
  private themeId = 'classic';

  static async create(
    host: HTMLElement,
    suits: readonly SuitName[],
    tableBg = '#0f3d2e',
    themeId?: string,
  ): Promise<TableScene> {
    const scene = new TableScene();
    scene.tableBg = /^#[0-9a-fA-F]{6}$/.test(tableBg) ? tableBg : '#0f3d2e';
    scene.themeId = canonicalThemeId(themeId, scene.tableBg);
    await scene.init(host, suits);
    return scene;
  }

  private async init(host: HTMLElement, suits: readonly SuitName[]): Promise<void> {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    await this.app.init({
      background: this.tableBg,
      antialias: true,
      autoDensity: true,
      resolution: dpr,
      resizeTo: host,
      preference: 'webgl',
    });
    host.appendChild(this.app.canvas);
    this.atlas = await buildTileAtlas(suits, Math.max(2, dpr));

    this.wallText = new Text({ text: '', style: { fill: '#f6f1e4', fontSize: 24, fontWeight: '700' } });
    this.wallText.anchor.set(0.5);
    this.turnText = new Text({ text: '', style: { fill: '#e8c36a', fontSize: 15, fontWeight: '600' } });
    this.turnText.anchor.set(0.5);
    this.center.addChild(this.turnGlow, this.wallText, this.turnText);
    this.markerLayer.addChild(this.marker);
    this.app.stage.addChild(this.felt, this.center, this.tilesLayer, this.markerLayer);

    this.ready = true;
    this.drawFelt();
    // 监听 renderer 的 resize（与 resizeTo: host 同步），消除时序竞态
    this.app.renderer.on('resize', this.onResize);
  }

  private readonly onResize = (): void => {
    this.drawFelt();
    if (this.lastState) this.render(this.lastState);
  };

  // ---------- 牌桌 ----------

  /** 绘制绒面牌桌：径向渐变绒面 + 双层胡桃木框 + 内金线 + 中央罗盘信息盘 */
  private drawFelt(): void {
    // Pixi v8 的 renderer.width/height 是物理像素，app.screen 是逻辑像素。
    // 布局一律用逻辑像素（app.screen），绝不除以 resolution，否则 Retina 屏上元素会缩成一半。
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    if (w <= 0 || h <= 0) return;
    this.layout = computeLayout(w, h);
    const s = this.layout.scale;
    const res = Math.max(1, this.app.renderer.resolution || 1);

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * res);
    canvas.height = Math.round(h * res);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(res, res);

    ctx.fillStyle = shadeHex(this.tableBg, 0.28);
    ctx.fillRect(0, 0, w, h);

    // 双层木框：经典胡桃，青瓷偏橄榄，红木与新春偏暖红，木纹仍用细线
    const wood = themeWoodFrame(this.themeId);
    const frame = (inset: number, r: number, top: string, bottom: string): void => {
      const g = ctx.createLinearGradient(0, inset, 0, h - inset);
      g.addColorStop(0, top);
      g.addColorStop(1, bottom);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.roundRect(inset, inset, w - inset * 2, h - inset * 2, r);
      ctx.fill();
    };
    frame(4 * s, 26 * s, wood.outerTop, wood.outerBottom);
    frame(10 * s, 22 * s, wood.innerTop, wood.innerBottom);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(10 * s, 10 * s, w - 20 * s, h - 20 * s, 22 * s);
    ctx.clip();
    ctx.strokeStyle = 'rgba(30,16,8,0.35)';
    ctx.lineWidth = 1;
    for (let y = 10 * s; y < h - 10 * s; y += 5 * s) {
      ctx.beginPath();
      ctx.moveTo(10 * s, y);
      ctx.bezierCurveTo(w * 0.3, y + 3 * s, w * 0.7, y - 3 * s, w - 10 * s, y);
      ctx.stroke();
    }
    ctx.restore();

    // 绒面：深翡翠径向渐变
    const fi = 22 * s;
    const rad = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.08, w / 2, h / 2, Math.max(w, h) * 0.72);
    rad.addColorStop(0, shadeHex(this.tableBg, 1.7));
    rad.addColorStop(0.55, this.tableBg);
    rad.addColorStop(1, shadeHex(this.tableBg, 0.55));
    ctx.fillStyle = rad;
    ctx.beginPath();
    ctx.roundRect(fi, fi, w - fi * 2, h - fi * 2, 16 * s);
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(fi, fi, w - fi * 2, h - fi * 2, 16 * s);
    ctx.clip();
    drawThemeFeltArt(ctx, this.themeId, fi, fi, w - fi * 2, h - fi * 2);
    ctx.restore();

    // 内圈暗金丝线（双线）
    ctx.strokeStyle = 'rgba(232,195,106,0.55)';
    ctx.lineWidth = 1.6 * s;
    ctx.beginPath();
    ctx.roundRect(fi + 5 * s, fi + 5 * s, w - (fi + 5 * s) * 2, h - (fi + 5 * s) * 2, 12 * s);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(232,195,106,0.25)';
    ctx.lineWidth = 1 * s;
    ctx.beginPath();
    ctx.roundRect(fi + 9 * s, fi + 9 * s, w - (fi + 9 * s) * 2, h - (fi + 9 * s) * 2, 10 * s);
    ctx.stroke();

    // 中央罗盘信息盘
    const c = this.layout.center;
    const plate = ctx.createLinearGradient(0, c.y, 0, c.y + c.h);
    plate.addColorStop(0, shadeHex(this.tableBg, 0.7));
    plate.addColorStop(1, shadeHex(this.tableBg, 0.35));
    ctx.fillStyle = plate;
    ctx.beginPath();
    ctx.roundRect(c.x, c.y, c.w, c.h, 14 * s);
    ctx.fill();
    ctx.strokeStyle = 'rgba(232,195,106,0.75)';
    ctx.lineWidth = 1.6 * s;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(232,195,106,0.25)';
    ctx.lineWidth = 1 * s;
    ctx.beginPath();
    ctx.roundRect(c.x + 4 * s, c.y + 4 * s, c.w - 8 * s, c.h - 8 * s, 11 * s);
    ctx.stroke();

    // 风位标识（四边）
    ctx.fillStyle = 'rgba(232,195,106,0.72)';
    ctx.font = `600 ${Math.round(11 * s)}px 'PingFang SC', 'Noto Sans CJK SC', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(WINDS[0], w / 2, c.y + c.h - 9 * s);
    ctx.fillText(WINDS[2], w / 2, c.y + 9 * s);
    ctx.fillText(WINDS[1], c.x + c.w - 10 * s, h / 2);
    ctx.fillText(WINDS[3], c.x + 10 * s, h / 2);

    const old = this.feltTexture;
    this.feltTexture = new Texture({ source: new CanvasSource({ resource: canvas, resolution: res }) });
    this.felt.texture = this.feltTexture;
    this.felt.width = w;
    this.felt.height = h;
    old?.destroy(true);

    this.wallText.style.fontSize = Math.round(22 * s);
    this.turnText.style.fontSize = Math.round(13 * s);
    this.wallText.position.set(w / 2, h / 2 - 8 * s);
    this.turnText.position.set(w / 2, h / 2 + 14 * s);
  }

  /** 中央盘上高亮当前行动方位 */
  private drawTurnGlow(seat: number | null): void {
    const c = this.layout.center;
    const s = this.layout.scale;
    const g = this.turnGlow;
    g.clear();
    if (seat === null) return;
    const t = 4 * s;
    const len = 34 * s;
    const color = 0xffd45c;
    if (seat === 0) g.roundRect(c.x + c.w / 2 - len / 2, c.y + c.h - t * 2, len, t, t / 2).fill({ color, alpha: 0.95 });
    else if (seat === 2) g.roundRect(c.x + c.w / 2 - len / 2, c.y + t, len, t, t / 2).fill({ color, alpha: 0.95 });
    else if (seat === 1) g.roundRect(c.x + c.w - t * 2, c.y + c.h / 2 - len / 2, t, len, t / 2).fill({ color, alpha: 0.95 });
    else g.roundRect(c.x + t, c.y + c.h / 2 - len / 2, t, len, t / 2).fill({ color, alpha: 0.95 });
  }

  // ---------- 精灵 ----------

  private ensureSprite(key: number, tile: number | null): TileSprite {
    const existing = this.sprites.get(key);
    if (existing) return existing;
    const root = new Container();
    const shadow = new Sprite(this.atlas.shadow);
    const base = new Sprite(this.atlas.side);
    const face = new Sprite(tile === null ? this.atlas.back : this.faceOf(tile));
    const dim = new Sprite(this.atlas.dim);
    const glow = new Sprite(this.atlas.glow);
    for (const s of [shadow, face, dim, glow]) s.anchor.set(0.5);
    // 底座：顶部贴在牌面下缘 y = TILE_H/2 处，向下外露双层厚度（不藏在牌面背后）
    base.anchor.set(0.5, 0);
    base.y = TILE_H / 2 - 1;
    shadow.y = 4;
    shadow.alpha = 0.5;
    dim.visible = false;
    glow.visible = false;
    root.addChild(shadow, base, face, dim, glow);
    this.tilesLayer.addChild(root);
    const sp: TileSprite = {
      key,
      tile,
      root,
      shadow,
      base,
      face,
      dim,
      glow,
      last: null,
      faceKey: tile === null ? null : this.faceKeyOf(tile),
      mode: 'none',
    };
    this.sprites.set(key, sp);
    this.bindInteraction(sp);
    return sp;
  }

  private faceKeyOf(tile: number): string {
    const kind = kindOfInstance(tile);
    return faceKey(suitOf(kind), rankOf(kind));
  }

  private faceOf(tile: number): Texture {
    const tex = this.atlas.faces.get(this.faceKeyOf(tile));
    if (!tex) throw new Error(`缺少牌面纹理 ${this.faceKeyOf(tile)}`);
    return tex;
  }

  private applySlot(sp: TileSprite, slot: Slot, animate: boolean): void {
    if (!animate || !sp.last) {
      sp.root.position.set(slot.x, slot.y);
      sp.root.rotation = slot.rotation;
      sp.root.scale.set(slot.scale);
      sp.last = slot;
      return;
    }
    if (sp.last.x === slot.x && sp.last.y === slot.y && sp.last.rotation === slot.rotation && sp.last.scale === slot.scale) {
      return;
    }
    gsap.to(sp.root.position, { x: slot.x, y: slot.y, duration: 0.22, ease: 'power2.out', overwrite: true });
    gsap.to(sp.root.scale, { x: slot.scale, y: slot.scale, duration: 0.18, ease: 'power2.out', overwrite: true });
    if (sp.last.rotation !== slot.rotation) {
      gsap.to(sp.root, { rotation: slot.rotation, duration: 0.22, ease: 'power2.out', overwrite: 'auto' });
    }
    sp.last = slot;
  }

  /** 立牌（手牌）显示 2.5D 底座；躺牌（弃牌河/副露）俯视平铺，只留淡阴影 */
  private setStanding(sp: TileSprite, standing: boolean): void {
    sp.base.visible = standing;
    sp.shadow.alpha = standing ? 0.55 : 0.32;
    sp.shadow.y = standing ? 4 : 2;
  }

  /** 选中/换三张：抬起 + 亮金发光边框 + 阴影下移变淡 */
  private setLift(sp: TileSprite, lifted: boolean): void {
    sp.glow.visible = lifted;
    sp.shadow.y = lifted ? 13 : sp.base.visible ? 4 : 2;
    sp.shadow.alpha = lifted ? 0.28 : sp.base.visible ? 0.55 : 0.32;
  }

  /** 按实例 diff 渲染：精灵自动补间到新位置 */
  render(state: TableState): void {
    if (!this.ready) return;
    this.lastState = state;
    const seen = new Set<number>();
    const highlight = new Set(state.highlightKinds);
    const swap = new Set(state.swapSelected);
    const s = this.layout.scale;

    for (let seat = 0; seat < 4; seat += 1) {
      const sv = state.seats[seat];

      // 手牌：玩家明牌立牌，他家用 2.5D 翡翠绿立牌背占位
      if (seat === 0) {
        sv.hand.forEach((tile, i) => {
          seen.add(tile);
          const sp = this.ensureSprite(tile, tile);
          const slot = slotForHand(this.layout, seat, i, sv.hand.length, state.seat0HasDrawn);
          const lifted = state.selected === tile || swap.has(tile);
          this.applySlot(sp, { ...slot, y: slot.y - (lifted ? LIFT * s : 0) }, true);
          this.setStanding(sp, true);
          this.setLift(sp, lifted);
          sp.dim.visible = sv.dingque >= 0 && suitOf(kindOfInstance(tile)) === sv.dingque;
          sp.face.tint = highlight.has(kindOfInstance(tile)) ? 0xffe08a : 0xffffff;
          this.setMode(sp, 'play');
        });
      } else {
        for (let i = 0; i < sv.handCount; i += 1) {
          const key = PLACEHOLDER_BASE + seat * 100 + i;
          seen.add(key);
          const sp = this.ensureSprite(key, null);
          this.applySlot(sp, slotForHand(this.layout, seat, i, sv.handCount), true);
          this.setStanding(sp, true);
          this.setLift(sp, false);
        }
      }

      // 副露（他家暗杠显示牌背），俯视平铺。张数少时放大，方便看清花色点数
      const meldCounts = sv.melds.map((m) => m.tiles.length);
      sv.melds.forEach((m, gi) => {
        m.tiles.forEach((tile, ti) => {
          seen.add(tile);
          const sp = this.ensureSprite(tile, tile);
          this.applySlot(sp, slotForMeldActual(this.layout, seat, gi, ti, meldCounts), true);
          this.setStanding(sp, false);
          this.setLift(sp, false);
          sp.dim.visible = false;
          const hidden = m.type === 'an_gang' && seat !== 0;
          const key = hidden ? '__back__' : this.faceKeyOf(tile);
          if (sp.faceKey !== key) {
            sp.face.texture = hidden ? this.atlas.back : this.faceOf(tile);
            sp.faceKey = key;
          }
          sp.face.tint = highlight.has(kindOfInstance(tile)) ? 0xffe08a : 0xffffff;
          this.setMode(sp, 'inspect');
        });
      });

      // 弃牌河（俯视平铺）
      sv.discards.forEach((tile, i) => {
        seen.add(tile);
        const sp = this.ensureSprite(tile, tile);
        this.applySlot(sp, slotForRiver(this.layout, seat, i), true);
        this.setStanding(sp, false);
        this.setLift(sp, false);
        sp.dim.visible = false;
        sp.face.tint = highlight.has(kindOfInstance(tile)) ? 0xffe08a : 0xffffff;
        this.setMode(sp, 'inspect');
      });
    }

    for (const [key, sp] of [...this.sprites]) {
      if (seen.has(key)) continue;
      gsap.killTweensOf(sp.root);
      gsap.killTweensOf(sp.root.position);
      gsap.killTweensOf(sp.root.scale);
      sp.root.removeFromParent();
      sp.root.destroy({ children: true });
      this.sprites.delete(key);
      this.bound.delete(key);
    }

    this.drawMarker(state.lastDiscardTile);
    this.drawTurnGlow(state.currentSeat);
    this.wallText.text = `余 ${state.wallRemaining}`;
    this.turnText.text = state.currentSeat === null ? '' : `${state.seats[state.currentSeat].label} 行动中`;
  }

  /** 最后打出的牌：浮动金色指示箭头 + 高亮外框 */
  private drawMarker(tile: number | null): void {
    const m = this.marker;
    gsap.killTweensOf(m);
    gsap.killTweensOf(m.position);
    m.clear();
    m.visible = false;
    if (tile === null) return;
    const sp = this.sprites.get(tile);
    if (!sp || !sp.last) return;
    const slot = sp.last;
    const k = Math.max(sp.root.scale.x, 0.01);
    const rotated = Math.abs(Math.sin(slot.rotation)) > 0.5;
    const bw = (rotated ? TILE_H : TILE_W) * k;
    const bh = (rotated ? TILE_W : TILE_H) * k;
    m.roundRect(-bw / 2 - 2, -bh / 2 - 2, bw + 4, bh + 4, 6).stroke({ color: 0xffd45c, width: 2.5, alpha: 0.95 });
    const ay = -bh / 2 - 9 * k;
    m.poly([-8 * k, ay - 10 * k, 8 * k, ay - 10 * k, 0, ay + 2 * k]).fill({ color: 0xffd45c, alpha: 0.98 });
    m.position.set(slot.x, slot.y);
    m.visible = true;
    m.alpha = 1;
    gsap.fromTo(m.position, { y: slot.y + 3 }, { y: slot.y - 3, duration: 0.55, ease: 'sine.inOut', yoyo: true, repeat: -1 });
  }

  // ---------- 触控：单击选中，再次单击或上滑出牌；长按高亮同牌 ----------

  private setMode(sp: TileSprite, mode: TileMode): void {
    sp.mode = mode;
    sp.root.eventMode = mode === 'none' ? 'none' : 'static';
    sp.root.cursor = mode === 'play' ? 'pointer' : mode === 'inspect' ? 'help' : 'default';
  }

  private bindInteraction(sp: TileSprite): void {
    if (sp.tile === null || this.bound.has(sp.key)) return;
    this.bound.add(sp.key);
    const tile = sp.tile;

    let downX = 0;
    let downY = 0;
    let moved = false;
    sp.root.on('pointerdown', (e) => {
      if (sp.mode === 'none') return;
      downX = e.global.x;
      downY = e.global.y;
      moved = false;
      this.onTileHold?.(tile);
    });
    sp.root.on('pointermove', (e) => {
      if (Math.abs(e.global.x - downX) > 8 || Math.abs(e.global.y - downY) > 8) moved = true;
    });
    sp.root.on('pointerup', (e) => {
      this.onTileHold?.(null);
      // 弃牌河/副露仅支持查看高亮，绝不触发出牌
      if (sp.mode !== 'play') return;
      const dy = e.global.y - downY;
      if (dy < -28) this.onTileSwipe?.(tile);
      else if (!moved) this.onTileTap?.(tile);
    });
    sp.root.on('pointerupoutside', () => this.onTileHold?.(null));
  }

  /** 出牌落桌的轻微弹跳反馈 */
  pulse(tile: number): void {
    const sp = this.sprites.get(tile);
    if (!sp) return;
    const s = sp.root.scale.x;
    gsap.fromTo(sp.root.scale, { x: s * 1.12, y: s * 1.12 }, { x: s, y: s, duration: 0.16, ease: 'back.out(2)', overwrite: true });
  }

  destroy(): void {
    this.app.renderer.off('resize', this.onResize);
    gsap.killTweensOf(this.marker);
    gsap.killTweensOf(this.marker.position);
    for (const sp of this.sprites.values()) {
      gsap.killTweensOf(sp.root);
      sp.root.destroy({ children: true });
    }
    this.sprites.clear();
    this.bound.clear();
    this.atlas.destroy();
    this.feltTexture?.destroy(true);
    this.feltTexture = null;
    this.app.destroy(true, { children: true });
  }
}

function shadeHex(hex: string, factor: number): string {
  const raw = hex.replace('#', '');
  const n = Number.parseInt(raw, 16);
  const channel = (shift: number): number => {
    const value = Math.round(((n >> shift) & 255) * factor);
    return Math.max(0, Math.min(255, value));
  };
  const parts = [channel(16), channel(8), channel(0)].map((value) => value.toString(16).padStart(2, '0'));
  return `#${parts.join('')}`;
}
