import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENTS,
  earnedAchievementIds,
  grantNewAchievements,
  type AchievementInput,
} from '../src/player/achievements';

function source(patch: Partial<AchievementInput> = {}): AchievementInput {
  return {
    games: 0,
    zimoCount: 0,
    bestWinStreak: 0,
    maxFan: 0,
    fanCounts: {},
    matches: [],
    ...patch,
  };
}

describe('高光图鉴', () => {
  it('首批 12 枚，奖励都在 500 到 2000 豆', () => {
    expect(ACHIEVEMENTS).toHaveLength(12);
    for (const item of ACHIEVEMENTS) {
      expect(item.reward).toBeGreaterThanOrEqual(500);
      expect(item.reward).toBeLessThanOrEqual(2_000);
    }
  });

  it('按局数、连胡、自摸、大师和牌型点亮，已解锁的不重复发豆', () => {
    expect(earnedAchievementIds(source({ games: 1 }))).toEqual(['first-game']);
    expect(earnedAchievementIds(source({ games: 20 }))).toEqual(['first-game', 'regular']);
    expect(earnedAchievementIds(source({ games: 100 }))).toEqual(['first-game', 'regular', 'hundred']);
    expect(earnedAchievementIds(source({ games: 3, bestWinStreak: 3 }))).toContain('streak-3');
    expect(earnedAchievementIds(source({ games: 10, zimoCount: 10 }))).toContain('zimo-10');
    expect(earnedAchievementIds(source({
      games: 1,
      matches: [{ level: 'master', won: true, fan: 2, fanItems: [] }],
    }))).toContain('master-win');
    expect(earnedAchievementIds(source({ games: 1, masterWin: true }))).toContain('master-win');
    expect(earnedAchievementIds(source({
      games: 1,
      fanCounts: { 清一色: 1, 暗七对: 1, 对对胡: 1, 金钩钓: 1, 杠上开花: 1 },
      maxFan: 8,
    }))).toEqual(expect.arrayContaining([
      'fan-qing', 'fan-qidui', 'fan-duidui', 'fan-jingou', 'fan-gangkai', 'fan-8',
    ]));

    const first = grantNewAchievements({}, ['first-game'], 1_000);
    expect(first.grants).toEqual([{ id: 'first-game', name: '初试手气', reward: 500 }]);
    const again = grantNewAchievements(first.unlocked, ['first-game', 'regular'], 2_000);
    expect(again.grants.map((item) => item.id)).toEqual(['regular']);
    expect(again.unlocked['first-game']).toBe(1_000);
  });
});
