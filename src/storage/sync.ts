/// <reference types="vite/client" />
import { unionAchievements } from '../player/achievements';
import { mergeCosmetics } from '../player/cosmetics';
import { mergeDaily } from '../player/daily';
import {
  loadOrCreatePlayerId,
  loadProfile,
  loadProfileAsync,
  saveProfileAsync,
  type LifetimeStats,
  type PlayerProfile,
} from './db';

const CONFIG_KEY = 'sichuan-mahjong:sync:v1';
const DIRTY_KEY = 'sichuan-mahjong:sync-dirty:v1';

export interface SyncConfig {
  readonly enabled: boolean;
  readonly familyKey: string;
  readonly baseUrl: string;
}

export type SyncPhase = 'off' | 'syncing' | 'ok' | 'offline';

export interface RemoteProfile {
  readonly profile: PlayerProfile;
  readonly revision: number;
}

type FetchLike = typeof fetch;

const phaseListeners = new Set<(phase: SyncPhase) => void>();
let phase: SyncPhase = 'off';
let queue: Promise<void> = Promise.resolve();
let applyingRemote = false;

export function presetFamilyKey(): string {
  const value = import.meta.env.VITE_FAMILY_KEY;
  return typeof value === 'string' ? value.trim() : '';
}

export function presetSyncBase(): string {
  const value = import.meta.env.VITE_SYNC_BASE;
  return typeof value === 'string' ? value.trim().replace(/\/$/, '') : '';
}

