import { Game, type Action } from '../engine/game';
import { SICHUAN_72, SICHUAN_108, type RuleConfig } from '../engine/rules';
import type { AILevel } from '../ai/levels';
import { normalizeAchievements, sameAchievements, unionAchievements } from '../player/achievements';
import { mergeDaily, normalizeDaily, sameDaily, type DailyState } from '../player/daily';
import { defaultCosmetics, mergeCosmetics, normalizeCosmetics, sameCosmetics, type CosmeticsState } from '../player/cosmetics';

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

/** 终身累计。牌谱只留最近 200 局，这里的数字不受裁剪影响。 */
export interface LifetimeStats {
  readonly games: number;
  readonly wins: number;
  readonly zimoCount: number;
  readonly totalDelta: number;
  readonly maxFan: number;
  readonly maxSingleWin: number;
  readonly currentWinStreak: number;
  readonly bestWinStreak: number;
  /** 按番型名记录终身胡牌次数，如 { '清一色': 3, '暗七对': 2 } */
  readonly fanCounts: Readonly<Record<string, number>>;
}

/** 本机角色档案。存储键仍是 sichuan-mahjong:profile:v1，旧的 { beans, games, wins } 会自动补全。 */
export interface PlayerProfile {
  readonly id: string;
  readonly name: string;
  readonly avatar: string;
  readonly beans: number;
  /** 只升不降的累计经验。旧档没有这个字段时从 0 开始。 */
  readonly xp: number;
  /** 成就 id → 解锁时间戳。旧档为空对象。 */
  readonly unlockedAchievements: Readonly<Record<string, number>>;
  readonly dailyState: DailyState;
  readonly cosmetics: CosmeticsState;
  readonly revision: number;
  readonly updatedAt: number;
  readonly lifetime: LifetimeStats;
  /** 与 lifetime.games 同步，留给旧调用点 */
  readonly games: number;
  /** 与 lifetime.wins 同步，留给旧调用点 */
  readonly wins: number;
}

export type Profile = PlayerProfile;

/** 本局相对档案基线的增量。won 表示胡了，连胜按胡牌计。 */
export interface RoundPatch {
  readonly delta: number;
  readonly won: boolean;
  readonly zimo: boolean;
  readonly fan: number;
  readonly fanNames: readonly string[];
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

const DEFAULT_PROFILE_ID = 'profile-local';
const DEFAULT_NAME = '妈妈';
const DEFAULT_AVATAR = 'tea';

function isNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isFanCounts(v: unknown): v is Record<string, number> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  return Object.values(v as Record<string, unknown>).every(isNumber);
}

function isLifetime(v: unknown): v is LifetimeStats {
  if (typeof v !== 'object' || v === null) return false;
  const row = v as Record<string, unknown>;
  return (
    isNumber(row.games) &&
    isNumber(row.wins) &&
    isNumber(row.zimoCount) &&
    isNumber(row.totalDelta) &&
    isNumber(row.maxFan) &&
    isNumber(row.maxSingleWin) &&
    isNumber(row.currentWinStreak) &&
    isNumber(row.bestWinStreak) &&
    isFanCounts(row.fanCounts)
  );
}

function emptyLifetime(): LifetimeStats {
  return {
    games: 0,
    wins: 0,
    zimoCount: 0,
    totalDelta: 0,
    maxFan: 0,
    maxSingleWin: 0,
    currentWinStreak: 0,
    bestWinStreak: 0,
    fanCounts: {},
  };
}

function defaultProfile(): PlayerProfile {
  const lifetime = emptyLifetime();
  return {
    id: DEFAULT_PROFILE_ID,
    name: DEFAULT_NAME,
    avatar: DEFAULT_AVATAR,
    beans: START_BEANS,
    xp: 0,
    unlockedAchievements: {},
    dailyState: normalizeDaily(undefined),
    cosmetics: defaultCosmetics(),
    revision: 0,
    updatedAt: 0,
    lifetime,
    games: 0,
    wins: 0,
  };
}

