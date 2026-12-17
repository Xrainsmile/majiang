import { describe, expect, it } from 'vitest';
import type { Action } from '../src/engine/game';
import type { MatchRecord } from '../src/storage/db';
import { assessIdentity, identityTitle, rankChangeLine, roundMean } from '../src/player/identity';

function match(partial: Partial<MatchRecord> & Pick<MatchRecord, 'id' | 'timestamp'>): MatchRecord {
  return {
    modeId: 'sichuan108',
    modeName: '三花色血战到底',
    level: 'master',
    seed: 1,
    dealer: 0,
    swapDirection: 0,
    delta: 0,
    won: false,
    zimo: false,
    fan: 0,
    fanItems: [],
    balances: [0, 0, 0, 0],
    actionLog: [],
    stepsCount: 0,
    ...partial,
  };
}

function games(count: number, build: (index: number) => Partial<MatchRecord>): MatchRecord[] {
  return Array.from({ length: count }, (_, index) =>
    match({ id: `g${index}`, timestamp: 1_000 + index, ...build(index) }),
  );
}

describe('场均取整', () => {
  it('0.5 远离 0，不足 0.5 舍去', () => {
    expect(roundMean(1, 2)).toBe(1);
    expect(roundMean(-1, 2)).toBe(-1);
    expect(roundMean(1, 3)).toBe(0);
    expect(roundMean(2, 3)).toBe(1);
    expect(roundMean(8_400, 20)).toBe(420);
    expect(roundMean(0, 0)).toBe(0);
  });
});

