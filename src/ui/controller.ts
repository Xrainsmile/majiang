import { Game, actionMatches, type Action, type GameEvent } from '../engine/game';
import type { RuleConfig } from '../engine/rules';
import { kindOfInstance, suitOf, tileLabel } from '../engine/tiles';
import { buildView } from '../ai/view';
import { decide, type AILevel } from '../ai/levels';
import { tingHints } from '../ai/ev';
import type { FanResult } from '../engine/fan';
import type { TableScene, TableState, SeatView } from '../render/table';
import type { Sfx } from '../audio/sfx';
import type { Voice } from '../audio/voice';
import { recordFromGame, saveMatch, saveProfileAsync, type MatchRecord } from '../storage/db';

export interface TingInfo {
  readonly kind: number;
  readonly remaining: number;
  readonly fan: FanResult;
  /** 打出哪张牌后可以听这些牌；null = 当前手牌已听牌（无需再打） */
  readonly discardTile: number | null;
}

/** 操作条按钮：type 为动作类型，kind 用于多杠时精确指定牌种 */
export interface UIAction {
  readonly type: 'zimo' | 'ron' | 'pong' | 'ming_gang' | 'an_gang' | 'bu_gang' | 'pass';
  readonly label: string;
  readonly kind?: number;
}

export interface UIState {
  readonly phase: 'idle' | 'swap' | 'dingque' | 'play' | 'ended';
  readonly acting: boolean;
  readonly actions: readonly UIAction[];
  readonly ting: readonly TingInfo[];
  readonly banner: string | null;
  readonly balances: readonly number[];
  readonly wins: readonly { seat: number; label: string; fan: number; amount: number; zimo: boolean; items: string[] }[];
  readonly swapSelected: readonly number[];
  readonly swapNames: readonly string[];
  readonly wallRemaining: number;
  readonly seats: readonly { label: string; won: boolean; dingque: number; balance: number; isDealer: boolean; acting: boolean }[];
  readonly dealer: number;
  readonly currentSeat: number | null;
  /** 定缺阶段：各花色手牌张数与推荐花色 */
  readonly dingque: readonly { suit: number; label: string; count: number; recommended: boolean }[];
  /** 累计战绩（localStorage） */
  readonly profile: Profile;
  readonly round: number;
  /** 刚结束的这一局。未结算时为 null。身份用它和牌谱库计算段位变化，不等待落库。 */
  readonly lastRecord: MatchRecord | null;
}

export interface Profile {
  /** 累计虚拟豆 */
  readonly beans: number;
  readonly games: number;
  readonly wins: number;
}

const SEAT_LABELS = ['你', '下家', '对家', '上家'] as const;
const PROFILE_KEY = 'sichuan-mahjong:profile:v1';
const START_BEANS = 10_000;
const REFILL_BEANS = 10_000;

/** 出牌速度：控制 AI 思考节奏与动作停顿倍率。快速按原 0.25 再慢 30%，正常速按原 1.0 再慢 20% */
export type Speed = 'fast' | 'normal' | 'slow';
const SPEED_SCALE: Record<Speed, number> = { fast: 0.325, normal: 1.2, slow: 1.65 };

export interface ThinkContext {
  readonly speed: Speed;
  readonly actionType: Action['type'];
  readonly isClaimPassRepeat?: boolean;
  readonly isObviousDiscard?: boolean;
  readonly handLength?: number;
  readonly rand?: () => number;
}