function localStore(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function readSyncConfig(): SyncConfig {
  const fallback: SyncConfig = { enabled: false, familyKey: presetFamilyKey(), baseUrl: presetSyncBase() };
  const ls = localStore();
  if (!ls) return fallback;
  try {
    const raw = ls.getItem(CONFIG_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SyncConfig>;
    const familyKey = typeof parsed.familyKey === 'string' && parsed.familyKey.trim()
      ? parsed.familyKey.trim()
      : fallback.familyKey;
    const baseUrl = typeof parsed.baseUrl === 'string' ? parsed.baseUrl.replace(/\/$/, '') : fallback.baseUrl;
    return { enabled: parsed.enabled === true && familyKey.length > 0, familyKey, baseUrl };
  } catch {
    return fallback;
  }
}

export function writeSyncConfig(config: SyncConfig): void {
  const ls = localStore();
  if (!ls) return;
  const next: SyncConfig = {
    enabled: config.enabled && config.familyKey.trim().length > 0,
    familyKey: config.familyKey.trim(),
    baseUrl: config.baseUrl.replace(/\/$/, ''),
  };
  ls.setItem(CONFIG_KEY, JSON.stringify(next));
  if (!next.enabled) setPhase('off');
}

export function isSyncDirty(): boolean {
  const ls = localStore();
  if (!ls) return false;
  return ls.getItem(DIRTY_KEY) === '1';
}

export function markSyncDirty(): void {
  const ls = localStore();
  if (!ls) return;
  ls.setItem(DIRTY_KEY, '1');
}

export function clearSyncDirty(): void {
  const ls = localStore();
  if (!ls) return;
  ls.removeItem(DIRTY_KEY);
}

export function syncPhase(): SyncPhase {
  return phase;
}

export function onSyncPhase(listener: (phase: SyncPhase) => void): () => void {
  phaseListeners.add(listener);
  listener(phase);
  return () => {
    phaseListeners.delete(listener);
  };
}

function setPhase(next: SyncPhase): void {
  phase = next;
  for (const listener of phaseListeners) listener(next);
}

function gamesOf(profile: { readonly games?: number; readonly lifetime?: { readonly games?: number } }): number {
  return Math.max(profile.games ?? 0, profile.lifetime?.games ?? 0);
}

/** 服务端是否收下这份档案。revision 更高，或局数更多，才接受。 */
export function shouldAcceptUpload(
  incoming: { readonly revision: number; readonly games?: number; readonly lifetime?: { readonly games?: number } },
  stored: { readonly revision: number; readonly games?: number; readonly lifetime?: { readonly games?: number } } | null,
): boolean {
  if (!stored) return true;
  return incoming.revision > stored.revision || gamesOf(incoming) > gamesOf(stored);
}

function maxFanCounts(
  left: Readonly<Record<string, number>>,
  right: Readonly<Record<string, number>>,
): Record<string, number> {
  const out: Record<string, number> = { ...left };
  for (const [key, value] of Object.entries(right)) {
    out[key] = Math.max(out[key] ?? 0, value);
  }
  return out;
}

function mergeLifetime(left: LifetimeStats, right: LifetimeStats, currentFrom: LifetimeStats): LifetimeStats {
  const games = Math.max(left.games, right.games);
  const wins = Math.min(games, Math.max(left.wins, right.wins));
  return {
    games,
    wins,
    zimoCount: Math.max(left.zimoCount, right.zimoCount),
    totalDelta: Math.max(left.totalDelta, right.totalDelta),
    maxFan: Math.max(left.maxFan, right.maxFan),
    maxSingleWin: Math.max(left.maxSingleWin, right.maxSingleWin),
    currentWinStreak: currentFrom.currentWinStreak,
    bestWinStreak: Math.max(left.bestWinStreak, right.bestWinStreak),
    fanCounts: maxFanCounts(left.fanCounts, right.fanCounts),
  };
}

function pickName(local: PlayerProfile, remote: PlayerProfile): string {
  const custom = (name: string): boolean => name.trim().length > 0 && name !== '妈妈';
  if (custom(local.name) && !custom(remote.name)) return local.name;
  if (custom(remote.name) && !custom(local.name)) return remote.name;
  return local.revision >= remote.revision ? local.name : remote.name;
}

/**
 * 两边合成一份只进不退的档案。
 * 经验、局数、胜局、豆子、番型次数取更大的；成就和装扮取并集。
 */
export function mergeProfiles(local: PlayerProfile, remote: PlayerProfile): PlayerProfile {
  const newer = gamesOf(local) > gamesOf(remote) || (gamesOf(local) === gamesOf(remote) && local.revision >= remote.revision)
    ? local
    : remote;
  const lifetime = mergeLifetime(local.lifetime, remote.lifetime, newer.lifetime);
  const cosmetics = mergeCosmetics(
    local.revision >= remote.revision ? remote.cosmetics : local.cosmetics,
    local.revision >= remote.revision ? local.cosmetics : remote.cosmetics,
  );
  return {
    ...newer,
    id: local.id || remote.id,
    name: pickName(local, remote),
    avatar: local.avatar || remote.avatar,
    beans: Math.max(local.beans, remote.beans),
    xp: Math.max(local.xp, remote.xp),
    games: lifetime.games,
    wins: lifetime.wins,
    lifetime,
    unlockedAchievements: unionAchievements(local.unlockedAchievements, remote.unlockedAchievements),
    dailyState: mergeDaily(local.dailyState, remote.dailyState),
    cosmetics,
    revision: Math.max(local.revision, remote.revision),
    updatedAt: Math.max(local.updatedAt, remote.updatedAt),
  };
}

export function profileUrl(config: SyncConfig, playerId: string): string {
  const base = config.baseUrl.replace(/\/$/, '');
  return `${base}/api/profile/${encodeURIComponent(config.familyKey)}/${encodeURIComponent(playerId)}`;
}

function enqueue(task: () => Promise<void>): void {
  queue = queue.then(task, task);
}

async function readJson(response: Response): Promise<RemoteProfile | null> {
  const body = (await response.json()) as { profile?: PlayerProfile; revision?: number };
  if (!body.profile || typeof body.profile !== 'object') return null;
  return { profile: body.profile, revision: body.revision ?? body.profile.revision ?? 0 };
}

export async function fetchRemoteProfile(
  config: SyncConfig,
  playerId: string,
  fetchImpl: FetchLike = fetch,
): Promise<RemoteProfile | null | 'offline'> {
  try {
    const response = await fetchImpl(profileUrl(config, playerId), { method: 'GET' });
    if (response.status === 404) return null;
    if (!response.ok) return 'offline';
    return await readJson(response);
  } catch {
    return 'offline';
  }
}

export async function putRemoteProfile(
  config: SyncConfig,
  playerId: string,
  profile: PlayerProfile,
  fetchImpl: FetchLike = fetch,
): Promise<{ status: 'saved' } | { status: 'conflict'; remote: RemoteProfile } | { status: 'offline' }> {
  try {
    const response = await fetchImpl(profileUrl(config, playerId), {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(profile),
    });
    if (response.status === 409) {
      const remote = await readJson(response);
      if (!remote) return { status: 'offline' };
      return { status: 'conflict', remote };
    }
    if (!response.ok) return { status: 'offline' };
    return { status: 'saved' };
  } catch {
    return { status: 'offline' };
  }
}

function changed(left: PlayerProfile, right: PlayerProfile): boolean {
  return left.beans !== right.beans
    || left.xp !== right.xp
    || left.games !== right.games
    || left.wins !== right.wins
    || left.name !== right.name
    || left.revision !== right.revision
    || JSON.stringify(left.lifetime.fanCounts) !== JSON.stringify(right.lifetime.fanCounts)
    || JSON.stringify(left.unlockedAchievements) !== JSON.stringify(right.unlockedAchievements)
    || left.cosmetics.table !== right.cosmetics.table
    || left.cosmetics.frame !== right.cosmetics.frame
    || left.cosmetics.owned.length !== right.cosmetics.owned.length;
}

async function upload(config: SyncConfig, playerId: string, profile: PlayerProfile): Promise<void> {
  setPhase('syncing');
  const result = await putRemoteProfile(config, playerId, profile);
  if (result.status === 'saved') {
    clearSyncDirty();
    setPhase('ok');
    return;
  }
  if (result.status === 'conflict') {
    const merged = mergeProfiles(profile, result.remote.profile);
    applyingRemote = true;
    try {
      await saveProfileAsync(merged);
    } finally {
      applyingRemote = false;
    }
    const again = await putRemoteProfile(config, playerId, loadProfile());
    if (again.status === 'saved') {
      clearSyncDirty();
      setPhase('ok');
      return;
    }
  }
  markSyncDirty();
  setPhase('offline');
}

/** 启动时拉取。服务端没有档案、或本地有未上传的改动时再推送。 */
export function syncOnLaunch(): Promise<void> {
  const config = readSyncConfig();
  if (!config.enabled) {
    setPhase('off');
    return Promise.resolve();
  }
  let done = Promise.resolve();
  enqueue(() => {
    done = launch(config);
    return done;
  });
  return queue.then(() => done);
}

async function launch(config: SyncConfig): Promise<void> {
  const player = await loadOrCreatePlayerId();
  const local = await loadProfileAsync();
  const remote = await fetchRemoteProfile(config, player.id);
  if (remote === 'offline') {
    markSyncDirty();
    setPhase('offline');
    return;
  }
  if (remote) {
    const merged = mergeProfiles(local, remote.profile);
    if (changed(local, merged)) {
      applyingRemote = true;
      try {
        await saveProfileAsync(merged);
      } finally {
        applyingRemote = false;
      }
      await upload(config, player.id, loadProfile());
      return;
    }
    if (!isSyncDirty()) {
      setPhase('ok');
      return;
    }
  }
  if (isSyncDirty() || !remote) await upload(config, player.id, loadProfile());
}

/** 本地写库之后调用。断网只做标记，不打断打牌。 */
export function afterLocalSave(profile: PlayerProfile): void {
  if (applyingRemote) return;
  const config = readSyncConfig();
  if (!config.enabled) return;
  markSyncDirty();
  enqueue(async () => {
    const player = await loadOrCreatePlayerId();
    await upload(config, player.id, profile);
  });
}
