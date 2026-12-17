import { describe, expect, it } from 'vitest';
import {
  HU_REWARD,
  PLAY_REWARD,
  RELIEF_BEANS,
  applyDailyRound,
  canTakeRelief,
  claimDailyRewards,
  dailyCapsules,
  emptyDaily,
  huGoalMet,
  rollDaily,
  takeRelief,
} from '../src/player/daily';

describe('每日小目标', () => {
  it('换日期清空进度，同一天保留', () => {
    const played = applyDailyRound(emptyDaily('2026-12-14'), { won: true, zimo: false });
    expect(rollDaily(played, '2026-12-14').games).toBe(1);
    expect(rollDaily(played, '2026-12-15')).toMatchObject({ date: '2026-12-15', games: 0, wins: 0, playClaimed: false });
  });

  it('3 局发 800，胡牌 2 次或自摸 1 次发 1200，领过不再发', () => {
    let state = emptyDaily('2026-12-14');
    state = applyDailyRound(state, { won: false, zimo: false });
    state = applyDailyRound(state, { won: true, zimo: true });
    expect(huGoalMet(state)).toBe(true);
    expect(dailyCapsules(state)[1]).toEqual({ label: '自摸 1/1', done: true });
    state = applyDailyRound(state, { won: false, zimo: false });
    const claimed = claimDailyRewards(state);
    expect(claimed.rewards.map((item) => item.reward)).toEqual([PLAY_REWARD, HU_REWARD]);
    expect(claimDailyRewards(claimed.state).rewards).toEqual([]);
  });

  it('没胡满 2 次但没自摸时，胶囊显示胡牌进度', () => {
    const state = applyDailyRound(emptyDaily('2026-12-14'), { won: true, zimo: false });
    expect(dailyCapsules(state)[1]).toEqual({ label: '胡牌 1/2', done: false });
  });

  it('豆子归零每天只能领一次 3000，有豆不能领', () => {
    const state = emptyDaily('2026-12-14');
    expect(canTakeRelief(100, state)).toBe(false);
    const taken = takeRelief(0, state);
    expect(taken).toEqual({ beans: RELIEF_BEANS, state: { ...state, reliefClaimed: true } });
    expect(takeRelief(0, taken!.state)).toBeNull();
  });
});