/** 拟人化思考耗时（毫秒）：结合阶段、牌面复杂度与三角分布随机抖动，避免机械等间隔出牌 */
export function computeThinkDelayMs(ctx: ThinkContext): number {
  const r = ctx.rand ?? Math.random;
  // 两次 [0,1) 平均形成中心聚集的柔和抖动
  const jitter = (span: number): number => Math.round(((r() + r()) * 0.5) * span);
  const scale = SPEED_SCALE[ctx.speed];

  let base = 0;
  switch (ctx.actionType) {
    case 'swap':
      base = 240 + jitter(140);
      break;
    case 'dingque':
      base = 260 + jitter(160);
      break;
    case 'pass':
      if (ctx.isClaimPassRepeat) return Math.round(35 * scale);
      base = 220 + jitter(160);
      break;
    case 'pong':
    case 'ming_gang':
    case 'ron':
      base = 440 + jitter(240);
      break;
    case 'zimo':
    case 'an_gang':
    case 'bu_gang':
      base = 680 + jitter(420);
      break;
    case 'discard': {
      if (ctx.isObviousDiscard) {
        base = 480 + jitter(260);
      } else {
        base = 740 + jitter(460);
        if ((ctx.handLength ?? 13) >= 7 && r() < 0.14) {
          base += 360 + jitter(280);
        }
      }
      break;
    }
  }
  return Math.round(base * scale);
}

/** 碰/杠/胡等强表现动作之后的停顿，让横幅、副露动画与中文语音完整落地 */
export function computePostActionDelayMs(speed: Speed, actionType: Action['type']): number {
  if (
    actionType === 'pong' ||
    actionType === 'zimo' ||
    actionType === 'ron'
  ) {
    return Math.round(720 * SPEED_SCALE[speed]);
  }
  // 杠：先「杠」再停一拍报刮风/下雨，留够两句说完
  if (actionType === 'ming_gang' || actionType === 'an_gang' || actionType === 'bu_gang') {
    return Math.round(1600 * SPEED_SCALE[speed]);
  }
  return 0;
}

/** 读取累计战绩（localStorage 不可用时回退内存） */
export function loadProfile(): Profile {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(PROFILE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<Profile>;
      if (typeof p.beans === 'number' && typeof p.games === 'number' && typeof p.wins === 'number') {
        return { beans: p.beans, games: p.games, wins: p.wins };
      }
    }
  } catch {
    // 隐私模式等场景下 localStorage 不可用，静默降级
  }
  return { beans: START_BEANS, games: 0, wins: 0 };
}

export function saveProfile(p: Profile): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
  } catch {
    // 忽略写入失败
  }
}

/**
 * 牌局控制器：把引擎事件翻译成渲染、动效、音效与 AI 调度。
 * 引擎与渲染彻底解耦——这里只读引擎状态，不直接改牌局。
 */
export class GameController {
  readonly game: Game;
  readonly level: AILevel;
  readonly round: number;
  speed: Speed = 'normal';
  onChange: ((s: UIState) => void) | null = null;

  private readonly scene: TableScene;
  private readonly sfx: Sfx;
  private readonly voice: Voice;
  private selected: number | null = null;
  private swapSelected: number[] = [];
  private highlight: number[] = [];
  private lastDiscard: number | null = null;
  private banner: string | null = null;
  private bannerTimer: ReturnType<typeof setTimeout> | null = null;
  private pauseTimer: ReturnType<typeof setTimeout> | null = null;
  private pauseResolve: (() => void) | null = null;
  private busy = false;
  private disposed = false;
  private processed = 0;
  private settled = false;
  private profile: Profile = loadProfile();
  private lastRecord: MatchRecord | null = null;
  private useWorker: boolean;
  private readonly workerClient: {
    decide: (snapshot: ReturnType<Game['toSnapshot']>, seat: number, level: AILevel) => Promise<{ action: Action }>;
  } | null;

  constructor(
    cfg: RuleConfig,
    seed: number,
    level: AILevel,
    scene: TableScene,
    sfx: Sfx,
    voice: Voice,
    workerClient: GameController['workerClient'] = null,
    opts: { dealer?: number; round?: number } = {},
  ) {
    this.game = new Game(cfg, seed, { dealer: opts.dealer ?? 0 });
    this.level = level;
    this.round = opts.round ?? 1;
    this.scene = scene;
    this.sfx = sfx;
    this.voice = voice;
    this.workerClient = workerClient;
    this.useWorker = workerClient !== null;

    this.scene.onTileTap = (tile) => this.onTap(tile);
    this.scene.onTileSwipe = (tile) => this.onSwipe(tile);
    this.scene.onTileHold = (tile) => this.onHold(tile);
  }

