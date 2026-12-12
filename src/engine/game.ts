import {
  buildDeck,
  countsOfInstances,
  kindOfInstance,
  kindTotal,
  mulberry32,
  shuffle,
  suitOf,
} from './tiles';
import { evaluateWin, winAmount, type FanResult, type MeldInfo } from './fan';
import { Ledger, type Tx, type TxKind } from './ledger';
import { waitsOf } from './shanten';
import { isWinning } from './decompose';
import type { RuleConfig } from './rules';

export type Phase = 'swap' | 'dingque' | 'play' | 'ended';

export interface WinRecord {
  readonly seat: number;
  readonly zimo: boolean;
  /** 点炮方；自摸为 -1 */
  readonly from: number;
  readonly tile: number;
  readonly fan: FanResult;
  /** 单家结算金额 */
  readonly amount: number;
  /** 实际收付总额 */
  readonly paid: number;
  readonly flags: readonly string[];
}

export interface GangIncome {
  readonly from: number;
  readonly amount: number;
  readonly kind: TxKind;
  transferred: boolean;
}

export interface PlayerState {
  readonly seat: number;
  /** 门清手牌（实例，含刚摸到的牌） */
  hand: number[];
  melds: MeldInfo[];
  discards: number[];
  /** 缺门花色下标；未定缺为 -1 */
  dingque: number;
  won: boolean;
  win: WinRecord | null;
  hasDrawn: boolean;
  gangIncome: GangIncome[];
}

export type Action =
  | { type: 'swap'; seat: number; tiles: number[] }
  | { type: 'dingque'; seat: number; suit: number }
  | { type: 'discard'; seat: number; tile: number }
  | { type: 'zimo'; seat: number }
  | { type: 'an_gang'; seat: number; kind: number }
  | { type: 'bu_gang'; seat: number; kind: number }
  | { type: 'pong'; seat: number }
  | { type: 'ming_gang'; seat: number }
  | { type: 'ron'; seat: number }
  | { type: 'pass'; seat: number };

export type GameEvent =
  | { t: 'deal'; dealer: number; hands: number[][]; wall: number }
  | { t: 'swap'; direction: number; picks: number[][]; received: number[][] }
  | { t: 'dingque'; suits: number[] }
  | { t: 'draw'; seat: number; tile: number; replacement: boolean }
  | { t: 'discard'; seat: number; tile: number }
  | { t: 'pong'; seat: number; from: number; tile: number }
  | { t: 'ming_gang'; seat: number; from: number; tile: number }
  | { t: 'an_gang'; seat: number; kind: number }
  | { t: 'bu_gang'; seat: number; kind: number }
  | {
      t: 'hu';
      seat: number;
      zimo: boolean;
      from: number;
      tile: number;
      fan: FanResult;
      amount: number;
      flags: string[];
    }
  | { t: 'huazhu'; seats: number[] }
  | { t: 'chadajiao'; payers: number[]; receivers: number[]; amounts: number[] }
  | { t: 'tuishui'; seats: number[] }
  | { t: 'end'; reason: 'winners' | 'wall'; balances: number[] };

export interface TurnPending {
  readonly kind: 'turn';
  readonly seat: number;
  /** 本巡摸到的牌；庄家首巡（已持 14 张）与碰后为空 */
  readonly drawn: number | null;
  readonly afterGang: boolean;
  /** 庄家起手 14 张的首次行动 */
  readonly isFirstTurn: boolean;
  /** 该座位本局第一次摸牌 */
  readonly firstDraw: boolean;
}

export interface ClaimPending {
  readonly kind: 'claims';
  readonly from: number;
  readonly tile: number;
  readonly afterGang: boolean;
  readonly options: Map<number, Action[]>;
  readonly responses: Map<number, Action>;
}

export interface QiangPending {
  readonly kind: 'qiang';
  readonly seat: number;
  readonly tile: number;
  readonly options: Map<number, Action[]>;
  readonly responses: Map<number, Action>;
}

export type Pending = TurnPending | ClaimPending | QiangPending;

export interface GameOptions {
  dealer?: number;
  /** 0 顺时针 / 1 逆时针 / 2 对家；默认随机 */
  swapDirection?: number;
}

function sortHand(hand: number[]): void {
  hand.sort((a, b) => a - b);
}

/** 手牌按牌种排好后，把刚摸到的那张挪到最右侧，不插进序列中间 */
function pinDrawn(hand: number[], tile: number): void {
  sortHand(hand);
  const at = hand.lastIndexOf(tile);
  if (at >= 0 && at !== hand.length - 1) {
    hand.splice(at, 1);
    hand.push(tile);
  }
}

function ccwOrder(from: number): number[] {
  return [(from + 1) % 4, (from + 2) % 4, (from + 3) % 4];
}

function seatsFrom(from: number): number[] {
  return [from % 4, (from + 1) % 4, (from + 2) % 4, (from + 3) % 4];
}

/** 两个动作是否等价（牌张按牌种比较） */
export function actionMatches(a: Action, b: Action): boolean {
  if (a.type !== b.type || a.seat !== b.seat) return false;
  if (a.type === 'discard' && b.type === 'discard') {
    return kindOfInstance(a.tile) === kindOfInstance(b.tile);
  }
  if (a.type === 'an_gang' && b.type === 'an_gang') return a.kind === b.kind;
  if (a.type === 'bu_gang' && b.type === 'bu_gang') return a.kind === b.kind;
  return true;
}

