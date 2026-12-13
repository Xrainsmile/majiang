import { Game, type Action } from '../engine/game';
import { SICHUAN_72, SICHUAN_108, type RuleConfig } from '../engine/rules';
import type { AILevel } from '../ai/levels';

/** 玩法标识：与 RuleConfig.id 一一对应 */
export type ModeId = 'sichuan108' | 'sichuan72';

/** 一局的结算与完整牌谱（种子 + 动作序列可完整重放） */
export interface MatchRecord {
  readonly id: string;
  readonly timestamp: number;
  readonly modeId: ModeId;
  readonly modeName: string;
  readonly level: AILevel;
  readonly seed: number;
  readonly dealer: number;
  readonly swapDirection: number;
  /** 玩家（座位 0）本局盈亏 */
  readonly delta: number;
  readonly won: boolean;
  readonly zimo: boolean;
  readonly fan: number;
  readonly fanItems: readonly string[];
  /** 四家本局净和 */
  readonly balances: readonly number[];
  readonly actionLog: readonly Action[];
  readonly stepsCount: number;
}

export interface ModeStats {
  readonly games: number;
  readonly wins: number;
  readonly winRate: number;
  readonly totalDelta: number;
  readonly avgDelta: number;
  readonly maxFan: number;
  readonly zimoCount: number;
}

export interface OverallStats {
  readonly total: ModeStats;
  readonly byMode: Record<ModeId, ModeStats>;
}

/** 累计战绩（与 GameController 的 localStorage 口径一致） */
export interface Profile {
  readonly beans: number;
  readonly games: number;
  readonly wins: number;
}

const DB_NAME = 'sichuan-mahjong-db';
const DB_VERSION = 1;
const MATCHES_STORE = 'matches';
const META_STORE = 'meta';
const BY_TIME_INDEX = 'by_time';
const PROFILE_META_KEY = 'profile';
const MAX_MATCHES = 200;
const LS_MATCHES_KEY = 'sichuan-mahjong:matches:v1';
const LS_PROFILE_KEY = 'sichuan-mahjong:profile:v1';
const START_BEANS = 10_000;

const MODES: Readonly<Record<ModeId, RuleConfig>> = {
  sichuan108: SICHUAN_108,
  sichuan72: SICHUAN_72,
};

// ---------- 牌谱 ----------

let idSeq = 0;