  /** 开始驱动牌局（调用方需在用户手势后调用，以便解锁音频） */
  start(): void {
    this.sync();
    void this.pump();
  }

  dispose(): void {
    this.disposed = true;
    if (this.bannerTimer !== null) {
      clearTimeout(this.bannerTimer);
      this.bannerTimer = null;
    }
    if (this.pauseTimer !== null) {
      clearTimeout(this.pauseTimer);
      this.pauseTimer = null;
    }
    this.pauseResolve?.();
    this.pauseResolve = null;
    this.voice.cancel();
    this.scene.onTileTap = null;
    this.scene.onTileSwipe = null;
    this.scene.onTileHold = null;
  }

  // ---------- 玩家交互 ----------

  private onTap(tile: number): void {
    this.unlockAudio();
    if (this.game.phase === 'swap') {
      this.toggleSwap(tile);
      return;
    }
    if (!this.isMyTurn()) return;
    const legal = this.game.legalActionsFor(0);
    const canDiscard = legal.some((a) => a.type === 'discard' && kindOfInstance(a.tile) === kindOfInstance(tile));
    if (!canDiscard) {
      this.sfx.deny();
      return;
    }
    // 单击抬起选中；再次单击同一张即打出
    if (this.selected === tile) {
      this.play({ type: 'discard', seat: 0, tile });
      return;
    }
    this.selected = tile;
    this.sfx.select();
    this.sync();
  }

  /** 换三张：同花色最多 3 张；点到不同花色时自动切到新花色（不卡死） */
  private toggleSwap(tile: number): void {
    const i = this.swapSelected.indexOf(tile);
    if (i >= 0) {
      this.swapSelected.splice(i, 1);
      this.sfx.select();
      this.sync();
      return;
    }
    const suit = suitOf(kindOfInstance(tile));
    const sameSuit = this.swapSelected.filter((t) => suitOf(kindOfInstance(t)) === suit);
    if (sameSuit.length !== this.swapSelected.length) {
      // 已选牌属于另一花色：无缝切换，不报错
      this.swapSelected = [tile];
      this.sfx.select();
      this.sync();
      return;
    }
    if (this.swapSelected.length >= 3) {
      this.sfx.deny();
      return;
    }
    this.swapSelected.push(tile);
    this.sfx.select();
    this.sync();
  }

  /** 智能选牌：复用 AI 的换三张决策，自动选出最优 3 张同花色 */
  smartSwap(): void {
    if (this.game.phase !== 'swap') return;
    this.unlockAudio();
    try {
      const view = buildView(this.game.toSnapshot(0), 0);
      const action = decide(view, this.level, { timeBudgetMs: 200 }).action;
      if (action.type === 'swap' && action.tiles.length === 3) {
        this.swapSelected = action.tiles.slice();
        this.sfx.select();
        this.sync();
        return;
      }
    } catch (err) {
      console.warn('智能选牌失败：', err);
    }
    // 兜底：选张数最少的一门里的前 3 张
    const hand = this.game.players[0].hand;
    const bySuit = new Map<number, number[]>();
    for (const t of hand) {
      const s = suitOf(kindOfInstance(t));
      bySuit.set(s, [...(bySuit.get(s) ?? []), t]);
    }
    const pick = [...bySuit.values()].filter((l) => l.length >= 3).sort((a, b) => a.length - b.length)[0];
    if (!pick) {
      this.sfx.deny();
      return;
    }
    this.swapSelected = pick.slice(0, 3);
    this.sfx.select();
    this.sync();
  }

