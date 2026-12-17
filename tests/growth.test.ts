import { describe, expect, it } from 'vitest';
import {
  GROWTH_LEVELS,
  assessRoundGrowth,
  growthCaption,
  growthProgress,
  levelLabel,
  masterStars,
  matchXp,
  settleGrowth,
} from '../src/player/growth';

describe('本局经验', () => {
  it('没胡也有完赛经验', () => {
    const gained = matchXp({ won: false, zimo: false, fan: 0, winStreak: 4, level: 'easy' });
    expect(gained.total).toBe(20);
    expect(gained.items).toEqual([{ label: '完赛', xp: 20 }]);
  });

  it('胡牌、自摸、番数、连胡分开记，番数和连胡有封顶', () => {
    expect(matchXp({ won: true, zimo: false, fan: 0, winStreak: 1, level: 'easy' }).items).toEqual([
      { label: '完赛', xp: 20 },
      { label: '胡牌', xp: 30 },
    ]);
    const zimo = matchXp({ won: true, zimo: true, fan: 2, winStreak: 2, level: 'easy' });
    expect(zimo.items).toEqual([
      { label: '完赛', xp: 20 },
      { label: '胡牌', xp: 30 },
      { label: '自摸', xp: 15 },
      { label: '番数', xp: 16 },
      { label: '连胡', xp: 10 },
    ]);
    expect(zimo.total).toBe(91);
    expect(matchXp({ won: true, zimo: false, fan: 20, winStreak: 1, level: 'easy' }).items).toContainEqual({
      label: '番数',
      xp: 64,
    });
    expect(matchXp({ won: true, zimo: false, fan: 1, winStreak: 9, level: 'easy' }).items).toContainEqual({
      label: '连胡',
      xp: 40,
    });
  });

  it('进阶按 1.2、大师按 1.5 向上取整，明细加总等于本局经验', () => {
    const medium = matchXp({ won: true, zimo: false, fan: 1, winStreak: 1, level: 'medium' });
    expect(medium.total).toBe(70);
    expect(medium.items.reduce((sum, item) => sum + item.xp, 0)).toBe(medium.total);
    expect(medium.items.at(-1)).toEqual({ label: '进阶加成', xp: 12 });

    const master = matchXp({ won: false, zimo: false, fan: 0, winStreak: 0, level: 'master' });
    expect(master.total).toBe(30);
    expect(master.items).toEqual([
      { label: '完赛', xp: 20 },
      { label: '大师加成', xp: 10 },
    ]);
  });
});

describe('等级只升不降', () => {
  it('10 级门槛与文案和进度条口径一致', () => {
    expect(GROWTH_LEVELS.map((step) => [step.level, step.title, step.xp])).toEqual([
      [1, '茶馆新客', 0],
      [2, '街坊牌友', 100],
      [3, '摸牌熟手', 280],
      [4, '隆昌好手', 600],
      [5, '血战能手', 1_100],
      [6, '听牌巧手', 1_800],
      [7, '清一色客', 2_800],
      [8, '茶馆掌柜', 4_200],
      [9, '川麻名家', 6_000],
      [10, '雀坛宗师', 8_500],
    ]);
    const mid = growthProgress(980);
    expect(levelLabel(mid)).toBe('Lv.4 隆昌好手');
    expect(mid.currentLevelXp).toBe(600);
    expect(mid.nextLevelXp).toBe(1_100);
    expect(mid.xpToNext).toBe(120);
    expect(mid.progressRatio).toBeCloseTo(380 / 500, 10);
    expect(growthCaption(mid)).toBe('还差 120 经验升级到「血战能手」');
  });

  it('正好踩线升到下一级，满级后经验继续涨、星数按 500 累加', () => {
    expect(growthProgress(0)).toMatchObject({ level: 1, title: '茶馆新客', xpToNext: 100, progressRatio: 0 });
    expect(growthProgress(99)).toMatchObject({ level: 1, xpToNext: 1 });
    expect(growthProgress(100)).toMatchObject({ level: 2, title: '街坊牌友', xpToNext: 180, progressRatio: 0 });
    expect(growthProgress(8_499)).toMatchObject({ level: 9, title: '川麻名家', xpToNext: 1 });
    const cap = growthProgress(8_500);
    expect(cap).toMatchObject({ level: 10, title: '雀坛宗师', nextLevelXp: null, progressRatio: 1, xpToNext: 0 });
    expect(masterStars(8_500)).toBe(0);
    expect(masterStars(9_000)).toBe(1);
    expect(growthCaption(cap)).toBe('已满级，还差 500 经验点亮第一颗宗师星');
    expect(growthCaption(growthProgress(9_200))).toBe('宗师星 1，还差 300 经验点亮下一颗');
  });

  it('跨过门槛才算升级，输了也加经验且等级不回头', () => {
    const up = settleGrowth(90, { won: true, zimo: false, fan: 0, winStreak: 1, level: 'easy' });
    expect(up.total).toBe(50);
    expect(up.before.level).toBe(1);
    expect(up.after).toMatchObject({ level: 2, xp: 140 });
    expect(up.leveledUp).toBe(true);

    const jump = settleGrowth(50, { won: true, zimo: true, fan: 8, winStreak: 5, level: 'master' });
    expect(jump.after.level).toBe(3);
    expect(jump.after.xp).toBeGreaterThan(jump.before.xp);
    expect(jump.leveledUp).toBe(true);

    const loss = settleGrowth(600, { won: false, zimo: false, fan: 3, winStreak: 3, level: 'easy' });
    expect(loss.total).toBe(20);
    expect(loss.after.level).toBe(loss.before.level);
    expect(loss.after.xp).toBe(620);
    expect(loss.leveledUp).toBe(false);
  });

  it('刷新最高番或最高单局赢豆才记新纪录', () => {
    const both = assessRoundGrowth(600, {
      won: true,
      zimo: true,
      fan: 6,
      delta: 800,
      winStreak: 1,
      level: 'easy',
      previousMaxFan: 4,
      previousMaxWin: 500,
    });
    expect(both.fanRecord).toBe(6);
    expect(both.winRecord).toBe(800);
    expect(both.breakdown.leveledUp).toBe(false);

    const tied = assessRoundGrowth(0, {
      won: true,
      zimo: false,
      fan: 2,
      delta: 100,
      winStreak: 1,
      level: 'easy',
      previousMaxFan: 2,
      previousMaxWin: 100,
    });
    expect(tied.fanRecord).toBeNull();
    expect(tied.winRecord).toBeNull();
  });
});
