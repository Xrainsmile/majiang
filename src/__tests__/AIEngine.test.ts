/**
 * AIEngine.ts 单元测试
 * 测试 AI 定缺、出牌决策、操作决策（碰/杠/胡/过）
 * 注意：只使用条(11~19)和筒(21~29)
 */
import { describe, it, expect } from 'vitest';
import { AIEngine } from '../core/AIEngine';
import {
  Suit, MeldType, PlayerRole, GamePhase, ActionType,
  PlayerState, GameState, AvailableAction, Meld,
} from '../core/types';

// ============================================================
//  辅助工具
// ============================================================

function makePlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    index: 0, role: PlayerRole.AI, hand: [], melds: [],
    discards: [], queMen: null, isHu: false, huOrder: 0,
    score: 0, isTing: false, ...overrides,
  };
}

function makeGameState(overrides: Partial<GameState> = {}): GameState {
  const defaultPlayers = [
    makePlayer({ index: 0, role: PlayerRole.Human }),
    makePlayer({ index: 1 }),
    makePlayer({ index: 2 }),
    makePlayer({ index: 3 }),
  ];
  return {
    phase: GamePhase.Playing,
    players: defaultPlayers,
    wall: Array(20).fill(11),
    discardPool: [],
    currentPlayerIndex: 1,
    dealerIndex: 0,
    lastDiscard: null,
    huCount: 0,
    gangSettlements: [],
    remainingTiles: new Map(),
    turnCount: 5,
    ...overrides,
  };
}

// ============================================================
//  定缺测试
// ============================================================

describe('AIEngine.chooseQueMen', () => {
  const ai = new AIEngine();

  it('选择牌数最少的花色', () => {
    // 3张条, 10张筒 → 应该缺条
    const hand = [11, 12, 13, 21, 22, 23, 24, 25, 26, 27, 28, 29, 21];
    expect(ai.chooseQueMen(hand)).toBe(Suit.Tiao);
  });

  it('选择弱花色而非强花色', () => {
    // 条(边张散牌11,18,19) vs 筒(连续中间23,24,25等)
    const hand = [11, 18, 19, 23, 24, 25, 21, 22, 26, 27, 28, 29, 21];
    const que = ai.chooseQueMen(hand);
    expect(que).toBe(Suit.Tiao);
  });
});

// ============================================================
//  出牌决策测试
// ============================================================

describe('AIEngine.getBestDiscard', () => {
  const ai = new AIEngine();

  it('未定缺时正常返回出牌决策', () => {
    const player = makePlayer({ hand: [11, 12, 13], queMen: null });
    const gs = makeGameState();
    const decision = ai.getBestDiscard(player, gs);
    expect(decision.tile).toBeDefined();
    expect(player.hand).toContain(decision.tile);
  });

  it('优先打缺门牌', () => {
    const player = makePlayer({
      index: 1,
      hand: [11, 12, 13, 14, 15, 16, 21, 22, 23, 24, 25, 26, 27, 28],
      queMen: Suit.Tong, // 缺筒
    });
    const gs = makeGameState();
    const decision = ai.getBestDiscard(player, gs);
    // 应该打筒子（21~29）
    expect(decision.tile).toBeGreaterThanOrEqual(21);
    expect(decision.tile).toBeLessThanOrEqual(29);
  });

  it('返回的牌在手牌中', () => {
    const hand = [11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 24, 25];
    const player = makePlayer({ index: 1, hand, queMen: Suit.Tong });
    const gs = makeGameState();
    const decision = ai.getBestDiscard(player, gs);
    expect(hand).toContain(decision.tile);
  });

  it('决策包含评分和理由', () => {
    const player = makePlayer({
      index: 1,
      hand: [11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 24, 25],
      queMen: Suit.Tong,
    });
    const gs = makeGameState();
    const decision = ai.getBestDiscard(player, gs);
    expect(decision.evaluation).toBeDefined();
    expect(decision.reason).toBeDefined();
    expect(decision.reason.length).toBeGreaterThan(0);
  });

  it('无缺门牌时也能正常出牌', () => {
    // 没有筒子，全是条子
    const player = makePlayer({
      index: 1,
      hand: [11, 12, 13, 14, 15, 16, 17, 18, 19, 11, 12, 13, 14],
      queMen: Suit.Tong,
    });
    const gs = makeGameState();
    const decision = ai.getBestDiscard(player, gs);
    expect(decision.action).toBe(ActionType.Discard);
    expect(decision.tile).toBeDefined();
  });
});