function cloneProfile(profile: PlayerProfile): PlayerProfile {
  return {
    ...profile,
    lifetime: { ...profile.lifetime, fanCounts: { ...profile.lifetime.fanCounts } },
    unlockedAchievements: { ...profile.unlockedAchievements },
    dailyState: { ...profile.dailyState },
    cosmetics: { ...profile.cosmetics, owned: profile.cosmetics.owned.slice() },
  };
}

/** 去掉「 2番」后缀，留下番型名 */
function fanKey(item: string): string {
  return item.replace(/ \d+番$/, '').trim();
}

function byOldest(a: MatchRecord, b: MatchRecord): number {
  if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

/**
 * 旧档只有 beans/games/wins。局数以档案和牌谱中更大的为准，不因 MAX_MATCHES 裁剪而回退。
 * 番型、连胜、累计盈亏只能从还留着的牌谱回填。
 */
function backfillLifetime(games: number, wins: number, matches: readonly MatchRecord[]): LifetimeStats {
  const chronological = matches.slice().sort(byOldest);
  let matchWins = 0;
  let zimoCount = 0;
  let totalDelta = 0;
  let maxFan = 0;
  let maxSingleWin = 0;
  let current = 0;
  let best = 0;
  const fanCounts: Record<string, number> = {};
  for (const match of chronological) {
    if (match.won) {
      matchWins += 1;
      current += 1;
      if (current > best) best = current;
      for (const item of match.fanItems) {
        const key = fanKey(item);
        if (!key) continue;
        fanCounts[key] = (fanCounts[key] ?? 0) + 1;
      }
    } else {
      current = 0;
    }
    if (match.zimo) zimoCount += 1;
    if (isNumber(match.delta)) totalDelta += match.delta;
    if (isNumber(match.fan) && match.fan > maxFan) maxFan = match.fan;
    if (isNumber(match.delta) && match.delta > maxSingleWin) maxSingleWin = match.delta;
  }
  const lifetimeGames = Math.max(0, Math.floor(games), chronological.length);
  const lifetimeWins = Math.min(lifetimeGames, Math.max(0, Math.floor(wins), matchWins));
  return {
    games: lifetimeGames,
    wins: lifetimeWins,
    zimoCount,
    totalDelta,
    maxFan,
    maxSingleWin,
    currentWinStreak: current,
    bestWinStreak: best,
    fanCounts,
  };
}

function looseRow(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const row = raw as Record<string, unknown>;
  if (!isNumber(row.beans) || !isNumber(row.games) || !isNumber(row.wins)) return null;
  return row;
}

function isFullRaw(raw: unknown): boolean {
  const row = looseRow(raw);
  return row !== null && isLifetime(row.lifetime);
}

function textOr(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function normalizeXp(value: unknown): number {
  if (!isNumber(value) || value < 0) return 0;
  return Math.floor(value);
}

function sanitizeFull(row: Record<string, unknown>): PlayerProfile {
  const lifetime = row.lifetime as LifetimeStats;
  const games = Math.max(Math.floor(row.games as number), Math.floor(lifetime.games), 0);
  const wins = Math.min(games, Math.max(Math.floor(row.wins as number), Math.floor(lifetime.wins), 0));
  return {
    id: textOr(row.id, DEFAULT_PROFILE_ID),
    name: textOr(row.name, DEFAULT_NAME),
    avatar: textOr(row.avatar, DEFAULT_AVATAR),
    beans: row.beans as number,
    xp: normalizeXp(row.xp),
    unlockedAchievements: normalizeAchievements(row.unlockedAchievements),
    dailyState: normalizeDaily(row.dailyState),
    cosmetics: normalizeCosmetics(row.cosmetics),
    revision: isNumber(row.revision) && row.revision > 0 ? Math.floor(row.revision) : 0,
    updatedAt: isNumber(row.updatedAt) && row.updatedAt > 0 ? row.updatedAt : 0,
    games,
    wins,
    lifetime: { ...lifetime, games, wins, fanCounts: { ...lifetime.fanCounts } },
  };
}

function migrateV1(row: Record<string, unknown>, matches: readonly MatchRecord[]): PlayerProfile {
  const lifetime = backfillLifetime(row.games as number, row.wins as number, matches);
  return {
    id: textOr(row.id, DEFAULT_PROFILE_ID),
    name: textOr(row.name, DEFAULT_NAME),
    avatar: textOr(row.avatar, DEFAULT_AVATAR),
    beans: row.beans as number,
    xp: normalizeXp(row.xp),
    unlockedAchievements: normalizeAchievements(row.unlockedAchievements),
    dailyState: normalizeDaily(row.dailyState),
    cosmetics: normalizeCosmetics(row.cosmetics),
    revision: isNumber(row.revision) && row.revision > 0 ? Math.floor(row.revision) : 0,
    updatedAt: isNumber(row.updatedAt) && row.updatedAt > 0 ? row.updatedAt : 0,
    games: lifetime.games,
    wins: lifetime.wins,
    lifetime,
  };
}

function coerceProfile(raw: unknown, matches: readonly MatchRecord[]): PlayerProfile | null {
  const row = looseRow(raw);
  if (!row) return null;
  return isLifetime(row.lifetime) ? sanitizeFull(row) : migrateV1(row, matches);
}

/**
 * 局数只增不减：revision 更高但局数更少的那份不能盖掉另一份。
 * 局数相同才比 revision，避免旧补豆被新写入的同局数档案盖掉。
 * 仍然相同则比 updatedAt；都一样时 tieToB 为真就留 b（同局数优先留会话里的补豆）。
 */
export function preferProfile(
  a: PlayerProfile | null,
  b: PlayerProfile | null,
  tieToB: boolean,
): PlayerProfile | null {
  if (!a) return b;
  if (!b) return a;
  if (a.games !== b.games) return a.games > b.games ? a : b;
  if (a.revision !== b.revision) return a.revision > b.revision ? a : b;
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
  return tieToB ? b : a;
}

export function pickProfileBaseline(stored: PlayerProfile, local: PlayerProfile): PlayerProfile {
  return preferProfile(stored, local, true) ?? local;
}

function sameProfile(a: PlayerProfile | null, b: PlayerProfile | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.beans !== b.beans || a.games !== b.games || a.wins !== b.wins || a.xp !== b.xp) return false;
  if (a.revision !== b.revision || a.updatedAt !== b.updatedAt) return false;
  if (a.id !== b.id || a.name !== b.name || a.avatar !== b.avatar) return false;
  if (!sameAchievements(a.unlockedAchievements, b.unlockedAchievements)) return false;
  if (!sameDaily(a.dailyState, b.dailyState)) return false;
  if (!sameCosmetics(a.cosmetics, b.cosmetics)) return false;
  const left = a.lifetime;
  const right = b.lifetime;
  if (left.games !== right.games || left.wins !== right.wins || left.zimoCount !== right.zimoCount) return false;
  if (left.totalDelta !== right.totalDelta || left.maxFan !== right.maxFan || left.maxSingleWin !== right.maxSingleWin) return false;
  if (left.currentWinStreak !== right.currentWinStreak || left.bestWinStreak !== right.bestWinStreak) return false;
  const keys = Object.keys(left.fanCounts);
  if (keys.length !== Object.keys(right.fanCounts).length) return false;
  return keys.every((key) => left.fanCounts[key] === right.fanCounts[key]);
}

function readLocalRaw(): unknown {
  const ls = localStore();
  if (!ls) return null;
  try {
    const raw = ls.getItem(LS_PROFILE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeLocalProfile(profile: PlayerProfile): void {
  const ls = localStore();
  if (!ls) return;
  try {
    ls.setItem(LS_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // 配额不足或写入被禁：内存里的档案仍在
  }
}

function removeLocalProfile(): void {
  const ls = localStore();
  if (!ls || typeof ls.removeItem !== 'function') return;
  try {
    ls.removeItem(LS_PROFILE_KEY);
  } catch {
    // 忽略
  }
}

/** 尚未从 IndexedDB 合并完成。完成前禁止把默认 10000 豆写回去。 */
let profileHydrated = false;
let sessionProfile: PlayerProfile | undefined;
let hydratePromise: Promise<PlayerProfile> | null = null;

export function isProfileHydrated(): boolean {
  return profileHydrated;
}

function syncCounters(profile: PlayerProfile): PlayerProfile {
  const games = Math.max(profile.games, profile.lifetime.games);
  const wins = Math.min(games, Math.max(profile.wins, profile.lifetime.wins));
  return {
    ...profile,
    games,
    wins,
    lifetime: { ...profile.lifetime, games, wins, fanCounts: { ...profile.lifetime.fanCounts } },
  };
}

/** 把一局增量叠到基线上。beans 最低到 0，终身盈亏仍记原始 delta。 */
export function applyRound(base: PlayerProfile, round: RoundPatch): PlayerProfile {
  const prevGames = Math.max(base.games, base.lifetime.games);
  const prevWins = Math.max(base.wins, base.lifetime.wins);
  const games = prevGames + 1;
  const wins = prevWins + (round.won ? 1 : 0);
  const currentWinStreak = round.won ? base.lifetime.currentWinStreak + 1 : 0;
  const fanCounts = { ...base.lifetime.fanCounts };
  if (round.won) {
    for (const name of round.fanNames) {
      const key = name.trim();
      if (!key) continue;
      fanCounts[key] = (fanCounts[key] ?? 0) + 1;
    }
  }
  const lifetime: LifetimeStats = {
    games,
    wins,
    zimoCount: base.lifetime.zimoCount + (round.zimo ? 1 : 0),
    totalDelta: base.lifetime.totalDelta + round.delta,
    maxFan: Math.max(base.lifetime.maxFan, round.fan),
    maxSingleWin: Math.max(base.lifetime.maxSingleWin, round.delta > 0 ? round.delta : 0),
    currentWinStreak,
    bestWinStreak: Math.max(base.lifetime.bestWinStreak, currentWinStreak),
    fanCounts,
  };
  return syncCounters({
    ...base,
    beans: Math.max(0, base.beans + round.delta),
    games,
    wins,
    lifetime,
  });
}

/**
 * 局数不同时留多的那份，再把「相对初始 10000 豆 / 0 局」的差额加回去。
 * 冷启动超时后，控制器手里可能还是默认档，不能拿它覆盖库里的 50 局。
 */
function mergeStaleDefault(stored: PlayerProfile, incoming: PlayerProfile): PlayerProfile {
  const deltaGames = Math.max(0, incoming.games);
  const deltaWins = Math.max(0, incoming.wins);
  const deltaBeans = incoming.beans - START_BEANS;
  const games = stored.games + deltaGames;
  const wins = Math.min(games, stored.wins + deltaWins);
  let currentWinStreak = stored.lifetime.currentWinStreak;
  if (deltaGames === 1) currentWinStreak = deltaWins > 0 ? currentWinStreak + 1 : 0;
  const lifetime: LifetimeStats = {
    ...stored.lifetime,
    games,
    wins,
    totalDelta: stored.lifetime.totalDelta + deltaBeans,
    currentWinStreak,
    bestWinStreak: Math.max(stored.lifetime.bestWinStreak, currentWinStreak),
    fanCounts: { ...stored.lifetime.fanCounts },
  };
  return syncCounters({
    ...stored,
    beans: Math.max(0, stored.beans + deltaBeans),
    games,
    wins,
    lifetime,
  });
}

function mergeWrite(stored: PlayerProfile, incoming: PlayerProfile, partial: boolean): PlayerProfile {
  if (incoming.games < stored.games) return mergeStaleDefault(stored, incoming);
  if (partial) {
    const games = Math.max(0, incoming.games);
    const wins = Math.min(games, Math.max(0, incoming.wins));
    return syncCounters({
      ...stored,
      beans: incoming.beans,
      games,
      wins,
      lifetime: { ...stored.lifetime, games, wins, fanCounts: { ...stored.lifetime.fanCounts } },
    });
  }
  const games = Math.max(incoming.games, incoming.lifetime.games);
  const wins = Math.min(games, Math.max(incoming.wins, incoming.lifetime.wins));
  return syncCounters({
    ...stored,
    ...incoming,
    id: stored.id || incoming.id,
    name: incoming.name.trim() || stored.name,
    avatar: incoming.avatar.trim() || stored.avatar,
    beans: incoming.beans,
    xp: Math.max(normalizeXp(stored.xp), normalizeXp(incoming.xp)),
    unlockedAchievements: unionAchievements(stored.unlockedAchievements, incoming.unlockedAchievements),
    dailyState: mergeDaily(stored.dailyState, incoming.dailyState),
    cosmetics: mergeCosmetics(stored.cosmetics, incoming.cosmetics),
    games,
    wins,
    lifetime: { ...incoming.lifetime, games, wins, fanCounts: { ...incoming.lifetime.fanCounts } },
  });
}

function stamp(profile: PlayerProfile, ...revisions: number[]): PlayerProfile {
  const revision = Math.max(0, profile.revision, ...revisions) + 1;
  return syncCounters({ ...profile, revision, updatedAt: Date.now() });
}

async function readProfileStores(): Promise<PlayerProfile> {
  let metaRaw: unknown;
  let metaReadOk = true;
  try {
    metaRaw = await withBackend((backend) => backend.getMeta<unknown>(PROFILE_META_KEY));
  } catch {
    metaReadOk = false;
    metaRaw = undefined;
  }
  let matches: MatchRecord[] = [];
  let matchesOk = true;
  try {
    matches = metaReadOk ? await listMatches() : [];
  } catch {
    matchesOk = false;
    matches = [];
  }
  const localRaw = readLocalRaw();
  const meta = metaReadOk ? coerceProfile(metaRaw, matches) : null;
  const local = coerceProfile(localRaw, matches);
  const session = sessionProfile ? cloneProfile(sessionProfile) : null;
  if (!metaReadOk) {
    const visible = preferProfile(session, local, true) ?? session ?? defaultProfile();
    sessionProfile = visible;
    profileHydrated = false;
    return cloneProfile(visible);
  }
  const best = preferProfile(preferProfile(meta, local, true), session, true) ?? defaultProfile();
  const metaLegacy = looseRow(metaRaw) !== null && !isFullRaw(metaRaw);
  const localLegacy = looseRow(localRaw) !== null && !isFullRaw(localRaw);
  const hadStored = meta !== null || local !== null || session !== null;
  sessionProfile = best;
  profileHydrated = true;
  if (hadStored && matchesOk) {
    if (metaLegacy || !sameProfile(meta, best)) {
      await withBackend((backend) => backend.setMeta(PROFILE_META_KEY, cloneProfile(best)));
    }
    if (localLegacy || !sameProfile(local, best)) writeLocalProfile(best);
  }
  return cloneProfile(best);
}

/** 同步读取。档案还没从 IndexedDB 合并时，可能是默认 10000 豆，调用方不能把它写回库。 */
export function loadProfile(): PlayerProfile {
  if (sessionProfile) return cloneProfile(sessionProfile);
  const local = coerceProfile(readLocalRaw(), []);
  return local ? cloneProfile(local) : defaultProfile();
}

/** 读 IndexedDB 与 localStorage，留 revision 更高且局数不回退的那份，并把旧 v1 补成终身档案。 */
export async function loadProfileAsync(): Promise<PlayerProfile> {
  if (profileHydrated && sessionProfile) return cloneProfile(sessionProfile);
  hydratePromise ??= readProfileStores().finally(() => {
    hydratePromise = null;
  });
  return hydratePromise;
}

export interface ProfileSaveInput {
  readonly beans: number;
  readonly games: number;
  readonly wins: number;
  readonly id?: string;
  readonly name?: string;
  readonly avatar?: string;
  readonly revision?: number;
  readonly updatedAt?: number;
  readonly xp?: number;
  readonly lifetime?: LifetimeStats;
}

/**
 * 写档案。若启动超时导致还没合并 IndexedDB，会先等读取完成。
 * 传入的局数比库里少时，视为从默认档打出来的增量，不会把历史重置成 1 局。
 */
export async function saveProfileAsync(raw: ProfileSaveInput): Promise<void> {
  if (!profileHydrated) {
    try {
      await loadProfileAsync();
    } catch {
      // 库没读出来之前不能写入
    }
  }
  if (!profileHydrated) return;
  const stored = cloneProfile(sessionProfile ?? defaultProfile());
  const row = looseRow(raw);
  if (!row) return;
  const partial = !isFullRaw(raw);
  const incoming = partial
    ? syncCounters({
        ...stored,
        beans: row.beans as number,
        games: row.games as number,
        wins: row.wins as number,
        lifetime: {
          ...stored.lifetime,
          games: row.games as number,
          wins: row.wins as number,
          fanCounts: { ...stored.lifetime.fanCounts },
        },
      })
    : sanitizeFull(row);
  const merged = mergeWrite(stored, incoming, partial);
  if (sameProfile(stored, merged)) {
    sessionProfile = stored;
    return;
  }
  const next = stamp(merged, stored.revision, partial ? 0 : incoming.revision);
  sessionProfile = cloneProfile(next);
  writeLocalProfile(sessionProfile);
  await withBackend((backend) => backend.setMeta(PROFILE_META_KEY, cloneProfile(sessionProfile!)));
  notifyProfileSaved(sessionProfile);
}

const profileListeners = new Set<(profile: PlayerProfile) => void>();

/** 本地档案写成功后通知。同步在这里挂钩，不挡住对局。 */
export function onProfileSaved(listener: (profile: PlayerProfile) => void): () => void {
  profileListeners.add(listener);
  return () => {
    profileListeners.delete(listener);
  };
}

function notifyProfileSaved(profile: PlayerProfile): void {
  for (const listener of profileListeners) {
    try {
      listener(profile);
    } catch {
      // 监听方失败不影响本地存档
    }
  }
}

/** 等档案合并完成，把这一局叠到局数更多的那份上，再写入。 */
export async function commitProfileRound(local: PlayerProfile, round: RoundPatch): Promise<PlayerProfile> {
  const stored = await loadProfileAsync();
  const next = applyRound(pickProfileBaseline(stored, local), round);
  await saveProfileAsync(next);
  const saved = loadProfile();
  return saved.games >= next.games ? saved : next;
}

/** 补豆也先对齐基线，避免超时后的默认 10000 豆把旧豆数盖掉。 */
export async function refillProfile(local: PlayerProfile, amount: number): Promise<PlayerProfile> {
  const stored = await loadProfileAsync();
  const baseline = pickProfileBaseline(stored, local);
  const next = syncCounters({ ...baseline, beans: Math.max(0, baseline.beans + amount) });
  await saveProfileAsync(next);
  const saved = loadProfile();
  return saved.beans >= next.beans ? saved : next;
}

/** 测试用：丢掉会话缓存，不碰已经落库的档案。 */
export function resetProfileSessionForTests(): void {
  sessionProfile = undefined;
  profileHydrated = false;
  hydratePromise = null;
}

/** 测试用：会话、localStorage、IndexedDB meta 里的档案一起清掉。 */
export async function resetProfileStorageForTests(): Promise<void> {
  resetProfileSessionForTests();
  removeLocalProfile();
  await withBackend((backend) => backend.setMeta(PROFILE_META_KEY, null));
}

/** 测试用：写入未升级的原始档案，模拟旧版本地数据。 */
export async function seedRawProfileForTests(raw: unknown): Promise<void> {
  resetProfileSessionForTests();
  await withBackend((backend) => backend.setMeta(PROFILE_META_KEY, raw));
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
