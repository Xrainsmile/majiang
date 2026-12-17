import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SICHUAN_72, SICHUAN_108, type RuleConfig } from '../src/engine/rules';
import { Game } from '../src/engine/game';
import { mulberry32 } from '../src/engine/tiles';
import { playRandomGame } from '../src/ai/random';
import {
  clearMatches,
  getStats,
  listMatches,
  applyRound,
  commitProfileRound,
  loadProfile,
  loadProfileAsync,
  recordFromGame,
  resetProfileSessionForTests,
  resetProfileStorageForTests,
  saveMatch,
  saveProfileAsync,
  seedRawProfileForTests,
  type MatchRecord,
} from '../src/storage/db';

function playGame(cfg: RuleConfig, seed: number): Game {
  const game = new Game(cfg, seed);
  playRandomGame(game, mulberry32(seed));
  expect(game.phase).toBe('ended');
  return game;
}

/** 找一个满足条件的牌局（固定种子，结果可复现） */
function findGame(cfg: RuleConfig, pred: (g: Game) => boolean): Game {
  for (let seed = 1; seed <= 200; seed += 1) {
    const game = playGame(cfg, seed);
    if (pred(game)) return game;
  }
  throw new Error('没有找到满足条件的牌局');
}

describe('本地账本与牌谱存储', () => {
  beforeEach(async () => {
    await clearMatches();
  });

  it('recordFromGame 汇总结算与完整牌谱', () => {
    const game = playGame(SICHUAN_108, 20_261_127);
    const record = recordFromGame(game, 'master');
    expect(record.id.length).toBeGreaterThan(0);
    expect(record.timestamp).toBeGreaterThan(0);
    expect(record.modeId).toBe('sichuan108');
    expect(record.modeName).toBe(SICHUAN_108.name);
    expect(record.level).toBe('master');
    expect(record.seed).toBe(game.seed);
    expect(record.dealer).toBe(game.dealer);
    expect(record.swapDirection).toBe(game.swapDirection);
    expect(record.delta).toBe(game.ledger.balance[0]);
    expect(record.won).toBe(game.players[0].won);
    expect(record.zimo).toBe(game.players[0].win?.zimo ?? false);
    expect(record.fan).toBe(game.players[0].win?.fan.fan ?? 0);
    expect(record.balances).toEqual(game.ledger.balance);
    expect(record.balances.reduce((sum, v) => sum + v, 0)).toBe(0);
    expect(record.actionLog).toEqual(game.actionLog);
    expect(record.stepsCount).toBe(game.actionLog.length);
    // 记录与牌局解耦：不是同一份数组引用
    expect(record.actionLog).not.toBe(game.actionLog);
    expect(record.balances).not.toBe(game.ledger.balance);
  });

  it('recordFromGame 记录胡牌番型', () => {
    const game = findGame(SICHUAN_72, (g) => g.players[0].win !== null);
    const win = game.players[0].win!;
    const record = recordFromGame(game, 'easy');
    expect(record.modeId).toBe('sichuan72');
    expect(record.won).toBe(true);
    expect(record.zimo).toBe(win.zimo);
    expect(record.fan).toBe(win.fan.fan);
    expect(record.fanItems).toHaveLength(win.fan.items.length);
    for (const item of win.fan.items) {
      expect(record.fanItems.some((s) => s.startsWith(item.name))).toBe(true);
    }
  });

  it('saveMatch 后 listMatches 按时间倒序返回', async () => {
    const base = 1_700_000_000_000;
    const records = [1, 3, 2].map((offset) => ({
      ...recordFromGame(playGame(SICHUAN_72, 500 + offset), 'easy'),
      timestamp: base + offset,
    }));
    for (const record of records) await saveMatch(record);
    const listed = await listMatches();
    expect(listed.map((r) => r.id)).toEqual([records[1].id, records[2].id, records[0].id]);
    expect(listed.map((r) => r.timestamp)).toEqual([base + 3, base + 2, base + 1]);
    expect((await listMatches(2)).map((r) => r.timestamp)).toEqual([base + 3, base + 2]);
  });

  it('saveMatch 只保留最近 200 条', async () => {
    const base = 1_700_000_000_000;
    const template = recordFromGame(playGame(SICHUAN_72, 7), 'easy');
    for (let i = 0; i < 205; i += 1) {
      await saveMatch({ ...template, id: `cap-${i}`, timestamp: base + i });
    }
    const listed = await listMatches();
    expect(listed).toHaveLength(200);
    expect(listed[0].id).toBe('cap-204');
    expect(listed[199].id).toBe('cap-5');
    expect(listed.some((r) => r.id === 'cap-4')).toBe(false);
  });

  it('getStats 分模式汇总战绩', async () => {
    const base = 1_700_000_000_000;
    const rows: { cfg: RuleConfig; seed: number; patch: Partial<MatchRecord> }[] = [
      { cfg: SICHUAN_108, seed: 11, patch: { delta: 200, won: true, zimo: true, fan: 2 } },
      { cfg: SICHUAN_108, seed: 12, patch: { delta: -100, won: false, zimo: false, fan: 0 } },
      { cfg: SICHUAN_72, seed: 13, patch: { delta: 300, won: true, zimo: false, fan: 3 } },
      { cfg: SICHUAN_72, seed: 14, patch: { delta: -300, won: false, zimo: false, fan: 0 } },
      { cfg: SICHUAN_72, seed: 15, patch: { delta: 100, won: true, zimo: true, fan: 1 } },
    ];
    for (const [i, row] of rows.entries()) {
      await saveMatch({ ...recordFromGame(playGame(row.cfg, row.seed), 'medium'), timestamp: base + i, ...row.patch });
    }
    const stats = await getStats();
    expect(stats.total).toEqual({
      games: 5,
      wins: 3,
      winRate: 0.6,
      totalDelta: 200,
      avgDelta: 40,
      maxFan: 3,
      zimoCount: 2,
    });
    expect(stats.byMode.sichuan108).toEqual({
      games: 2,
      wins: 1,
      winRate: 0.5,
      totalDelta: 100,
      avgDelta: 50,
      maxFan: 2,
      zimoCount: 1,
    });
    const s72 = stats.byMode.sichuan72;
    expect(s72.games).toBe(3);
    expect(s72.wins).toBe(2);
    expect(s72.winRate).toBeCloseTo(2 / 3, 10);
    expect(s72.totalDelta).toBe(100);
    expect(s72.avgDelta).toBeCloseTo(100 / 3, 10);
    expect(s72.maxFan).toBe(3);
    expect(s72.zimoCount).toBe(1);
  });

  it('clearMatches 清空牌谱与统计', async () => {
    for (let i = 0; i < 3; i += 1) {
      await saveMatch(recordFromGame(playGame(SICHUAN_72, 900 + i), 'medium'));
    }
    expect(await listMatches()).toHaveLength(3);
    await clearMatches();
    expect(await listMatches()).toEqual([]);
    const stats = await getStats();
    expect(stats.total).toEqual({
      games: 0,
      wins: 0,
      winRate: 0,
      totalDelta: 0,
      avgDelta: 0,
      maxFan: 0,
      zimoCount: 0,
    });
    expect(stats.byMode.sichuan108.games).toBe(0);
    expect(stats.byMode.sichuan72.games).toBe(0);
  });

  it('saveProfileAsync / loadProfileAsync 读写累计战绩', async () => {
    const fresh = await loadProfileAsync();
    expect(fresh).toMatchObject({ beans: 10_000, games: 0, wins: 0, xp: 0, name: '妈妈', avatar: 'tea' });
    expect(fresh.lifetime).toEqual({
      games: 0,
      wins: 0,
      zimoCount: 0,
      totalDelta: 0,
      maxFan: 0,
      maxSingleWin: 0,
      currentWinStreak: 0,
      bestWinStreak: 0,
      fanCounts: {},
    });
    await saveProfileAsync({ beans: 12_300, games: 7, wins: 3 });
    const saved = await loadProfileAsync();
    expect(saved).toMatchObject({ beans: 12_300, games: 7, wins: 3 });
    expect(saved.lifetime.games).toBe(7);
    expect(saved.lifetime.wins).toBe(3);
    expect(loadProfile()).toMatchObject({ beans: 12_300, games: 7, wins: 3 });
  });

  it('重启后本地副本落后一局，首页与战绩面板都使用较新的记录', async () => {
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => key === 'sichuan-mahjong:profile:v1'
        ? JSON.stringify({ beans: 8000, games: 100, wins: 30 }) : null,
      setItem: vi.fn(),
    });
    try {
      const latest = { beans: 8100, games: 101, wins: 31 };
      await saveProfileAsync(latest);
      expect(await loadProfileAsync()).toMatchObject(latest);
      expect(loadProfile()).toMatchObject(latest);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('applyRound 把一局写进终身累计', async () => {
    await resetProfileStorageForTests();
    const won = applyRound(loadProfile(), { delta: 500, won: true, zimo: true, fan: 4, fanNames: ['清一色'] });
    expect(won).toMatchObject({ beans: 10_500, games: 1, wins: 1 });
    expect(won.lifetime).toMatchObject({
      games: 1,
      wins: 1,
      zimoCount: 1,
      totalDelta: 500,
      maxFan: 4,
      maxSingleWin: 500,
      currentWinStreak: 1,
      bestWinStreak: 1,
    });
    expect(won.lifetime.fanCounts).toEqual({ 清一色: 1 });
    const lost = applyRound(won, { delta: -200, won: false, zimo: false, fan: 0, fanNames: [] });
    expect(lost).toMatchObject({ beans: 10_300, games: 2, wins: 1 });
    expect(lost.lifetime.currentWinStreak).toBe(0);
    expect(lost.lifetime.bestWinStreak).toBe(1);
    expect(lost.lifetime.totalDelta).toBe(300);
    expect(lost.lifetime.zimoCount).toBe(1);
    expect(lost.lifetime.maxSingleWin).toBe(500);
  });

  it('冷启动超时后打完 1 局不会把历史重置成 1 局', async () => {
    await resetProfileStorageForTests();
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
    });
    try {
      // 内存 meta 即本环境的 IndexedDB：50 局 / 28000 豆。localStorage 保持空白。
      await saveProfileAsync({ beans: 28_000, games: 50, wins: 22 });
      resetProfileSessionForTests();
      const shown = loadProfile();
      expect(shown).toMatchObject({ beans: 10_000, games: 0, wins: 0 });

      const delta = 350;
      await saveProfileAsync({ beans: shown.beans + delta, games: shown.games + 1, wins: shown.wins + 1 });
      const after = await loadProfileAsync();
      expect(after.games).toBe(51);
      expect(after.beans).toBe(28_000 + delta);
      expect(after.wins).toBe(23);
      expect(after.lifetime.games).toBe(51);
      expect(after.lifetime.wins).toBe(23);
      expect(after.beans).not.toBe(10_000 + delta);

      resetProfileSessionForTests();
      const persisted = await loadProfileAsync();
      expect(persisted.games).toBe(51);
      expect(persisted.beans).toBe(28_000 + delta);
      expect(persisted.wins).toBe(23);
    } finally {
      vi.unstubAllGlobals();
      await resetProfileStorageForTests();
    }
  });

  it('冷启动后按本局增量结算，终身番型和豆子一起累加', async () => {
    await resetProfileStorageForTests();
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
    });
    try {
      await saveProfileAsync({ beans: 28_000, games: 50, wins: 22 });
      resetProfileSessionForTests();
      const shown = loadProfile();
      const next = await commitProfileRound(shown, {
        delta: 350,
        won: true,
        zimo: true,
        fan: 2,
        fanNames: ['清一色'],
      });
      expect(next).toMatchObject({ beans: 28_350, games: 51, wins: 23 });
      expect(next.lifetime.zimoCount).toBe(1);
      expect(next.lifetime.totalDelta).toBe(350);
      expect(next.lifetime.currentWinStreak).toBe(1);
      expect(next.lifetime.fanCounts).toEqual({ 清一色: 1 });
    } finally {
      vi.unstubAllGlobals();
      await resetProfileStorageForTests();
    }
  });

  it('旧版 v1 JSON 自动迁移，豆子、局数、胜局不丢', async () => {
    await resetProfileStorageForTests();
    const older = { beans: 27_000, games: 40, wins: 10 };
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => (key === 'sichuan-mahjong:profile:v1' ? JSON.stringify(older) : null),
      setItem: () => undefined,
      removeItem: () => undefined,
    });
    try {
      const rows: MatchRecord[] = [
        {
          id: 'mig-1',
          timestamp: 1,
          modeId: 'sichuan72',
          modeName: '隆昌麻将',
          level: 'easy',
          seed: 1,
          dealer: 0,
          swapDirection: 0,
          delta: 800,
          won: true,
          zimo: true,
          fan: 4,
          fanItems: ['清一色 2番', '暗七对 2番'],
          balances: [800, -800, 0, 0],
          actionLog: [],
          stepsCount: 0,
        },
        {
          id: 'mig-2',
          timestamp: 2,
          modeId: 'sichuan72',
          modeName: '隆昌麻将',
          level: 'easy',
          seed: 1,
          dealer: 0,
          swapDirection: 0,
          delta: 100,
          won: true,
          zimo: false,
          fan: 1,
          fanItems: ['平胡'],
          balances: [100, -100, 0, 0],
          actionLog: [],
          stepsCount: 0,
        },
        {
          id: 'mig-3',
          timestamp: 3,
          modeId: 'sichuan72',
          modeName: '隆昌麻将',
          level: 'easy',
          seed: 1,
          dealer: 0,
          swapDirection: 0,
          delta: -200,
          won: false,
          zimo: false,
          fan: 0,
          fanItems: [],
          balances: [-200, 200, 0, 0],
          actionLog: [],
          stepsCount: 0,
        },
      ];
      for (const row of rows) await saveMatch(row);
      await seedRawProfileForTests({ beans: 28_000, games: 50, wins: 22 });

      const loaded = await loadProfileAsync();
      expect(loaded.beans).toBe(28_000);
      expect(loaded.games).toBe(50);
      expect(loaded.wins).toBe(22);
      expect(loaded.name).toBe('妈妈');
      expect(loaded.avatar).toBe('tea');
      expect(loaded.lifetime.games).toBe(50);
      expect(loaded.lifetime.wins).toBe(22);
      expect(loaded.lifetime.zimoCount).toBe(1);
      expect(loaded.lifetime.totalDelta).toBe(700);
      expect(loaded.lifetime.maxFan).toBe(4);
      expect(loaded.lifetime.maxSingleWin).toBe(800);
      expect(loaded.lifetime.currentWinStreak).toBe(0);
      expect(loaded.lifetime.bestWinStreak).toBe(2);
      expect(loaded.lifetime.fanCounts).toEqual({ 清一色: 1, 暗七对: 1, 平胡: 1 });

      resetProfileSessionForTests();
      const again = await loadProfileAsync();
      expect(again).toMatchObject({ beans: 28_000, games: 50, wins: 22 });
      expect(again.lifetime.fanCounts).toEqual({ 清一色: 1, 暗七对: 1, 平胡: 1 });
      expect(again.xp).toBe(0);
    } finally {
      vi.unstubAllGlobals();
      await resetProfileStorageForTests();
    }
  });

  it('旧档没有经验时从 0 开始，之后不会被更低的经验盖掉', async () => {
    await resetProfileStorageForTests();
    try {
      await seedRawProfileForTests({ beans: 12_000, games: 4, wins: 1 });
      const loaded = await loadProfileAsync();
      expect(loaded).toMatchObject({ beans: 12_000, games: 4, wins: 1, xp: 0 });
      await saveProfileAsync({ ...loaded, xp: 280 });
      resetProfileSessionForTests();
      expect((await loadProfileAsync()).xp).toBe(280);
      await saveProfileAsync({ beans: 12_000, games: 4, wins: 1 });
      expect(loadProfile().xp).toBe(280);
      await saveProfileAsync({ ...loadProfile(), xp: 100 });
      expect(loadProfile().xp).toBe(280);
      expect(loadProfile().beans).toBe(12_000);
    } finally {
      await resetProfileStorageForTests();
    }
  });
});