function newId(timestamp: number): string {
  idSeq += 1;
  return `m${timestamp.toString(36)}-${idSeq.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function cloneAction(action: Action): Action {
  return action.type === 'swap' ? { ...action, tiles: action.tiles.slice() } : { ...action };
}

/** 深拷贝：与牌局、与其他记录彻底解耦 */
function cloneRecord(record: MatchRecord): MatchRecord {
  return {
    ...record,
    fanItems: record.fanItems.slice(),
    balances: record.balances.slice(),
    actionLog: record.actionLog.map(cloneAction),
  };
}

function modeIdOf(cfg: RuleConfig): ModeId {
  if (cfg.id === 'sichuan108' || cfg.id === 'sichuan72') return cfg.id;
  throw new Error(`未知玩法，无法记账: ${cfg.id}`);
}

/** 由已结束的牌局生成账本记录（含可重放的完整牌谱） */
export function recordFromGame(game: Game, level: AILevel): MatchRecord {
  const me = game.players[0];
  const win = me.win;
  const timestamp = Date.now();
  return {
    id: newId(timestamp),
    timestamp,
    modeId: modeIdOf(game.cfg),
    modeName: game.cfg.name,
    level,
    seed: game.seed,
    dealer: game.dealer,
    swapDirection: game.swapDirection,
    delta: game.ledger.balance[0] ?? 0,
    won: me.won,
    zimo: win?.zimo ?? false,
    fan: win?.fan.fan ?? 0,
    fanItems: win ? win.fan.items.map((i) => (i.fan > 0 ? `${i.name} ${i.fan}番` : i.name)) : [],
    balances: game.ledger.balance.slice(),
    actionLog: game.actionLog.map(cloneAction),
    stepsCount: game.actionLog.length,
  };
}

/** 按牌谱重放牌局：同一种子 + 同一动作序列必然得到同一牌局 */
export function replayMatch(record: MatchRecord): Game {
  const cfg = MODES[record.modeId];
  if (!cfg) throw new Error(`未知玩法，无法重放: ${String(record.modeId)}`);
  const game = new Game(cfg, record.seed, { dealer: record.dealer, swapDirection: record.swapDirection });
  for (const action of record.actionLog) game.apply(action);
  return game;
}

// ---------- 存储后端：IndexedDB，失败时降级为内存 + localStorage ----------

interface Backend {
  readonly kind: 'indexeddb' | 'memory';
  allMatches(): Promise<MatchRecord[]>;
  putMatch(record: MatchRecord): Promise<void>;
  deleteMatches(ids: readonly string[]): Promise<void>;
  clearMatches(): Promise<void>;
  getMeta<T>(key: string): Promise<T | undefined>;
  setMeta(key: string, value: unknown): Promise<void>;
}

function localStore(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // 隐私模式等场景下访问 localStorage 本身就会抛错
  }
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB 请求失败'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB 事务失败'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB 事务中止'));
  });
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(MATCHES_STORE)) {
        const store = db.createObjectStore(MATCHES_STORE, { keyPath: 'id' });
        store.createIndex(BY_TIME_INDEX, 'timestamp', { unique: false });
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB 打开失败'));
    req.onblocked = () => reject(new Error('IndexedDB 打开被阻塞'));
  });
}

function idbBackend(db: IDBDatabase): Backend {
  return {
    kind: 'indexeddb',
    async allMatches() {
      const tx = db.transaction(MATCHES_STORE, 'readonly');
      return request<MatchRecord[]>(tx.objectStore(MATCHES_STORE).getAll());
    },
    async putMatch(record) {
      const tx = db.transaction(MATCHES_STORE, 'readwrite');
      tx.objectStore(MATCHES_STORE).put(record);
      await txDone(tx);
    },
    async deleteMatches(ids) {
      const tx = db.transaction(MATCHES_STORE, 'readwrite');
      const store = tx.objectStore(MATCHES_STORE);
      for (const id of ids) store.delete(id);
      await txDone(tx);
    },
    async clearMatches() {
      const tx = db.transaction(MATCHES_STORE, 'readwrite');
      tx.objectStore(MATCHES_STORE).clear();
      await txDone(tx);
    },
    async getMeta<T>(key: string) {
      const tx = db.transaction(META_STORE, 'readonly');
      const rec = await request<{ key: string; value: T } | undefined>(tx.objectStore(META_STORE).get(key));
      return rec?.value;
    },
    async setMeta(key, value) {
      const tx = db.transaction(META_STORE, 'readwrite');
      tx.objectStore(META_STORE).put({ key, value });
      await txDone(tx);
    },
  };
}

const memory = {
  loaded: false,
  matches: new Map<string, MatchRecord>(),
  meta: new Map<string, unknown>(),
};

function persistMatches(): void {
  const ls = localStore();
  if (!ls) return;
  try {
    ls.setItem(LS_MATCHES_KEY, JSON.stringify([...memory.matches.values()]));
  } catch {
    // 配额不足或写入被禁：保留内存副本即可
  }
}

/** 首次使用时从 localStorage 恢复（Node 单测、隐私模式等无 IndexedDB 的环境） */
function hydrate(): void {
  if (memory.loaded) return;
  memory.loaded = true;
  const ls = localStore();
  if (!ls) return;
  try {
    const raw = ls.getItem(LS_MATCHES_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!Array.isArray(parsed)) return;
    for (const item of parsed as MatchRecord[]) {
      if (item && typeof item.id === 'string') memory.matches.set(item.id, item);
    }
  } catch {
    // 损坏的本地副本直接忽略
  }
}

const memoryBackend: Backend = {
  kind: 'memory',
  async allMatches() {
    hydrate();
    return [...memory.matches.values()].map(cloneRecord);
  },
  async putMatch(record) {
    hydrate();
    memory.matches.set(record.id, cloneRecord(record));
    persistMatches();
  },
  async deleteMatches(ids) {
    hydrate();
    for (const id of ids) memory.matches.delete(id);
    persistMatches();
  },
  async clearMatches() {
    hydrate();
    memory.matches.clear();
    persistMatches();
  },
  async getMeta<T>(key: string) {
    return memory.meta.get(key) as T | undefined;
  },
  async setMeta(key, value) {
    memory.meta.set(key, value);
  },
};

let backendPromise: Promise<Backend> | null = null;

async function createBackend(): Promise<Backend> {
  if (typeof indexedDB === 'undefined') return memoryBackend;
  try {
    const db = await openDatabase();
    db.onversionchange = () => {
      db.close();
      backendPromise = null; // 下次操作重新打开
    };
    return idbBackend(db);
  } catch {
    return memoryBackend;
  }
}

function getBackend(): Promise<Backend> {
  if (!backendPromise) backendPromise = createBackend();
  return backendPromise;
}

/** IndexedDB 运行期失败（隐私模式、配额、连接被关）时无缝降级到内存 + localStorage */
async function withBackend<T>(op: (backend: Backend) => Promise<T>): Promise<T> {
  const backend = await getBackend();
  try {
    return await op(backend);
  } catch (err) {
    if (backend.kind !== 'indexeddb') throw err;
    backendPromise = Promise.resolve(memoryBackend);
    return op(memoryBackend);
  }
}

function byNewest(a: MatchRecord, b: MatchRecord): number {
  if (a.timestamp !== b.timestamp) return b.timestamp - a.timestamp;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// ---------- 对外接口 ----------

/** 保存一局牌谱，只保留最近 MAX_MATCHES 条 */
export async function saveMatch(record: MatchRecord): Promise<void> {
  await withBackend(async (backend) => {
    await backend.putMatch(record);
    const all = (await backend.allMatches()).sort(byNewest);
    if (all.length > MAX_MATCHES) {
      await backend.deleteMatches(all.slice(MAX_MATCHES).map((m) => m.id));
    }
  });
}

/** 按时间降序返回牌谱（limit 省略时返回全部） */
export async function listMatches(limit?: number): Promise<MatchRecord[]> {
  return withBackend(async (backend) => {
    const all = (await backend.allMatches()).sort(byNewest);
    return typeof limit === 'number' && limit >= 0 ? all.slice(0, Math.floor(limit)) : all;
  });
}

function emptyStats(): ModeStats {
  return { games: 0, wins: 0, winRate: 0, totalDelta: 0, avgDelta: 0, maxFan: 0, zimoCount: 0 };
}

function summarize(records: readonly MatchRecord[]): ModeStats {
  const games = records.length;
  let wins = 0;
  let totalDelta = 0;
  let maxFan = 0;
  let zimoCount = 0;
  for (const r of records) {
    if (r.won) wins += 1;
    totalDelta += r.delta;
    if (r.fan > maxFan) maxFan = r.fan;
    if (r.zimo) zimoCount += 1;
  }
  return {
    games,
    wins,
    winRate: games > 0 ? wins / games : 0,
    totalDelta,
    avgDelta: games > 0 ? totalDelta / games : 0,
    maxFan,
    zimoCount,
  };
}

/** 战绩汇总：总体 + 分玩法 */
export async function getStats(): Promise<OverallStats> {
  const all = await listMatches();
  return {
    total: summarize(all),
    byMode: {
      sichuan108: summarize(all.filter((r) => r.modeId === 'sichuan108')),
      sichuan72: summarize(all.filter((r) => r.modeId === 'sichuan72')),
    },
  };
}

export async function clearMatches(): Promise<void> {
  await withBackend((backend) => backend.clearMatches());
}

function isNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isProfile(v: unknown): v is Profile {
  if (typeof v !== 'object' || v === null) return false;
  const p = v as Record<string, unknown>;
  return isNumber(p.beans) && isNumber(p.games) && isNumber(p.wins);
}

function readLocalProfile(): Profile | null {
  const ls = localStore();
  if (!ls) return null;
  try {
    const raw = ls.getItem(LS_PROFILE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return isProfile(parsed) ? { beans: parsed.beans, games: parsed.games, wins: parsed.wins } : null;
  } catch {
    return null;
  }
}

function writeLocalProfile(p: Profile): void {
  const ls = localStore();
  if (!ls) return;
  try {
    ls.setItem(LS_PROFILE_KEY, JSON.stringify(p));
  } catch {
    // 忽略写入失败
  }
}

let sessionProfile: Profile | undefined;

export function loadProfile(): Profile {
  return { ...(sessionProfile ?? readLocalProfile() ?? { beans: START_BEANS, games: 0, wins: 0 }) };
}

/** 同局数优先保留本次会话的补豆结果。 */
export async function loadProfileAsync(): Promise<Profile> {
  const fromMeta = await withBackend((backend) => backend.getMeta<unknown>(PROFILE_META_KEY)).catch(() => undefined);
  const meta = isProfile(fromMeta) ? fromMeta : null;
  const local = sessionProfile ?? readLocalProfile();
  if (meta && (!local || meta.games > local.games)) {
    sessionProfile = { beans: meta.beans, games: meta.games, wins: meta.wins };
    writeLocalProfile(sessionProfile);
  }
  return loadProfile();
}

/** 保存累计战绩：同步写 localStorage，再写入 meta store */
export async function saveProfileAsync(p: Profile): Promise<void> {
  const value: Profile = { beans: p.beans, games: p.games, wins: p.wins };
  sessionProfile = value;
  writeLocalProfile(value);
  await withBackend((backend) => backend.setMeta(PROFILE_META_KEY, value));
}

export interface PlayerId {
  readonly id: string;
  readonly createdAt: number;
}

export const PLAYER_STORAGE_KEY = 'sichuan-mahjong:player:v1';
const PLAYER_META_KEY = 'player';

let sessionPlayer: PlayerId | null = null;

function isPlayerId(value: unknown): value is PlayerId {
  if (typeof value !== 'object' || value === null) return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === 'string' && row.id.length > 0 && typeof row.createdAt === 'number' && Number.isFinite(row.createdAt);
}

function readLocalPlayer(): PlayerId | null {
  const ls = localStore();
  if (!ls) return null;
  try {
    const raw = ls.getItem(PLAYER_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return isPlayerId(parsed) ? { id: parsed.id, createdAt: parsed.createdAt } : null;
  } catch {
    return null;
  }
}

function writeLocalPlayer(player: PlayerId): void {
  const ls = localStore();
  if (!ls) return;
  try {
    ls.setItem(PLAYER_STORAGE_KEY, JSON.stringify({ id: player.id, createdAt: player.createdAt }));
  } catch {
    // 忽略写入失败
  }
}

function newPlayerId(): PlayerId {
  const cryptoRef = globalThis.crypto;
  const id = cryptoRef && typeof cryptoRef.randomUUID === 'function'
    ? cryptoRef.randomUUID()
    : `p${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return { id, createdAt: Date.now() };
}

/** 两份都有：留 createdAt 更早的。时间相同：留 localStorage。都没有：调用 create。 */
export function pickPlayerId(meta: PlayerId | null, local: PlayerId | null, create: () => PlayerId): PlayerId {
  if (meta && local) {
    if (meta.createdAt !== local.createdAt) return meta.createdAt < local.createdAt ? meta : local;
    return local;
  }
  return meta ?? local ?? create();
}

export function shortPlayerId(id: string): string {
  return id.replace(/-/g, '').slice(-6).toUpperCase();
}

export async function loadOrCreatePlayerId(): Promise<PlayerId> {
  try {
    const fromMeta = await withBackend((backend) => backend.getMeta<unknown>(PLAYER_META_KEY)).catch(() => undefined);
    const meta = isPlayerId(fromMeta) ? { id: fromMeta.id, createdAt: fromMeta.createdAt } : null;
    const local = readLocalPlayer();
    const picked = pickPlayerId(meta, local, () => sessionPlayer ?? newPlayerId());
    writeLocalPlayer(picked);
    await withBackend((backend) => backend.setMeta(PLAYER_META_KEY, { id: picked.id, createdAt: picked.createdAt }));
    sessionPlayer = picked;
    return picked;
  } catch {
    if (!sessionPlayer) sessionPlayer = newPlayerId();
    return sessionPlayer;
  }
}