  private onSwipe(tile: number): void {
    this.unlockAudio();
    if (!this.isMyTurn()) return;
    const legal = this.game.legalActionsFor(0);
    if (!legal.some((a) => a.type === 'discard' && kindOfInstance(a.tile) === kindOfInstance(tile))) {
      this.sfx.deny();
      return;
    }
    this.play({ type: 'discard', seat: 0, tile });
  }

  private onHold(tile: number | null): void {
    this.highlight = tile === null ? [] : [kindOfInstance(tile)];
    this.renderTable();
  }

  private isMyTurn(): boolean {
    return this.game.phase === 'play' && this.game.actingSeats().includes(0);
  }

  /** 玩家点击操作按钮；多杠时可传入具体牌种精确执行 */
  act(kind: UIAction['type'], tileKind?: number): void {
    this.unlockAudio();
    const legal = this.game.legalActionsFor(0);
    let action: Action | undefined;
    if (kind === 'an_gang' || kind === 'bu_gang') {
      action =
        tileKind === undefined
          ? legal.find((a) => a.type === kind)
          : legal.find((a) => a.type === kind && a.kind === tileKind);
    } else {
      action = legal.find((a) => a.type === kind);
    }
    if (!action) {
      this.sfx.deny();
      return;
    }
    this.play(action);
  }

  /** 提交换三张 */
  submitSwap(): void {
    if (this.game.phase !== 'swap' || this.swapSelected.length !== 3) {
      this.sfx.deny();
      return;
    }
    const tiles = this.swapSelected.slice();
    const legal = this.game.legalActionsFor(0).find((a) => a.type === 'swap' && sameTiles(a.tiles, tiles));
    if (!legal) {
      this.sfx.deny();
      return;
    }
    this.swapSelected = [];
    this.play(legal);
  }

  /** 提交定缺 */
  submitDingque(suit: number): void {
    if (this.game.phase !== 'dingque') {
      this.sfx.deny();
      return;
    }
    this.play({ type: 'dingque', seat: 0, suit });
  }

  private play(action: Action): void {
    if (this.busy) return;
    this.selected = null;
    this.game.apply(action);
    this.sync();
    void this.pump();
  }

  // ---------- AI 驱动循环 ----------

  private async pump(): Promise<void> {
    if (this.busy || this.disposed) return;
    this.busy = true;
    let lastPassPending: unknown = null;
    try {
      // eslint-disable-next-line no-constant-condition
      while (!this.disposed && this.game.phase !== 'ended') {
        const seats = this.game.actingSeats();
        if (seats.length === 0) break;
        const mine = seats.filter((s) => s === 0);
        if (mine.length > 0) break; // 等玩家操作

        const seat = seats[0];
        const pendingBefore = this.game.pending;
        const snapshot = this.game.toSnapshot(seat);
        const startedAt = nowMs();
        let action: Action | null = null;
        if (this.useWorker && this.workerClient) {
          try {
            action = (await this.workerClient.decide(snapshot, seat, this.level)).action;
          } catch (err) {
            // Worker 不可用（加载失败/被取消）时退回主线程决策，保证牌局不卡死
            this.useWorker = false;
            console.warn('AI Worker 不可用，已退回主线程：', err);
          }
        }
        if (!action) action = this.localDecide(snapshot, seat);
        // 兜底：AI 返回的动作必须合法，否则取第一个合法动作
        const legal = this.game.legalActionsFor(seat);
        if (!legal.some((a) => actionMatches(a, action!))) {
          console.warn('AI 返回非法动作，已改用合法动作：', action);
          action = legal[0];
        }
        if (this.disposed) return;

        // 拟人思考停顿：先扣除算法实际计算耗时，避免慢计算叠加慢等待
        const isClaimPassRepeat = action.type === 'pass' && pendingBefore !== null && pendingBefore === lastPassPending;
        if (action.type === 'pass' && pendingBefore !== null) lastPassPending = pendingBefore;
        const pl = snapshot.players[seat];
        const drawn = snapshot.pending?.kind === 'turn' ? snapshot.pending.drawn : null;
        const isObviousDiscard =
          action.type === 'discard' &&
          ((pl.dingque >= 0 && suitOf(kindOfInstance(action.tile)) === pl.dingque) ||
            (drawn !== null && kindOfInstance(drawn) === kindOfInstance(action.tile)) ||
            pl.hand.length <= 4);

        const targetThink = computeThinkDelayMs({
          speed: this.speed,
          actionType: action.type,
          isClaimPassRepeat,
          isObviousDiscard,
          handLength: pl.hand.length,
        });
        const remainingThink = targetThink - (nowMs() - startedAt);
        if (remainingThink > 0) {
          await this.pause(remainingThink);
          if (this.disposed) return;
        }

        this.game.apply(action);
        this.sync();

        const postDelay = computePostActionDelayMs(this.speed, action.type);
        if (postDelay > 0) {
          await this.pause(postDelay);
        }
      }
    } finally {
      this.busy = false;
    }
  }