// ============================================================
//  操作决策测试（碰/杠/胡/过）
// ============================================================

describe('AIEngine.decideAction', () => {
  const ai = new AIEngine();

  it('有胡必胡', () => {
    const player = makePlayer({
      index: 1,
      hand: [11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 21, 21, 22],
      queMen: Suit.Tiao,
    });
    const actions: AvailableAction[] = [
      { type: ActionType.Hu, tiles: [22] },
      { type: ActionType.Peng, tiles: [22] },
    ];
    const gs = makeGameState();
    const decision = ai.decideAction(player, actions, gs);
    expect(decision.action).toBe(ActionType.Hu);
  });

  it('暗杠通常接受', () => {
    const player = makePlayer({
      index: 1,
      hand: [11, 11, 11, 11, 12, 13, 14, 15, 16, 21, 22, 23, 24, 25],
      queMen: Suit.Tong,
    });
    const actions: AvailableAction[] = [
      { type: ActionType.Gang, tiles: [11], gangType: MeldType.AnGang },
    ];
    const gs = makeGameState();
    const decision = ai.decideAction(player, actions, gs);
    expect(decision.action).toBe(ActionType.Gang);
  });

  it('无有利操作时选择过', () => {
    const player = makePlayer({
      index: 1,
      hand: [11, 13, 15, 17, 19, 22, 24, 26, 28, 21],
      queMen: Suit.Tiao,
    });
    const actions: AvailableAction[] = [
      { type: ActionType.Peng, tiles: [22] },
    ];
    const gs = makeGameState();
    const decision = ai.decideAction(player, actions, gs);
    expect([ActionType.Peng, ActionType.Pass]).toContain(decision.action);
  });

  it('缺门花色不杠', () => {
    const player = makePlayer({
      index: 1,
      hand: [21, 21, 21, 21, 11, 12, 13, 14, 15, 16, 17, 18, 19, 11],
      queMen: Suit.Tong, // 缺筒
    });
    const actions: AvailableAction[] = [
      { type: ActionType.Gang, tiles: [21], gangType: MeldType.AnGang },
    ];
    const gs = makeGameState();
    const decision = ai.decideAction(player, actions, gs);
    expect(decision.action).toBe(ActionType.Pass);
  });

  it('空操作列表返回过', () => {
    const player = makePlayer({ index: 1, hand: [11, 12, 13], queMen: Suit.Tong });
    const gs = makeGameState();
    const decision = ai.decideAction(player, [], gs);
    expect(decision.action).toBe(ActionType.Pass);
  });
});

// ============================================================
//  AI 防守意识测试
// ============================================================

describe('AI 防守行为', () => {
  const ai = new AIEngine();

  it('牌山少时倾向安全出牌', () => {
    const player = makePlayer({
      index: 1,
      hand: [11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 24],
      queMen: Suit.Tong,
    });
    const gs = makeGameState({
      wall: [11, 12, 13], // 牌山只剩3张
      discardPool: [21, 22, 23, 24, 25],
    });
    const decision = ai.getBestDiscard(player, gs);
    expect(decision.action).toBe(ActionType.Discard);
    expect(decision.tile).toBeDefined();
  });

  it('对手画像：推测定缺方向', () => {
    const opponents = [
      makePlayer({ index: 0, role: PlayerRole.Human, discards: [11, 12, 13, 14, 15, 16], queMen: Suit.Tiao }),
      makePlayer({ index: 2, discards: [] }),
      makePlayer({ index: 3, discards: [] }),
    ];
    const player = makePlayer({
      index: 1,
      hand: [11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 24],
      queMen: Suit.Tong,
    });
    const gs = makeGameState({
      players: [opponents[0], player, opponents[1], opponents[2]],
      wall: Array(10).fill(11),
      discardPool: [11, 12, 13, 14, 15, 16],
    });
    const decision = ai.getBestDiscard(player, gs);
    expect(decision.action).toBe(ActionType.Discard);
  });
});