function hashSeed(seed: number, salt: number): number {
  let h = (seed ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function clonePending(p: Pending | null): Pending | null {
  if (!p) return null;
  if (p.kind === 'turn') return { ...p };
  return {
    ...p,
    options: new Map([...p.options].map(([seat, acts]) => [seat, acts.slice()])),
    responses: new Map(p.responses),
  };
}

/** 快照中的待决状态：不含他家可响应动作（那会泄露暗牌信息） */
export type PendingSnapshot =
  | {
      readonly kind: 'turn';
      readonly seat: number;
      readonly drawn: number | null;
      readonly afterGang: boolean;
      readonly isFirstTurn: boolean;
      readonly firstDraw: boolean;
    }
  | { readonly kind: 'claims'; readonly from: number; readonly tile: number; readonly afterGang: boolean }
  | { readonly kind: 'qiang'; readonly seat: number; readonly tile: number };

export interface SnapshotPlayer {
  readonly seat: number;
  /** 仅视角座位有内容，其余座位为空数组（物理隔离他家暗牌） */
  readonly hand: readonly number[];
  readonly handSize: number;
  readonly melds: readonly MeldInfo[];
  readonly discards: readonly number[];
  readonly dingque: number;
  readonly won: boolean;
  readonly win: WinRecord | null;
  readonly hasDrawn: boolean;
  readonly gangIncome: readonly GangIncome[];
}

/**
 * 公开状态快照：只含公共信息 + 视角座位自己的手牌，
 * 不含他家暗牌与牌山序列，可安全跨线程传给 AI。
 */
export interface GameSnapshot {
  readonly cfg: RuleConfig;
  readonly seed: number;
  readonly dealer: number;
  readonly swapDirection: number;
  /** 视角座位自己的换三张记忆（换出/换入牌），仅本人可见；未换或无换三张时为 null */
  readonly swapMemory?: { readonly direction: number; readonly given: readonly number[]; readonly received: readonly number[] } | null;
  readonly kindTotal: number;
  readonly phase: Phase;
  readonly wallRemaining: number;
  readonly players: readonly SnapshotPlayer[];
  readonly ledger: { readonly txs: readonly Tx[]; readonly balance: readonly number[] };
  readonly pending: PendingSnapshot | null;
  readonly anyClaim: boolean;
  readonly firstTurnDone: boolean;
  readonly lastGang: { readonly seat: number; readonly entries: readonly GangIncome[] } | null;
  readonly perspective: number;
  /** 换三张阶段尚未表态的座位 */
  readonly awaitingSwap: readonly number[];
  /** 定缺阶段尚未表态的座位 */
  readonly awaitingDingque: readonly number[];
}

interface GameInternals {
  cfg: RuleConfig;
  kindTotal: number;
  seed: number;
  dealer: number;
  swapDirection: number;
  ledger: Ledger;
  players: PlayerState[];
  events: GameEvent[];
  actionLog: Action[];
  wall: number[];
  phase: Phase;
  pending: Pending | null;
  rng: () => number;
  swapPicks: Map<number, number[]>;
  swapMemory: ({ direction: number; given: number[]; received: number[] } | null)[] | null;
  dingquePicks: Map<number, number>;
  anyClaim: boolean;
  firstTurnDone: boolean;
  lastGang: { seat: number; entries: GangIncome[] } | null;
}

export class Game {
  readonly cfg: RuleConfig;
  readonly kindTotal: number;
  readonly seed: number;
  dealer: number;
  readonly swapDirection: number;
  readonly ledger = new Ledger(4);
  readonly players: PlayerState[];
  readonly events: GameEvent[] = [];
  readonly actionLog: Action[] = [];
  wall: number[] = [];
  phase: Phase;
  pending: Pending | null = null;
  private readonly rng: () => number;
  private readonly swapPicks = new Map<number, number[]>();
  /** 每座位自己的换出/换入牌记忆（换三张完成后记录；快照只暴露视角座位那一条） */
  private swapMemory: ({ direction: number; given: number[]; received: number[] } | null)[] | null = null;
  private readonly dingquePicks = new Map<number, number>();
  private anyClaim = false;
  private firstTurnDone = false;
  private lastGang: { seat: number; entries: GangIncome[] } | null = null;

  constructor(cfg: RuleConfig, seed: number, opts: GameOptions = {}) {
    this.cfg = cfg;
    this.seed = seed;
    this.kindTotal = kindTotal(cfg.suits);
    // 元信息（庄位/换三张方向）与发牌使用独立随机流：
    // 同一 seed 下，无论是否显式指定 opts，发牌结果都完全一致（牌谱可重放）
    const meta = mulberry32(hashSeed(seed, 0xa11ce));
    const rndDealer = Math.floor(meta() * 4);
    const rndDirection = Math.floor(meta() * 3);
    this.dealer = opts.dealer ?? rndDealer;
    this.swapDirection = opts.swapDirection ?? rndDirection;
    this.rng = mulberry32(hashSeed(seed, 0xdeaf));
    this.players = [0, 1, 2, 3].map((seat) => ({
      seat,
      hand: [],
      melds: [],
      discards: [],
      dingque: -1,
      won: false,
      win: null,
      hasDrawn: false,
      gangIncome: [],
    }));
    this.deal();
    this.phase = cfg.swapThree ? 'swap' : cfg.dingque ? 'dingque' : 'play';
    if (this.phase === 'play') this.startTurn(this.dealer, false);
  }

  private deal(): void {
    const deck = shuffle(buildDeck(this.cfg.suits), this.rng);
    for (let i = 0; i < 13; i += 1) {
      for (const seat of seatsFrom(this.dealer)) this.players[seat].hand.push(deck.shift()!);
    }
    this.players[this.dealer].hand.push(deck.shift()!);
    for (const p of this.players) sortHand(p.hand);
    this.wall = deck;
    this.events.push({
      t: 'deal',
      dealer: this.dealer,
      hands: this.players.map((p) => p.hand.slice()),
      wall: this.wall.length,
    });
  }

  get activeSeats(): number[] {
    return this.players.filter((p) => !p.won).map((p) => p.seat);
  }

  winnerCount(): number {
    return this.players.filter((p) => p.won).length;
  }

  handCounts(seat: number): number[] {
    return countsOfInstances(this.players[seat].hand, this.kindTotal);
  }

  /** 当前所有合法动作（回合内或待响应声明） */
  legalActions(): Action[] {
    if (this.phase === 'swap') {
      const out: Action[] = [];
      for (const p of this.players) {
        if (this.swapPicks.has(p.seat)) continue;
        for (const tiles of this.legalSwapSets(p.seat)) out.push({ type: 'swap', seat: p.seat, tiles });
      }
      return out;
    }
    if (this.phase === 'dingque') {
      const out: Action[] = [];
      for (const p of this.players) {
        if (this.dingquePicks.has(p.seat)) continue;
        for (let s = 0; s < this.cfg.suits.length; s += 1) out.push({ type: 'dingque', seat: p.seat, suit: s });
      }
      return out;
    }
    const p = this.pending;
    if (!p) return [];
    if (p.kind === 'turn') return this.turnActions(p);
    const out: Action[] = [];
    for (const [seat, acts] of p.options) {
      if (!p.responses.has(seat)) out.push(...acts);
    }
    return out;
  }

  /** 当前需要行动的座位 */
  actingSeats(): number[] {
    if (this.phase === 'swap') return this.players.filter((p) => !this.swapPicks.has(p.seat)).map((p) => p.seat);
    if (this.phase === 'dingque') {
      return this.players.filter((p) => !this.dingquePicks.has(p.seat)).map((p) => p.seat);
    }
    const p = this.pending;
    if (!p) return [];
    if (p.kind === 'turn') return [p.seat];
    return [...p.options.keys()].filter((s) => !p.responses.has(s));
  }

  legalActionsFor(seat: number): Action[] {
    if (this.phase === 'swap' || this.phase === 'dingque') {
      return this.legalActions().filter((a) => a.seat === seat);
    }
    const p = this.pending;
    if (!p) return [];
    if (p.kind === 'turn') return p.seat === seat ? this.turnActions(p) : [];
    const acts = p.options.get(seat);
    if (!acts || p.responses.has(seat)) return [];
    return acts.slice();
  }

  /** 回合内（出牌/自摸/开杠）的全部合法动作 */
  private turnActions(p: TurnPending): Action[] {
    const pl = this.players[p.seat];
    const acts: Action[] = [];
    // 自摸必须基于摸牌（或庄家起手 14 张）；开杠在自己的回合内始终允许（含碰后补杠）
    if ((p.drawn !== null || p.isFirstTurn) && this.canZimo(p.seat)) {
      acts.push({ type: 'zimo', seat: p.seat });
    }
    if (this.wall.length >= 1) {
      const counts = this.handCounts(p.seat);
      for (let k = 0; k < counts.length; k += 1) {
        if (counts[k] === 4 && !this.isDingqueKind(p.seat, k)) {
          acts.push({ type: 'an_gang', seat: p.seat, kind: k });
        }
      }
      for (const m of pl.melds) {
        if (m.type === 'pong' && counts[m.kind] >= 1 && !this.isDingqueKind(p.seat, m.kind)) {
          acts.push({ type: 'bu_gang', seat: p.seat, kind: m.kind });
        }
      }
    }
    const seen = new Set<number>();
    for (const t of pl.hand) {
      const k = kindOfInstance(t);
      if (seen.has(k)) continue;
      seen.add(k);
      acts.push({ type: 'discard', seat: p.seat, tile: t });
    }
    return acts;
  }

  /** 换三张的全部合法组合（同花色 3 张） */
  legalSwapSets(seat: number): number[][] {
    const hand = this.players[seat].hand;
    const bySuit = new Map<number, number[]>();
    for (const t of hand) {
      const s = suitOf(kindOfInstance(t));
      const list = bySuit.get(s);
      if (list) list.push(t);
      else bySuit.set(s, [t]);
    }
    const out: number[][] = [];
    for (const list of bySuit.values()) {
      for (let i = 0; i < list.length; i += 1) {
        for (let j = i + 1; j < list.length; j += 1) {
          for (let k = j + 1; k < list.length; k += 1) out.push([list[i], list[j], list[k]]);
        }
      }
    }
    return out;
  }

  apply(action: Action): void {
    if (this.phase === 'ended') throw new Error('牌局已结束');
    this.assertLegal(action);
    this.actionLog.push(action);
    switch (action.type) {
      case 'swap':
        this.doSwap(action.seat, action.tiles);
        break;
      case 'dingque':
        this.doDingque(action.seat, action.suit);
        break;
      case 'discard':
        this.doDiscard(action.seat, action.tile);
        break;
      case 'zimo':
        this.doZimo(action.seat);
        break;
      case 'an_gang':
        this.doAnGang(action.seat, action.kind);
        break;
      case 'bu_gang':
        this.doBuGang(action.seat, action.kind);
        break;
      case 'pong':
      case 'ming_gang':
      case 'ron':
      case 'pass':
        this.recordResponse(action);
        break;
    }
  }

  private assertLegal(action: Action): void {
    if (this.phase === 'swap') {
      if (action.type !== 'swap' || this.swapPicks.has(action.seat)) {
        throw new Error(`非法动作: ${JSON.stringify(action)}`);
      }
      return;
    }
    if (this.phase === 'dingque') {
      if (
        action.type !== 'dingque' ||
        this.dingquePicks.has(action.seat) ||
        action.suit < 0 ||
        action.suit >= this.cfg.suits.length
      ) {
        throw new Error(`非法动作: ${JSON.stringify(action)}`);
      }
      return;
    }
    const legal = this.legalActions();
    const ok = legal.some((a) => actionMatches(a, action));
    if (!ok) throw new Error(`非法动作: ${JSON.stringify(action)}`);
  }

  // ---------- 换三张 / 定缺 ----------

  private doSwap(seat: number, tiles: number[]): void {
    const pl = this.players[seat];
    if (tiles.length !== 3 || new Set(tiles).size !== 3) throw new Error('换三张必须选 3 张不同的牌');
    const suits = new Set(tiles.map((t) => suitOf(kindOfInstance(t))));
    if (suits.size !== 1) throw new Error('换三张必须是同一花色');
    for (const t of tiles) if (!pl.hand.includes(t)) throw new Error('换出的牌不在手牌中');
    this.swapPicks.set(seat, tiles.slice());
    if (this.swapPicks.size < 4) return;

    const picks = [0, 1, 2, 3].map((s) => this.swapPicks.get(s)!);
    const received: number[][] = [[], [], [], []];
    for (const from of [0, 1, 2, 3]) {
      const to =
        this.swapDirection === 0 ? (from + 1) % 4 : this.swapDirection === 1 ? (from + 3) % 4 : (from + 2) % 4;
      const plFrom = this.players[from];
      for (const t of picks[from]) {
        plFrom.hand.splice(plFrom.hand.indexOf(t), 1);
        received[to].push(t);
      }
    }
    for (const s of [0, 1, 2, 3]) {
      this.players[s].hand.push(...received[s]);
      sortHand(this.players[s].hand);
    }
    this.events.push({ t: 'swap', direction: this.swapDirection, picks, received });
    this.swapMemory = [0, 1, 2, 3].map((s) => ({
      direction: this.swapDirection,
      given: picks[s].slice(),
      received: received[s].slice(),
    }));
    this.phase = this.cfg.dingque ? 'dingque' : 'play';
    if (this.phase === 'play') this.startTurn(this.dealer, false);
  }

  private doDingque(seat: number, suit: number): void {
    this.dingquePicks.set(seat, suit);
    this.players[seat].dingque = suit;
    if (this.dingquePicks.size < 4) return;
    this.events.push({ t: 'dingque', suits: [0, 1, 2, 3].map((s) => this.players[s].dingque) });
    this.phase = 'play';
    this.startTurn(this.dealer, false);
  }

  // ---------- 回合推进 ----------

  private startTurn(seat: number, afterGang: boolean): void {
    this.lastGang = afterGang ? this.lastGang : null;
    if (seat === this.dealer && !this.firstTurnDone) {
      this.firstTurnDone = true;
      this.pending = { kind: 'turn', seat, drawn: null, afterGang: false, isFirstTurn: true, firstDraw: false };
      return;
    }
    if (this.wall.length === 0) {
      this.endRound('wall');
      return;
    }
    const pl = this.players[seat];
    const firstDraw = !pl.hasDrawn;
    const tile = this.wall.shift()!;
    pl.hand.push(tile);
    pinDrawn(pl.hand, tile);
    pl.hasDrawn = true;
    this.events.push({ t: 'draw', seat, tile, replacement: afterGang });
    this.pending = { kind: 'turn', seat, drawn: tile, afterGang, isFirstTurn: false, firstDraw };
  }

  private drawReplacement(seat: number): void {
    if (this.wall.length === 0) {
      this.endRound('wall');
      return;
    }
    const pl = this.players[seat];
    const tile = this.wall.pop()!;
    pl.hand.push(tile);
    pinDrawn(pl.hand, tile);
    pl.hasDrawn = true;
    this.events.push({ t: 'draw', seat, tile, replacement: true });
    this.pending = { kind: 'turn', seat, drawn: tile, afterGang: true, isFirstTurn: false, firstDraw: false };
  }

  private advanceAfter(seat: number): void {
    for (const s of ccwOrder(seat)) {
      if (!this.players[s].won) {
        this.startTurn(s, false);
        return;
      }
    }
    this.endRound('winners');
  }

  // ---------- 胡牌判定 ----------

  private violatesDingque(seat: number, extraTile: number | null): boolean {
    if (!this.cfg.dingque) return false;
    const pl = this.players[seat];
    if (pl.dingque < 0) return false;
    if (pl.hand.some((t) => suitOf(kindOfInstance(t)) === pl.dingque)) return true;
    return extraTile !== null && suitOf(kindOfInstance(extraTile)) === pl.dingque;
  }

  /** 缺门牌不可碰/杠 */
  private isDingqueKind(seat: number, kind: number): boolean {
    if (!this.cfg.dingque) return false;
    const dq = this.players[seat].dingque;
    return dq >= 0 && suitOf(kind) === dq;
  }

  canZimo(seat: number): boolean {
    const p = this.pending;
    if (!p || p.kind !== 'turn' || p.seat !== seat) return false;
    if (!(p.drawn !== null || p.isFirstTurn)) return false;
    if (this.violatesDingque(seat, null)) return false;
    return isWinning(this.handCounts(seat), this.players[seat].melds.length);
  }

  canRon(seat: number, tile: number): boolean {
    const pl = this.players[seat];
    if (pl.won) return false;
    if (this.violatesDingque(seat, tile)) return false;
    const counts = this.handCounts(seat);
    counts[kindOfInstance(tile)] += 1;
    return isWinning(counts, pl.melds.length);
  }

  // ---------- 出牌 / 声明 ----------

  private doDiscard(seat: number, tile: number): void {
    const pl = this.players[seat];
    const idx = pl.hand.indexOf(tile);
    if (idx < 0) {
      const alt = pl.hand.findIndex((t) => kindOfInstance(t) === kindOfInstance(tile));
      if (alt < 0) throw new Error('打出的牌不在手牌中');
      pl.hand.splice(alt, 1);
    } else {
      pl.hand.splice(idx, 1);
    }
    pl.discards.push(tile);
    const afterGang = this.pending !== null && this.pending.kind === 'turn' && this.pending.afterGang;
    this.events.push({ t: 'discard', seat, tile });

    const options = new Map<number, Action[]>();
    for (const s of ccwOrder(seat)) {
      const other = this.players[s];
      if (other.won) continue;
      const acts: Action[] = [];
      if (this.canRon(s, tile)) acts.push({ type: 'ron', seat: s });
      const have = this.handCounts(s)[kindOfInstance(tile)];
      if (!this.isDingqueKind(s, kindOfInstance(tile))) {
        if (have >= 2) acts.push({ type: 'pong', seat: s });
        if (have >= 3 && this.wall.length >= 1) acts.push({ type: 'ming_gang', seat: s });
      }
      if (acts.length > 0) {
        acts.push({ type: 'pass', seat: s });
        options.set(s, acts);
      }
    }
    if (options.size === 0) {
      this.pending = null;
      this.advanceAfter(seat);
      return;
    }
    this.pending = { kind: 'claims', from: seat, tile, afterGang, options, responses: new Map() };
  }

  private recordResponse(action: Action): void {
    const p = this.pending;
    if (!p || (p.kind !== 'claims' && p.kind !== 'qiang')) throw new Error('当前没有待响应的声明');
    p.responses.set(action.seat, action);
    if (p.responses.size < p.options.size) return;
    if (p.kind === 'claims') this.resolveClaims(p);
    else this.resolveQiang(p);
  }

  private resolveClaims(p: ClaimPending): void {
    const rons: number[] = [];
    let claimer: { seat: number; type: 'pong' | 'ming_gang' } | null = null;
    for (const seat of ccwOrder(p.from)) {
      const act = p.responses.get(seat);
      if (!act) continue;
      if (act.type === 'ron') rons.push(seat);
      else if (act.type === 'pong' || act.type === 'ming_gang') claimer = { seat, type: act.type };
    }
    this.pending = null;

    if (rons.length > 0) {
      const winners = this.cfg.allowMultiRon ? rons : [rons[0]];
      for (const w of winners) this.settleRon(w, p.from, p.tile, { gangShangPao: p.afterGang });
      if (this.winnerCount() >= this.cfg.maxWinners) {
        this.endRound('winners');
        return;
      }
      this.advanceAfter(winners[winners.length - 1]);
      return;
    }
    if (claimer) {
      if (claimer.type === 'pong') this.execPong(claimer.seat, p.from, p.tile);
      else this.execMingGang(claimer.seat, p.from, p.tile);
      return;
    }
    this.advanceAfter(p.from);
  }

  private resolveQiang(p: QiangPending): void {
    const rons: number[] = [];
    for (const seat of ccwOrder(p.seat)) {
      const act = p.responses.get(seat);
      if (act && act.type === 'ron') rons.push(seat);
    }
    this.pending = null;
    if (rons.length === 0) {
      this.completeBuGang(p.seat, p.tile);
      return;
    }
    const winners = this.cfg.allowMultiRon ? rons : [rons[0]];
    for (const w of winners) this.settleRon(w, p.seat, p.tile, { qiangGang: true });
    // 被抢的补杠牌（doBuGang 时已从手牌移除）归入杠牌方弃牌河，保持牌张守恒
    this.players[p.seat].discards.push(p.tile);
    if (this.winnerCount() >= this.cfg.maxWinners) {
      this.endRound('winners');
      return;
    }
    this.advanceAfter(winners[winners.length - 1]);
  }

  private execPong(seat: number, from: number, tile: number): void {
    const pl = this.players[seat];
    const kind = kindOfInstance(tile);
    const taken: number[] = [];
    for (let i = pl.hand.length - 1; i >= 0 && taken.length < 2; i -= 1) {
      if (kindOfInstance(pl.hand[i]) === kind) {
        taken.push(pl.hand[i]);
        pl.hand.splice(i, 1);
      }
    }
    pl.melds.push({ type: 'pong', kind, tiles: [...taken, tile] });
    this.removeFromDiscards(from, tile);
    this.anyClaim = true;
    this.events.push({ t: 'pong', seat, from, tile });
    this.pending = { kind: 'turn', seat, drawn: null, afterGang: false, isFirstTurn: false, firstDraw: false };
  }

  private execMingGang(seat: number, from: number, tile: number): void {
    const pl = this.players[seat];
    const kind = kindOfInstance(tile);
    const taken: number[] = [];
    for (let i = pl.hand.length - 1; i >= 0 && taken.length < 3; i -= 1) {
      if (kindOfInstance(pl.hand[i]) === kind) {
        taken.push(pl.hand[i]);
        pl.hand.splice(i, 1);
      }
    }
    pl.melds.push({ type: 'ming_gang', kind, tiles: [...taken, tile] });
    this.removeFromDiscards(from, tile);
    this.anyClaim = true;
    this.events.push({ t: 'ming_gang', seat, from, tile });
    const entries = this.collectGang(seat, 'gang_zhigang', [from], 2);
    this.lastGang = { seat, entries };
    this.drawReplacement(seat);
  }

  private doAnGang(seat: number, kind: number): void {
    const pl = this.players[seat];
    const tiles: number[] = [];
    for (let i = pl.hand.length - 1; i >= 0; i -= 1) {
      if (kindOfInstance(pl.hand[i]) === kind) {
        tiles.push(pl.hand[i]);
        pl.hand.splice(i, 1);
      }
    }
    pl.melds.push({ type: 'an_gang', kind, tiles });
    this.anyClaim = true;
    this.events.push({ t: 'an_gang', seat, kind });
    const others = this.activeSeats.filter((s) => s !== seat);
    const entries = this.collectGang(seat, 'gang_angang', others, 2);
    this.lastGang = { seat, entries };
    this.drawReplacement(seat);
  }

  private doBuGang(seat: number, kind: number): void {
    const pl = this.players[seat];
    const idx = pl.hand.findIndex((t) => kindOfInstance(t) === kind);
    if (idx < 0) throw new Error('补杠的牌不在手牌中');
    const tile = pl.hand[idx];
    pl.hand.splice(idx, 1);

    const options = new Map<number, Action[]>();
    for (const s of ccwOrder(seat)) {
      if (this.players[s].won) continue;
      if (this.canRon(s, tile)) {
        options.set(s, [
          { type: 'ron', seat: s },
          { type: 'pass', seat: s },
        ]);
      }
    }
    if (options.size === 0) {
      this.completeBuGang(seat, tile);
      return;
    }
    this.pending = { kind: 'qiang', seat, tile, options, responses: new Map() };
  }

  private completeBuGang(seat: number, tile: number): void {
    const pl = this.players[seat];
    const kind = kindOfInstance(tile);
    const meld = pl.melds.find((m) => m.type === 'pong' && m.kind === kind);
    if (!meld) throw new Error('补杠缺少对应的碰');
    pl.melds[pl.melds.indexOf(meld)] = { type: 'bu_gang', kind, tiles: [...meld.tiles, tile] };
    this.anyClaim = true;
    this.events.push({ t: 'bu_gang', seat, kind });
    const others = this.activeSeats.filter((s) => s !== seat);
    const entries = this.collectGang(seat, 'gang_bugang', others, 1);
    this.lastGang = { seat, entries };
    this.drawReplacement(seat);
  }

  /** 刮风下雨即时结算：payers 各付 multiple 倍底分 */
  private collectGang(seat: number, kind: TxKind, payers: number[], multiple: number): GangIncome[] {
    const entries: GangIncome[] = [];
    const amount = this.cfg.baseScore * multiple;
    for (const from of payers) {
      if (this.players[from].won) continue;
      this.ledger.pay(from, seat, amount, kind);
      const entry: GangIncome = { from, amount, kind, transferred: false };
      this.players[seat].gangIncome.push(entry);
      entries.push(entry);
    }
    return entries;
  }

  private removeFromDiscards(seat: number, tile: number): void {
    const list = this.players[seat].discards;
    const idx = list.lastIndexOf(tile);
    if (idx >= 0) list.splice(idx, 1);
  }

  private doZimo(seat: number): void {
    const p = this.pending;
    if (!p || p.kind !== 'turn' || p.seat !== seat) throw new Error('当前不能自摸');
    const pl = this.players[seat];
    const tianHu = p.isFirstTurn && p.drawn === null;
    const diHu = p.firstDraw && !this.anyClaim && seat !== this.dealer;
    const haiDi = p.drawn !== null && !p.afterGang && this.wall.length === 0;
    const flags: string[] = [];
    if (tianHu) flags.push('天胡');
    if (diHu) flags.push('地胡');
    if (p.afterGang) flags.push('杠上开花');
    if (haiDi) flags.push('海底捞月');

    const fan = evaluateWin({
      cfg: this.cfg,
      counts: this.handCounts(seat),
      melds: pl.melds,
      winKind: p.drawn === null ? -1 : kindOfInstance(p.drawn),
      zimo: true,
      tianHu,
      diHu,
      gangShangKaiHua: p.afterGang,
      haiDi,
    });
    if (!fan) throw new Error('牌型不成立');
    const amount = winAmount(this.cfg, fan, true);
    let paid = 0;
    for (const s of this.activeSeats) {
      if (s === seat) continue;
      this.ledger.pay(s, seat, amount, 'zimo');
      paid += amount;
    }
    pl.won = true;
    pl.win = {
      seat,
      zimo: true,
      from: -1,
      tile: p.drawn ?? pl.hand[pl.hand.length - 1],
      fan,
      amount,
      paid,
      flags,
    };
    this.events.push({ t: 'hu', seat, zimo: true, from: -1, tile: pl.win.tile, fan, amount, flags });
    this.pending = null;
    if (this.winnerCount() >= this.cfg.maxWinners) {
      this.endRound('winners');
      return;
    }
    this.advanceAfter(seat);
  }

  private settleRon(
    winner: number,
    from: number,
    tile: number,
    opts: { gangShangPao?: boolean; qiangGang?: boolean },
  ): void {
    const pl = this.players[winner];
    const counts = this.handCounts(winner);
    counts[kindOfInstance(tile)] += 1;
    const flags: string[] = [];
    if (opts.gangShangPao) flags.push('杠上炮');
    if (opts.qiangGang) flags.push('抢杠胡');
    const fan = evaluateWin({
      cfg: this.cfg,
      counts,
      melds: pl.melds,
      winKind: kindOfInstance(tile),
      zimo: false,
      gangShangPao: opts.gangShangPao,
      qiangGang: opts.qiangGang,
    });
    if (!fan) throw new Error('点炮牌型不成立');
    const amount = winAmount(this.cfg, fan, false);
    this.ledger.pay(from, winner, amount, 'dianpao');
    pl.won = true;
    pl.win = { seat: winner, zimo: false, from, tile, fan, amount, paid: amount, flags };
    this.events.push({ t: 'hu', seat: winner, zimo: false, from, tile, fan, amount, flags });

    // 呼叫转移：杠后点炮，该杠所得转给胡牌方（一炮多响时归最近一家）
    if (opts.gangShangPao && this.cfg.callTransfer && this.lastGang && this.lastGang.seat === from) {
      for (const e of this.lastGang.entries) {
        if (e.transferred) continue;
        e.transferred = true;
        this.ledger.pay(from, winner, e.amount, 'transfer');
      }
      this.lastGang = null;
    }
  }

  // ---------- 荒庄结算 ----------

  /** 听牌玩家最大可能番数的倍率；未听牌返回 0 */
  maxWaitMultiplier(seat: number): number {
    const pl = this.players[seat];
    if (this.violatesDingque(seat, null)) return 0;
    const counts = this.handCounts(seat);
    let best = 0;
    for (const k of waitsOf(counts, pl.melds.length)) {
      if (this.cfg.dingque && pl.dingque >= 0 && suitOf(k) === pl.dingque) continue;
      const work = counts.slice();
      work[k] += 1;
      const fan = evaluateWin({
        cfg: this.cfg,
        counts: work,
        melds: pl.melds,
        winKind: k,
        zimo: false,
      });
      if (fan && fan.multiplier > best) best = fan.multiplier;
    }
    return best;
  }

  private settleHuangzhuang(): void {
    const cap = this.cfg.maxFan ?? 5;
    const capAmount = this.cfg.baseScore * 2 ** cap;
    const active = this.activeSeats;

    const huazhu = new Set<number>();
    if (this.cfg.dingque) {
      for (const s of active) if (this.violatesDingque(s, null)) huazhu.add(s);
    }
    for (const h of huazhu) {
      for (const s of active) {
        if (huazhu.has(s)) continue;
        this.ledger.pay(h, s, capAmount, 'huazhu');
      }
    }
    if (huazhu.size > 0) this.events.push({ t: 'huazhu', seats: [...huazhu] });

    const tenpai = new Map<number, number>();
    for (const s of active) {
      if (huazhu.has(s)) continue;
      const mult = this.maxWaitMultiplier(s);
      if (mult > 0) tenpai.set(s, mult);
    }
    if (tenpai.size > 0) {
      const payers: number[] = [];
      const receivers: number[] = [];
      const amounts: number[] = [];
      for (const [recv, mult] of tenpai) {
        for (const s of active) {
          if (tenpai.has(s) || huazhu.has(s)) continue;
          const amount = this.cfg.baseScore * mult;
          this.ledger.pay(s, recv, amount, 'chadajiao');
          payers.push(s);
          receivers.push(recv);
          amounts.push(amount);
        }
      }
      this.events.push({ t: 'chadajiao', payers, receivers, amounts });
    }

    const refunded: number[] = [];
    for (const s of active) {
      if (tenpai.has(s)) continue;
      const pl = this.players[s];
      let any = false;
      for (const e of pl.gangIncome) {
        if (e.transferred) continue;
        this.ledger.pay(s, e.from, e.amount, 'tuishui');
        any = true;
      }
      if (any) refunded.push(s);
    }
    if (refunded.length > 0) this.events.push({ t: 'tuishui', seats: refunded });
  }

  private endRound(reason: 'winners' | 'wall'): void {
    this.pending = null;
    if (reason === 'wall') this.settleHuangzhuang();
    this.phase = 'ended';
    this.events.push({ t: 'end', reason, balances: this.ledger.balance.slice() });
  }

  // ---------- 测试 / 复盘用的受控摆牌 ----------

  debugSetup(params: {
    hands: number[][];
    wall: number[];
    dealer?: number;
    dingque?: number[];
    melds?: MeldInfo[][];
    /** true = 庄家直接行动（起手 14 张，不摸牌） */
    firstTurn?: boolean;
  }): void {
    this.dealer = params.dealer ?? this.dealer;
    for (const p of this.players) {
      p.hand = (params.hands[p.seat] ?? []).slice();
      sortHand(p.hand);
      p.melds = (params.melds?.[p.seat] ?? []).map((m) => ({ ...m, tiles: m.tiles.slice() }));
      p.discards = [];
      p.dingque = params.dingque?.[p.seat] ?? -1;
      p.won = false;
      p.win = null;
      p.hasDrawn = false;
      p.gangIncome = [];
    }
    this.wall = params.wall.slice();
    this.phase = 'play';
    this.anyClaim = (params.melds ?? []).some((ms) => ms.length > 0);
    this.firstTurnDone = !params.firstTurn;
    this.lastGang = null;
    this.startTurn(params.dealer ?? this.dealer, false);
  }

  // ---------- AI 推演用：克隆 / 快照 / 重采样 ----------

  /**
   * 深拷贝当前牌局（推演用）。
   * keepHistory=false 时丢弃事件与动作日志；record=false 时账本只维护余额、不记流水。
   */
  clone(keepHistory = false, record = true): Game {
    const g = Object.create(Game.prototype) as unknown as GameInternals;
    g.cfg = this.cfg;
    g.kindTotal = this.kindTotal;
    g.seed = this.seed;
    g.dealer = this.dealer;
    g.swapDirection = this.swapDirection;
    g.ledger = this.ledger.clone(record);
    g.players = this.players.map((p) => ({
      seat: p.seat,
      hand: p.hand.slice(),
      melds: p.melds.map((m) => ({ type: m.type, kind: m.kind, tiles: m.tiles.slice() })),
      discards: p.discards.slice(),
      dingque: p.dingque,
      won: p.won,
      win: p.win ? { ...p.win } : null,
      hasDrawn: p.hasDrawn,
      gangIncome: p.gangIncome.map((e) => ({ ...e })),
    }));
    g.events = keepHistory ? this.events.slice() : [];
    g.actionLog = keepHistory ? this.actionLog.slice() : [];
    g.wall = this.wall.slice();
    g.phase = this.phase;
    g.pending = clonePending(this.pending);
    g.rng = mulberry32(hashSeed(this.seed, this.actionLog.length));
    g.swapPicks = new Map([...this.swapPicks].map(([seat, tiles]) => [seat, tiles.slice()]));
    g.swapMemory = this.swapMemory
      ? this.swapMemory.map((m) => (m ? { direction: m.direction, given: m.given.slice(), received: m.received.slice() } : null))
      : null;
    g.dingquePicks = new Map(this.dingquePicks);
    g.anyClaim = this.anyClaim;
    g.firstTurnDone = this.firstTurnDone;
    g.lastGang = this.lastGang
      ? { seat: this.lastGang.seat, entries: this.lastGang.entries.map((e) => ({ ...e })) }
      : null;
    return g as unknown as Game;
  }

  /** 生成公开状态快照（仅出牌阶段；他家暗牌与牌山序列不进入快照） */
  toSnapshot(seat: number): GameSnapshot {
    if (this.phase === 'ended') throw new Error('牌局已结束，无法生成快照');
    const p = this.pending;
    let pending: PendingSnapshot | null = null;
    if (p) {
      if (p.kind === 'turn') {
        pending = {
          kind: 'turn',
          seat: p.seat,
          drawn: p.drawn,
          afterGang: p.afterGang,
          isFirstTurn: p.isFirstTurn,
          firstDraw: p.firstDraw,
        };
      } else if (p.kind === 'claims') {
        pending = { kind: 'claims', from: p.from, tile: p.tile, afterGang: p.afterGang };
      } else {
        pending = { kind: 'qiang', seat: p.seat, tile: p.tile };
      }
    }
    return {
      cfg: this.cfg,
      seed: this.seed,
      dealer: this.dealer,
      swapDirection: this.swapDirection,
      swapMemory: this.swapMemory && this.swapMemory[seat]
        ? {
            direction: this.swapMemory[seat]!.direction,
            given: this.swapMemory[seat]!.given.slice(),
            received: this.swapMemory[seat]!.received.slice(),
          }
        : null,
      kindTotal: this.kindTotal,
      phase: this.phase,
      wallRemaining: this.wall.length,
      players: this.players.map((pl) => ({
        seat: pl.seat,
        hand: pl.seat === seat ? pl.hand.slice() : [],
        handSize: pl.hand.length,
        melds: pl.melds.map((m) => ({ type: m.type, kind: m.kind, tiles: m.tiles.slice() })),
        discards: pl.discards.slice(),
        dingque: pl.dingque,
        won: pl.won,
        win: pl.win ? { ...pl.win } : null,
        hasDrawn: pl.hasDrawn,
        gangIncome: pl.gangIncome.map((e) => ({ ...e })),
      })),
      ledger: { txs: this.ledger.txs.map((tx) => ({ ...tx })), balance: this.ledger.balance.slice() },
      pending,
      anyClaim: this.anyClaim,
      firstTurnDone: this.firstTurnDone,
      lastGang: this.lastGang
        ? { seat: this.lastGang.seat, entries: this.lastGang.entries.map((e) => ({ ...e })) }
        : null,
      perspective: seat,
      awaitingSwap: this.players.filter((p) => !this.swapPicks.has(p.seat)).map((p) => p.seat),
      awaitingDingque: this.players.filter((p) => !this.dingquePicks.has(p.seat)).map((p) => p.seat),
    };
  }

  /** 由快照重建牌局（他家暗牌与牌山为空，需配合 determinize 填充后才能推演） */
  static fromSnapshot(snap: GameSnapshot): Game {
    const g = Object.create(Game.prototype) as unknown as GameInternals;
    g.cfg = snap.cfg;
    g.kindTotal = snap.kindTotal;
    g.seed = snap.seed;
    g.dealer = snap.dealer;
    g.swapDirection = snap.swapDirection;
    g.ledger = new Ledger(4);
    for (const tx of snap.ledger.txs) g.ledger.txs.push({ ...tx });
    for (let i = 0; i < 4; i += 1) g.ledger.balance[i] = snap.ledger.balance[i] ?? 0;
    g.players = snap.players.map((pl) => ({
      seat: pl.seat,
      hand: pl.hand.slice(),
      melds: pl.melds.map((m) => ({ type: m.type, kind: m.kind, tiles: m.tiles.slice() })),
      discards: pl.discards.slice(),
      dingque: pl.dingque,
      won: pl.won,
      win: pl.win ? { ...pl.win } : null,
      hasDrawn: pl.hasDrawn,
      gangIncome: pl.gangIncome.map((e) => ({ ...e })),
    }));
    g.events = [];
    g.actionLog = [];
    g.wall = [];
    g.phase = snap.phase;
    const p = snap.pending;
    if (!p) g.pending = null;
    else if (p.kind === 'turn') g.pending = { ...p };
    else g.pending = { ...p, options: new Map(), responses: new Map() };
    g.rng = mulberry32(hashSeed(snap.seed, snap.ledger.txs.length));
    g.swapPicks = new Map();
    g.swapMemory = snap.swapMemory
      ? [0, 1, 2, 3].map((s) =>
          s === snap.perspective
            ? { direction: snap.swapMemory!.direction, given: [...snap.swapMemory!.given], received: [...snap.swapMemory!.received] }
            : null,
        )
      : null;
    g.dingquePicks = new Map();
    g.anyClaim = snap.anyClaim;
    g.firstTurnDone = snap.firstTurnDone;
    g.lastGang = snap.lastGang
      ? { seat: snap.lastGang.seat, entries: snap.lastGang.entries.map((e) => ({ ...e })) }
      : null;
    return g as unknown as Game;
  }

  /**
   * AI 推演专用：把采样得到的他家暗牌与牌山写入当前牌局，
   * 并按新牌面重算待响应声明（消除真实牌面带来的信息泄露）。
   */
  determinize(hands: readonly (readonly number[])[], wall: readonly number[]): void {
    for (const p of this.players) {
      p.hand = (hands[p.seat] ?? []).slice();
      sortHand(p.hand);
    }
    this.wall = wall.slice();
    this.recomputePendingOptions();
  }

  private recomputePendingOptions(): void {
    const p = this.pending;
    if (!p || p.kind === 'turn') return;
    const from = p.kind === 'claims' ? p.from : p.seat;
    const kind = kindOfInstance(p.tile);
    const options = new Map<number, Action[]>();
    for (const s of ccwOrder(from)) {
      if (this.players[s].won) continue;
      const acts: Action[] = [];
      if (this.canRon(s, p.tile)) acts.push({ type: 'ron', seat: s });
      if (p.kind === 'claims' && !this.isDingqueKind(s, kind)) {
        const have = this.handCounts(s)[kind];
        if (have >= 2) acts.push({ type: 'pong', seat: s });
        if (have >= 3 && this.wall.length >= 1) acts.push({ type: 'ming_gang', seat: s });
      }
      if (acts.length > 0) {
        acts.push({ type: 'pass', seat: s });
        options.set(s, acts);
      }
    }
    const responses = new Map<number, Action>();
    for (const [seat, act] of p.responses) {
      const acts = options.get(seat);
      if (acts && acts.some((a) => actionMatches(a, act))) responses.set(seat, act);
    }
    if (options.size === 0) {
      this.pending = null;
      if (p.kind === 'claims') this.advanceAfter(p.from);
      else this.completeBuGang(p.seat, p.tile);
      return;
    }
    this.pending = { ...p, options, responses };
  }

  /** 按种子与动作日志重放牌局（复盘/测试用） */
  static replay(cfg: RuleConfig, seed: number, opts: GameOptions, actions: readonly Action[]): Game {
    const g = new Game(cfg, seed, opts);
    for (const action of actions) g.apply(action);
    return g;
  }
}