  private unlockAudio(): void {
    this.sfx.unlock();
    this.voice.unlock();
  }

  private pause(ms: number): Promise<void> {
    if (ms <= 0 || this.disposed) return Promise.resolve();
    return new Promise((resolve) => {
      this.pauseResolve = resolve;
      this.pauseTimer = setTimeout(() => {
        this.pauseTimer = null;
        this.pauseResolve = null;
        resolve();
      }, ms);
    });
  }

  private localDecide(snapshot: ReturnType<Game['toSnapshot']>, seat: number): Action {
    const view = buildView(snapshot, seat);
    return decide(view, this.level, { timeBudgetMs: 200 }).action;
  }

  // ---------- 事件 → 表现 ----------

  private sync(): void {
    this.processEvents();
    this.renderTable();
    this.onChange?.(this.uiState());
  }

  private processEvents(): void {
    const evs = this.game.events;
    for (let i = this.processed; i < evs.length; i += 1) this.handle(evs[i]);
    this.processed = evs.length;
  }

  private handle(e: GameEvent): void {
    const suits = this.game.cfg.suits;
    switch (e.t) {
      case 'draw':
        this.sfx.draw();
        break;
      case 'discard':
        this.sfx.discard();
        this.scene.pulse(e.tile);
        this.voice.discard(suits, kindOfInstance(e.tile), e.seat);
        this.lastDiscard = e.tile;
        break;
      case 'pong':
        this.sfx.pong();
        this.showBanner('碰');
        this.voice.speak('peng', { seat: e.seat });
        this.lastDiscard = null;
        break;
      case 'ming_gang':
      case 'bu_gang':
        this.sfx.gang();
        this.showBanner('刮风');
        this.voice.announceKong('刮风', e.seat);
        this.lastDiscard = null;
        break;
      case 'an_gang':
        this.sfx.gang();
        this.showBanner('下雨');
        this.voice.announceKong('下雨', e.seat);
        this.lastDiscard = null;
        break;
      case 'hu':
        this.sfx.hu();
        this.showBanner(e.zimo ? '自摸' : '胡');
        this.voice.speak(e.zimo ? 'zimo' : 'hule', { seat: e.seat });
        this.voice.speakFan(e.fan.items, e.zimo ? '自摸' : undefined, e.seat);
        this.lastDiscard = null;
        break;
      case 'huazhu':
        this.showBanner('查花猪');
        this.voice.speak('chahuazhu', { interrupt: false });
        break;
      case 'chadajiao':
        this.showBanner('查大叫');
        this.voice.speak('chadajiao', { interrupt: false });
        break;
      case 'tuishui':
        this.showBanner('退税');
        this.voice.speak('tuishui', { interrupt: false });
        break;
      case 'end':
        this.sfx.settle();
        this.settleProfile();
        break;
      default:
        break;
    }
  }

