import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyDaily } from '../src/player/daily';
import { defaultCosmetics } from '../src/player/cosmetics';
import type { PlayerProfile } from '../src/storage/db';
import { mergeProfiles, profileUrl, shouldAcceptUpload } from '../src/storage/sync';
import { startSyncServer } from '../server/index.js';

function profile(patch: Partial<PlayerProfile> = {}): PlayerProfile {
  const games = patch.games ?? patch.lifetime?.games ?? 0;
  const wins = patch.wins ?? patch.lifetime?.wins ?? 0;
  const { lifetime: lifePatch, ...rest } = patch;
  return {
    id: 'profile-local',
    name: '妈妈',
    avatar: 'tea',
    beans: 10_000,
    xp: 0,
    unlockedAchievements: {},
    dailyState: emptyDaily('2026-12-14'),
    cosmetics: defaultCosmetics(),
    revision: 1,
    updatedAt: 1,
    ...rest,
    games,
    wins,
    lifetime: {
      games,
      wins,
      zimoCount: 0,
      totalDelta: 0,
      maxFan: 0,
      maxSingleWin: 0,
      currentWinStreak: 0,
      bestWinStreak: 0,
      fanCounts: {},
      ...lifePatch,
    },
  };
}

describe('家庭云同步合并', () => {
  it('revision 不更高且局数不更多时拒绝，避免旧档覆盖', () => {
    const stored = profile({ revision: 4, games: 20, lifetime: { games: 20, wins: 8, zimoCount: 0, totalDelta: 0, maxFan: 0, maxSingleWin: 0, currentWinStreak: 0, bestWinStreak: 0, fanCounts: {} } });
    expect(shouldAcceptUpload(profile({ revision: 4, games: 20 }), stored)).toBe(false);
    expect(shouldAcceptUpload(profile({ revision: 3, games: 19 }), stored)).toBe(false);
    expect(shouldAcceptUpload(profile({ revision: 5, games: 10 }), stored)).toBe(true);
    expect(shouldAcceptUpload(profile({ revision: 2, games: 21 }), stored)).toBe(true);
    expect(shouldAcceptUpload(profile({ revision: 1, games: 1 }), null)).toBe(true);
  });

  it('合并取经验、局数、豆子和成就装扮的并集，不倒退', () => {
    const local = profile({
      revision: 2,
      beans: 8_000,
      xp: 100,
      games: 10,
      wins: 4,
      unlockedAchievements: { 'first-game': 10 },
      cosmetics: { owned: ['classic', 'plain', 'celadon'], table: 'celadon', frame: 'plain' },
      lifetime: {
        games: 10,
        wins: 4,
        zimoCount: 1,
        totalDelta: 300,
        maxFan: 2,
        maxSingleWin: 400,
        currentWinStreak: 1,
        bestWinStreak: 2,
        fanCounts: { 清一色: 1 },
      },
    });
    const remote = profile({
      revision: 5,
      beans: 28_000,
      xp: 600,
      games: 40,
      wins: 11,
      name: '阿妈',
      unlockedAchievements: { 'first-game': 50, regular: 80 },
      cosmetics: { owned: ['classic', 'plain', 'rosewood'], table: 'classic', frame: 'plain' },
      lifetime: {
        games: 40,
        wins: 11,
        zimoCount: 3,
        totalDelta: 100,
        maxFan: 6,
        maxSingleWin: 200,
        currentWinStreak: 0,
        bestWinStreak: 4,
        fanCounts: { 清一色: 2, 暗七对: 1 },
      },
    });
    const merged = mergeProfiles(local, remote);
    expect(merged.beans).toBe(28_000);
    expect(merged.xp).toBe(600);
    expect(merged.games).toBe(40);
    expect(merged.wins).toBe(11);
    expect(merged.lifetime.maxFan).toBe(6);
    expect(merged.lifetime.maxSingleWin).toBe(400);
    expect(merged.lifetime.totalDelta).toBe(300);
    expect(merged.lifetime.bestWinStreak).toBe(4);
    expect(merged.lifetime.fanCounts).toEqual({ 清一色: 2, 暗七对: 1 });
    expect(merged.unlockedAchievements).toEqual({ 'first-game': 10, regular: 80 });
    expect(merged.cosmetics.owned).toEqual(expect.arrayContaining(['celadon', 'rosewood']));
    expect(merged.cosmetics.table).toBe('classic');
    expect(merged.name).toBe('阿妈');
  });

  it('口令里的中文会放进地址', () => {
    expect(profileUrl({ enabled: true, familyKey: '茶馆', baseUrl: '' }, 'p/1')).toBe('/api/profile/%E8%8C%B6%E9%A6%86/p%2F1');
  });
});

describe('同步服务', () => {
  const files: string[] = [];
  const closers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    await Promise.all(closers.splice(0).map((close) => close()));
    for (const file of files.splice(0)) fs.rmSync(file, { force: true });
  });

  it('更高 revision 或更多局数才收下，否则 409 并带回服务端档案', async () => {
    const dataFile = path.join(os.tmpdir(), `mahjong-sync-${process.pid}-${Date.now()}.json`);
    files.push(dataFile);
    const running = await startSyncServer({ dataFile });
    closers.push(running.close);
    const url = `http://127.0.0.1:${running.port}/api/profile/${encodeURIComponent('茶馆')}/player-1`;
    const first = profile({ revision: 2, games: 10, wins: 3, beans: 12_000, xp: 80 });
    const saved = await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(first) });
    expect(saved.status).toBe(200);
    const got = await fetch(url);
    expect(got.status).toBe(200);
    const body = (await got.json()) as { profile: PlayerProfile; revision: number };
    expect(body.revision).toBe(2);
    expect(body.profile.beans).toBe(12_000);

    const older = profile({ revision: 2, games: 10, beans: 1 });
    const conflict = await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(older) });
    expect(conflict.status).toBe(409);
    const rejected = (await conflict.json()) as { profile: PlayerProfile };
    expect(rejected.profile.beans).toBe(12_000);

    const moreGames = profile({ revision: 1, games: 11, beans: 9_000 });
    const accepted = await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(moreGames) });
    expect(accepted.status).toBe(200);
    expect(((await fetch(url).then((res) => res.json())) as { profile: PlayerProfile }).profile.games).toBe(11);
  });
});