describe('身份', () => {
  it('不足 5 局是未定段', () => {
    const none = assessIdentity([]);
    expect(none.rank).toBe('未定段');
    expect(none.style).toBe('牌路未定');
    expect(none.rankLine).toBe('再打 5 局，就能看近期手感。');
    expect(none.tips).toEqual(['再打满 5 局再看牌风。']);
    const four = games(4, () => ({ delta: 1_000, won: true }));
    expect(assessIdentity(four).rank).toBe('未定段');
    expect(assessIdentity(four).rankLine).toBe('再打 1 局，就能看近期手感。');
    expect(assessIdentity(four).style).toBe('牌路未定');
  });

  it('难局不足 8 时停在熟手，并写出差哪一档', () => {
    const rows = games(20, (index) => ({
      level: index < 6 ? 'master' : 'easy',
      won: index < 12,
      delta: 420,
    }));
    const view = assessIdentity(rows);
    expect(view.rank).toBe('熟手');
    expect(view.rankLine).toBe('近期手感参考：最近 20 局胡了 12 局，场均赚 420，接近熟手。难一点的对局有 6 局，满 8 局会更接近好手。');
  });

  it('难局补到 8 后是好手，不再提难局', () => {
    const rows = games(20, (index) => ({
      level: index < 8 ? 'master' : 'easy',
      won: index < 12,
      delta: 420,
    }));
    const view = assessIdentity(rows);
    expect(view.rank).toBe('好手');
    expect(view.rankLine).toBe('近期手感参考：最近 20 局胡了 12 局，场均赚 420，接近好手。');
    expect(view.rankLine.includes('满 8 局')).toBe(false);
  });

  it('旧胜局滑出窗口后段位下降', () => {
    const older = games(20, (index) => ({
      id: `old${index}`,
      timestamp: 1_000 + index,
      won: true,
      delta: 1_000,
      level: 'master',
    }));
    const newer = games(20, (index) => ({
      id: `new${index}`,
      timestamp: 5_000 + index,
      won: false,
      delta: -100,
      level: 'master',
    }));
    expect(assessIdentity(older).rank).toBe('大师');
    expect(assessIdentity([...older, ...newer]).rank).toBe('初学');
  });

  it('时间相同的牌谱按 id 降序取最近 20 局', () => {
    const rows = games(21, (index) => ({
      id: `id${String(index).padStart(2, '0')}`,
      timestamp: 9_000,
      won: index === 0,
      delta: -100,
      level: 'master',
    }));
    const view = assessIdentity(rows);
    expect(view.games).toBe(20);
    expect(view.rankLine).toBe('近期手感参考：最近 20 局胡了 0 局，场均亏 100，接近初学。');
  });

  it('清一色优先于爱杠；同一局对对胡和将对只计一次', () => {
    const gangs: Action[] = Array.from({ length: 5 }, () => ({ type: 'an_gang', seat: 0, kind: 0 }));
    const qing = games(5, (index) => ({
      won: index < 2,
      fanItems: index < 2 ? ['清一色 2番'] : [],
      actionLog: gangs,
    }));
    expect(assessIdentity(qing).style).toBe('做清一色');

    const once = games(5, (index) => ({
      won: index === 0,
      fanItems: index === 0 ? ['对对胡 1番', '将对 3番'] : [],
    }));
    expect(assessIdentity(once).style).toBe('牌路杂');
  });

  it('没有明显番型时，杠够是爱杠，碰够是爱碰', () => {
    const gang: Action[] = [{ type: 'an_gang', seat: 0, kind: 0 }];
    const loveGang = games(5, () => ({ actionLog: gang, won: false, fanItems: [] }));
    expect(assessIdentity(loveGang).style).toBe('爱杠');

    const pongs: Action[] = [
      { type: 'discard', seat: 1, tile: 1 },
      { type: 'pong', seat: 0 },
      { type: 'discard', seat: 2, tile: 2 },
      { type: 'pong', seat: 0 },
    ];
    const lovePong = games(5, () => ({ actionLog: pongs, won: false, fanItems: [] }));
    expect(assessIdentity(lovePong).style).toBe('爱碰');
  });

  it('一炮多响只记 1 次，点炮满 4 次时第一条建议是点炮', () => {
    const boom: Action[] = [
      { type: 'discard', seat: 0, tile: 1 },
      { type: 'ron', seat: 1 },
      { type: 'ron', seat: 2 },
    ];
    const rows = games(5, (index) => ({
      actionLog: index < 4 ? boom : [],
      won: false,
      delta: 0,
      modeId: 'sichuan72',
    }));
    const view = assessIdentity(rows);
    expect(view.tips[0]).toBe('最近 5 局点了 4 次炮。没听牌时，先打定缺和单张。');
  });

  it('同轮有人胡时算点炮，没成立的碰、明杠和被抢的补杠不计', () => {
    const actions: Action[] = [
      { type: 'discard', seat: 0, tile: 1 },
      { type: 'pong', seat: 1 },
      { type: 'ron', seat: 2 },
      { type: 'discard', seat: 1, tile: 8 },
      { type: 'pong', seat: 0 },
      { type: 'ming_gang', seat: 0 },
      { type: 'ron', seat: 2 },
      { type: 'bu_gang', seat: 0, kind: 4 },
      { type: 'pass', seat: 1 },
      { type: 'ron', seat: 3 },
      { type: 'discard', seat: 2, tile: 9 },
      { type: 'pong', seat: 0 },
    ];
    const rows = games(5, () => ({ actionLog: actions, won: false, delta: 0, modeId: 'sichuan72' }));
    const view = assessIdentity(rows);
    expect(view.tips[0]).toBe('最近 5 局点了 5 次炮。没听牌时，先打定缺和单张。');
    expect(view.style).toBe('牌路杂');
  });

  it('108 定缺一门过线且亏钱时给定缺建议，72 张不给', () => {
    const que = (suit: number): Action[] => [{ type: 'dingque', seat: 0, suit }];
    const rows = games(5, (index) => ({
      modeId: 'sichuan108',
      won: true,
      delta: index < 4 ? -100 : 0,
      actionLog: index < 4 ? que(2) : [],
      fanItems: ['清一色 2番', '对对胡 1番', '暗七对 2番'],
    }));
    expect(assessIdentity(rows).tips.some((tip) => tip === '108 张里有 4 局定缺定筒，这几局场均亏 100。定缺换一门。')).toBe(true);

    const fast = games(5, () => ({
      modeId: 'sichuan72',
      won: true,
      delta: 10,
      actionLog: que(0),
      fanItems: [],
    }));
    expect(assessIdentity(fast).tips.some((tip) => tip.includes('定缺'))).toBe(false);
  });

  it('没有具体建议时只留牌风兜底', () => {
    const rows = games(5, (index) => ({
      modeId: 'sichuan72',
      won: index < 2,
      delta: 10,
      fanItems: [],
      actionLog: [],
    }));
    expect(assessIdentity(rows).tips).toEqual(['牌风是牌路杂。按这个继续打。']);
  });

  it('建议不超过 3 条，且不出现期望和概率', () => {
    const actions: Action[] = [
      { type: 'discard', seat: 0, tile: 1 },
      { type: 'ron', seat: 1 },
      { type: 'pong', seat: 0 },
      { type: 'pong', seat: 0 },
      { type: 'dingque', seat: 0, suit: 0 },
    ];
    const rows = games(5, () => ({
      modeId: 'sichuan108',
      won: false,
      delta: -50,
      actionLog: actions,
    }));
    const view = assessIdentity(rows);
    expect(view.tips.length).toBeLessThanOrEqual(3);
    expect(view.tips.length).toBeGreaterThan(0);
    const text = `${view.rankLine}\n${view.tips.join('\n')}`;
    expect(text.includes('期望')).toBe(false);
    expect(text.includes('概率')).toBe(false);
  });

  it('菜单标题和结算文案', () => {
    const view = assessIdentity([]);
    expect(identityTitle('A1B2C3', view)).toBe('A1B2C3 · 近期手感参考 · 牌路未定');
    expect(rankChangeLine('熟手', '入门')).toBe('近期手感从熟手调成入门');
    expect(rankChangeLine('熟手', '熟手')).toBe('近期手感仍是熟手');
  });
});