  /** 结算后把本局盈亏计入累计虚拟豆与战绩 */
  private settleProfile(): void {
    if (this.settled) return;
    this.settled = true;
    const delta = this.game.ledger.balance[0] ?? 0;
    const beans = Math.max(0, this.profile.beans + delta);
    const wins = this.profile.wins + (this.game.players[0].won ? 1 : 0);
    this.profile = { beans, games: this.profile.games + 1, wins };
    this.lastRecord = recordFromGame(this.game, this.level);
    saveProfile(this.profile);
    // 牌谱与战绩异步落库（IndexedDB 不可用时自动降级为内存 + localStorage），不阻塞结算面板
    void saveMatch(this.lastRecord);
    void saveProfileAsync(this.profile);
  }

  /** 输光后一键补豆 */
  refillBeans(): void {
    this.profile = { ...this.profile, beans: this.profile.beans + REFILL_BEANS };
    saveProfile(this.profile);
    void saveProfileAsync(this.profile);
    this.onChange?.(this.uiState());
  }

  private showBanner(text: string): void {
    this.banner = text;
    if (this.bannerTimer !== null) clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => {
      this.bannerTimer = null;
      if (this.banner === text) {
        this.banner = null;
        this.onChange?.(this.uiState());
      }
    }, 900);
  }

  // ---------- 渲染 ----------

  private currentSeat(): number | null {
    const pending = this.game.pending;
    if (!pending) return null;
    if (pending.kind === 'turn') return pending.seat;
    return pending.kind === 'claims' ? pending.from : pending.seat;
  }

  private renderTable(): void {
    const g = this.game;
    const seats: SeatView[] = g.players.map((p) => ({
      hand: p.seat === 0 ? p.hand.slice() : [],
      handCount: p.hand.length,
      melds: p.melds,
      discards: p.discards,
      dingque: p.dingque,
      won: p.won,
      label: SEAT_LABELS[p.seat],
    }));
    const state: TableState = {
      suits: g.cfg.suits,
      seats,
      wallRemaining: g.wall.length,
      currentSeat: this.currentSeat(),
      selected: this.selected,
      swapSelected: this.swapSelected.slice(),
      lastDiscardTile: this.lastDiscard,
      // 末张为刚摸进的牌（11/8/5 张碰杠后摸牌、庄家起手 14 张）时留半张牌宽间隙
      seat0HasDrawn: (() => {
        const p = this.game.pending;
        return p?.kind === 'turn' && p.seat === 0 && (p.drawn !== null || p.isFirstTurn);
      })(),
      highlightKinds: this.highlight,
    };
    this.scene.render(state);
  }

  private uiState(): UIState {
    const g = this.game;
    const suits = g.cfg.suits;
    const acting = g.phase === 'play' && g.actingSeats().includes(0);
    const legal = acting ? g.legalActionsFor(0) : [];
    const actions: UIAction[] = [];
    if (legal.some((a) => a.type === 'zimo')) actions.push({ type: 'zimo', label: '自摸' });
    if (legal.some((a) => a.type === 'ron')) actions.push({ type: 'ron', label: '胡' });
    // 多杠精确选择：每个可杠牌种单独一个按钮
    for (const a of legal) {
      if (a.type === 'an_gang') actions.push({ type: 'an_gang', kind: a.kind, label: `暗杠 ${tileLabel(suits, a.kind)}` });
      else if (a.type === 'bu_gang') actions.push({ type: 'bu_gang', kind: a.kind, label: `补杠 ${tileLabel(suits, a.kind)}` });
    }
    if (legal.some((a) => a.type === 'ming_gang')) actions.push({ type: 'ming_gang', label: '杠' });
    if (legal.some((a) => a.type === 'pong')) actions.push({ type: 'pong', label: '碰' });
    if (legal.some((a) => a.type === 'pass')) actions.push({ type: 'pass', label: '过' });

    let ting: TingInfo[] = [];
    if (acting) {
      const view = buildView(g.toSnapshot(0), 0);
      const target = this.selected ?? null;
      const hints = tingHints(view);
      if (target !== null) {
        // 选中手牌：只显示打出这张牌后可胡的牌
        const hint = hints.find((h) => kindOfInstance(h.tile) === kindOfInstance(target));
        if (hint) ting = dedupeWaits(hint.waits, hint.tile);
      } else if (hints.length > 0) {
        // 未选牌：按最优打法（剩余张数最多）展示；并列时优先当前摸牌
        const drawn = g.pending?.kind === 'turn' && g.pending.seat === 0 ? g.pending.drawn : null;
        const sorted = hints.slice().sort((a, b) => scoreWaits(b.waits) - scoreWaits(a.waits));
        const best = sorted.find((h) => h.tile === drawn) ?? sorted[0];
        ting = dedupeWaits(best.waits, best.tile);
      }
    }

    const counts = new Array<number>(suits.length).fill(0);
    for (const t of g.players[0].hand) counts[suitOf(kindOfInstance(t))] += 1;
    const minCount = Math.min(...counts);
    const current = this.currentSeat();

    return {
      phase: g.phase === 'swap' || g.phase === 'dingque' || g.phase === 'play' || g.phase === 'ended' ? g.phase : 'idle',
      acting,
      actions,
      ting,
      banner: this.banner,
      balances: g.ledger.balance.slice(),
      wins: g.players
        .filter((p) => p.win)
        .map((p) => ({
          seat: p.seat,
          label: SEAT_LABELS[p.seat],
          fan: p.win!.fan.fan,
          amount: p.win!.paid,
          zimo: p.win!.zimo,
          items: p.win!.fan.items.map((i) => `${i.name}${i.fan > 0 ? ` ${i.fan}番` : ''}`),
        })),
      swapSelected: this.swapSelected.slice(),
      swapNames: this.swapSelected.map((t) => tileLabel(suits, kindOfInstance(t))),
      wallRemaining: g.wall.length,
      seats: g.players.map((p) => ({
        label: SEAT_LABELS[p.seat],
        won: p.won,
        dingque: p.dingque,
        balance: g.ledger.balance[p.seat] ?? 0,
        isDealer: g.dealer === p.seat,
        acting: current === p.seat,
      })),
      dealer: g.dealer,
      currentSeat: current,
      dingque: suits.map((s, i) => ({
        suit: i,
        label: SUIT_NAMES[s],
        count: counts[i] ?? 0,
        recommended: (counts[i] ?? 0) === minCount,
      })),
      profile: this.profile,
      round: this.round,
      lastRecord: this.lastRecord,
    };
  }
}

const SUIT_NAMES: Readonly<Record<string, string>> = { wan: '万', tiao: '条', tong: '筒' };

/** 听牌按 kind 严格去重（保留剩余张数最多、番数最高的那条） */
function dedupeWaits(
  waits: readonly { kind: number; remaining: number; fan: FanResult }[],
  discardTile: number | null,
): TingInfo[] {
  const map = new Map<number, TingInfo>();
  for (const w of waits) {
    const prev = map.get(w.kind);
    if (!prev || w.remaining > prev.remaining || (w.remaining === prev.remaining && w.fan.fan > prev.fan.fan)) {
      map.set(w.kind, { kind: w.kind, remaining: w.remaining, fan: w.fan, discardTile });
    }
  }
  return [...map.values()].sort((a, b) => a.kind - b.kind);
}

function scoreWaits(waits: readonly { remaining: number; fan: FanResult }[]): number {
  return waits.reduce((sum, w) => sum + w.remaining * (1 + w.fan.fan * 0.1), 0);
}

function sameTiles(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  const sa = a.slice().sort((x, y) => x - y);
  const sb = b.slice().sort((x, y) => x - y);
  return sa.every((v, i) => v === sb[i]);
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
