import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SICHUAN_72, SICHUAN_108, type RuleConfig } from '../src/engine/rules';
import { Game } from '../src/engine/game';
import { mulberry32 } from '../src/engine/tiles';
import { playRandomGame } from '../src/ai/random';
import {
  clearMatches,
  getStats,
  listMatches,
  loadProfile,
  loadProfileAsync,
  recordFromGame,
  saveMatch,
  saveProfileAsync,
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
    expect(await loadProfileAsync()).toEqual({ beans: 10_000, games: 0, wins: 0 });
    await saveProfileAsync({ beans: 12_300, games: 7, wins: 3 });
    expect(await loadProfileAsync()).toEqual({ beans: 12_300, games: 7, wins: 3 });
    expect(loadProfile()).toEqual({ beans: 12_300, games: 7, wins: 3 });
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
      expect(await loadProfileAsync()).toEqual(latest);
      expect(loadProfile()).toEqual(latest);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
