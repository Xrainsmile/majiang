/**
 * GameEngine.ts 单元测试
 * 覆盖：发牌、向听数、胡牌判断、碰杠检查、结算等核心逻辑
 * 注意：去掉万字后，只使用条(11~19)和筒(21~29)
 */
import { describe, it, expect } from 'vitest';
import {
  createFullDeck, shuffleDeck, dealCards, recommendQueMen,
  calculateShanten, checkHu, calcAcceptTiles, checkTing,
  getAvailableActions, settleGang, sortHand, allPlayersChoseQue,
  getNextActivePlayer, shouldGameEnd, updateRemainingTiles,
} from '../core/GameEngine';
import {
  Suit, MeldType, PlayerRole, GamePhase, FanType, HuType,
  ActionType, PlayerState, GameState, Meld, ALL_TILE_CODES,
} from '../core/types';

// ============================================================
//  辅助工具：快速构建测试用手牌
// ============================================================

function makePlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    index: 0, role: PlayerRole.Human, hand: [], melds: [],
    discards: [], queMen: null, isHu: false, huOrder: 0,
    score: 0, isTing: false, ...overrides,
  };
}

function makeGameState(overrides: Partial<GameState> = {}): GameState {
  return {
    phase: GamePhase.Playing,
    players: [makePlayer(), makePlayer({ index: 1, role: PlayerRole.AI }),
              makePlayer({ index: 2, role: PlayerRole.AI }),
              makePlayer({ index: 3, role: PlayerRole.AI })],
    wall: [], discardPool: [], currentPlayerIndex: 0,
    dealerIndex: 0, lastDiscard: null, huCount: 0,
    gangSettlements: [], remainingTiles: new Map(), turnCount: 0,
    ...overrides,
  };
}

// ============================================================
//  发牌 & 洗牌
// ============================================================

describe('createFullDeck', () => {
  it('生成 72 张牌', () => {
    const deck = createFullDeck();
    expect(deck.length).toBe(72);
  });

  it('每种牌恰好 4 张', () => {
    const deck = createFullDeck();
    const countMap = new Map<number, number>();
    for (const code of deck) countMap.set(code, (countMap.get(code) || 0) + 1);
    for (const code of ALL_TILE_CODES) {
      expect(countMap.get(code)).toBe(4);
    }
  });

  it('共 18 种牌', () => {
    const deck = createFullDeck();
    const unique = new Set(deck);
    expect(unique.size).toBe(18);
  });
});

describe('shuffleDeck', () => {
  it('不修改原数组', () => {
    const deck = createFullDeck();
    const copy = [...deck];
    shuffleDeck(deck);
    expect(deck).toEqual(copy);
  });

  it('返回长度不变', () => {
    const deck = createFullDeck();
    expect(shuffleDeck(deck).length).toBe(72);
  });

  it('排序后与原牌库一致', () => {
    const deck = createFullDeck();
    const shuffled = shuffleDeck(deck);
    expect([...shuffled].sort((a, b) => a - b)).toEqual([...deck].sort((a, b) => a - b));
  });
});

describe('dealCards', () => {
  it('庄家 14 张、闲家 13 张', () => {
    const state = dealCards(0);
    expect(state.players[0].hand.length).toBe(14);
    expect(state.players[1].hand.length).toBe(13);
    expect(state.players[2].hand.length).toBe(13);
    expect(state.players[3].hand.length).toBe(13);
  });

  it('牌山剩余 19 张', () => {
    const state = dealCards(0);
    expect(state.wall.length).toBe(19); // 72 - 14 - 13*3
  });

  it('阶段为Playing（无定缺直接开始）', () => {
    expect(dealCards(0).phase).toBe(GamePhase.Playing);
  });

  it('玩家 0 为真人', () => {
    const state = dealCards(0);
    expect(state.players[0].role).toBe(PlayerRole.Human);
    expect(state.players[1].role).toBe(PlayerRole.AI);
  });

  it('所有牌总数恒为 72', () => {
    const state = dealCards(2);
    const allTiles = [
      ...state.players.flatMap(p => p.hand),
      ...state.wall,
    ];
    expect(allTiles.length).toBe(72);
  });

  it('非 0 号庄家时正确分配', () => {
    const state = dealCards(2);
    expect(state.players[2].hand.length).toBe(14);
    expect(state.players[0].hand.length).toBe(13);
    expect(state.dealerIndex).toBe(2);
  });
});

// ============================================================
//  定缺推荐
// ============================================================

describe('recommendQueMen', () => {
  it('选择牌数最少的花色', () => {
    // 3张条，10张筒 → 应该缺条
    const hand = [11, 12, 13, 21, 22, 23, 24, 25, 26, 27, 28, 29, 21];
    expect(recommendQueMen(hand)).toBe(Suit.Tiao);
  });

  it('牌数相同时选牌力更弱的', () => {
    // 3张条(边张11,18,19)，3张筒(中间23,24,25连顺)，加7张填充
    // 条的牌力弱（边张），筒的牌力强（中间连顺）→ 缺条
    const hand = [11, 18, 19, 23, 24, 25, 21, 22, 26, 27, 28, 29, 21];
    expect(recommendQueMen(hand)).toBe(Suit.Tiao);
  });
});

// ============================================================
//  向听数计算 —— 核心测试
// ============================================================

describe('calculateShanten', () => {
  it('已胡牌（标准四面子一雀头）返回 -1', () => {
    // 一二三条 + 四五六条 + 七八九条 + 一一一筒 + 二二筒(雀头)
    const hand = [11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 21, 21, 22, 22];
    expect(calculateShanten(hand)).toBe(-1);
  });

  it('七对子胡牌返回 -1', () => {
    const hand = [11, 11, 13, 13, 15, 15, 17, 17, 21, 21, 23, 23, 25, 25];
    expect(calculateShanten(hand)).toBe(-1);
  });

  it('听牌返回 0', () => {
    // 一二三条 + 四五六条 + 七八九条 + 一一一筒 + 单张二筒
    const hand = [11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 21, 21, 22];
    expect(calculateShanten(hand)).toBe(0);
  });

  it('一向听返回 ≤1', () => {
    const hand = [11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 25, 26];
    expect(calculateShanten(hand)).toBeLessThanOrEqual(1);
  });

  it('含副露时正确计算', () => {
    // 有1组碰，手牌11张
    // 一二三条 + 四五六条 + 七八九条 + 一一筒(雀头) → 刚好胡
    const hand = [11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 21];
    expect(calculateShanten(hand, 1)).toBe(-1);
  });

  it('散牌向听数较高', () => {
    // 条筒交替，无搭子
    const hand = [11, 14, 17, 19, 22, 25, 28, 12, 16, 21, 24, 27, 29];
    expect(calculateShanten(hand)).toBeGreaterThanOrEqual(1);
  });

  it('单张手牌', () => {
    const hand = [11];
    const shanten = calculateShanten(hand, 3);
    expect(shanten).toBeGreaterThanOrEqual(0);
  });
});

// ============================================================
//  胡牌检查
// ============================================================

describe('checkHu', () => {
  it('标准胡牌：四面子一雀头', () => {
    // 一二三条 + 四五六条 + 七八九条 + 一一一筒
    // 胡：二筒（组成对子），缺筒 → 但手里有筒不行
    // 改为：全条子手牌，缺筒
    // 一二三条 + 四五六条 + 七八九条 + 一一条 + 单二条
    // 手牌：[11,12,13,14,15,16,17,18,19,11,11,12] 胡12，缺筒
    const hand = [11, 11, 11, 12, 13, 14, 15, 16, 17, 18, 19, 12, 12];
    const result = checkHu(hand, [], 12, Suit.Tong, true);
    expect(result.canHu).toBe(true);
    expect(result.huType).toBe(HuType.ZiMo);
  });

  it('含缺门花色不能胡', () => {
    // 缺筒，但手牌中有筒子(21) → 不能胡
    const hand = [11, 12, 13, 14, 15, 16, 17, 18, 19, 11, 11, 11, 21];
    const result = checkHu(hand, [], 12, Suit.Tong, true);
    expect(result.canHu).toBe(false);
  });

  it('七对子胡牌', () => {
    // 6对条子 + 单张筒子 → 胡第7个对子
    const hand = [11, 11, 13, 13, 15, 15, 17, 17, 19, 19, 21, 21, 23];
    const result = checkHu(hand, [], 23, Suit.Tiao, true);
    // 缺条但手里有条子 → 不能胡
    // 正确用例：缺条的话不能有条
    const result2 = checkHu([21, 21, 23, 23, 25, 25, 27, 27, 29, 29, 22, 22, 24], [], 24, Suit.Tiao, true);
    expect(result2.canHu).toBe(true);
  });

  it('点炮胡牌', () => {
    const hand = [11, 11, 11, 12, 13, 14, 15, 16, 17, 18, 19, 12, 12];
    const result = checkHu(hand, [], 12, Suit.Tong, false);
    expect(result.canHu).toBe(true);
    expect(result.huType).toBe(HuType.DianPao);
  });

  it('不能胡的牌型', () => {
    // 缺条但手里有条子(11等) → 不能胡
    const hand = [11, 12, 14, 15, 17, 18, 21, 22, 24, 25, 27, 28, 29];
    const result = checkHu(hand, [], 22, Suit.Tiao, true);
    expect(result.canHu).toBe(false);
  });

  // ---------- 番型识别 ----------
  it('识别清一色', () => {
    // 全条子
    const hand = [11, 12, 13, 14, 15, 16, 17, 18, 19, 11, 11, 11, 12];
    const result = checkHu(hand, [], 12, Suit.Tong, true);
    expect(result.canHu).toBe(true);
    expect(result.fans).toContain(FanType.QingYiSe);
  });

  it('识别碰碰胡', () => {
    // 碰了一组(21×3)，手牌: 111条+333条+555条+单张17条，胡17→对子
    const hand2 = [11, 11, 11, 13, 13, 13, 15, 15, 15, 17];
    const melds2: Meld[] = [{ type: MeldType.Peng, tiles: [21, 21, 21] }];
    const result = checkHu(hand2, melds2, 17, Suit.Tong, true);
    expect(result.canHu).toBe(true);
    expect(result.fans).toContain(FanType.PengPengHu);
  });

  it('识别门清自摸', () => {
    // 全条子，缺筒，无副露，自摸
    const hand = [11, 11, 11, 12, 13, 14, 15, 16, 17, 18, 19, 12, 12];
    const result = checkHu(hand, [], 12, Suit.Tong, true);
    expect(result.canHu).toBe(true);
    expect(result.fans).toContain(FanType.MenQing);
  });
});

// ============================================================
//  有效进张 & 听牌
// ============================================================

describe('calcAcceptTiles', () => {
  it('听牌时返回有效进张', () => {
    // 全条子听牌
    const hand = [11, 12, 13, 14, 15, 16, 17, 18, 19, 11, 11, 11, 12];
    const accepts = calcAcceptTiles(hand, 0);
    expect(accepts.length).toBeGreaterThan(0);
  });

  it('已胡牌（向听-1）无进张', () => {
    const hand = [11, 12, 13, 14, 15, 16, 17, 18, 19, 11, 11, 11, 12, 12];
    const accepts = calcAcceptTiles(hand, 0);
    expect(accepts.length).toBe(0);
  });
});

describe('checkTing', () => {
  it('听牌状态正确返回等牌列表', () => {
    // 全条子，缺筒
    const hand = [11, 12, 13, 14, 15, 16, 17, 18, 19, 11, 11, 11, 12];
    const tingInfo = checkTing(hand, [], Suit.Tong);
    expect(tingInfo.isTing).toBe(true);
    expect(tingInfo.waitTiles.length).toBeGreaterThan(0);
    // 不应等筒子（缺门）
    for (const tile of tingInfo.waitTiles) {
      expect(tile).toBeLessThan(21);
    }
  });

  it('非听牌状态返回空', () => {
    // 散牌，缺条但手里有条子(11等)
    const hand = [11, 13, 15, 17, 19, 22, 24, 26, 28, 21, 23, 25, 27];
    const tingInfo = checkTing(hand, [], Suit.Tiao);
    expect(tingInfo.isTing).toBe(false);
    expect(tingInfo.waitTiles.length).toBe(0);
  });
});

// ============================================================
//  碰杠检查
// ============================================================

describe('getAvailableActions', () => {
  const gs = makeGameState();

  it('手牌有2张可碰', () => {
    const player = makePlayer({ hand: [11, 11, 15, 16, 17, 21, 22, 23, 24, 25, 26, 27, 28], queMen: Suit.Tong });
    const actions = getAvailableActions(player, 11, false, gs);
    const pengAction = actions.find(a => a.type === ActionType.Peng);
    expect(pengAction).toBeDefined();
  });

  it('手牌有3张可明杠', () => {
    const player = makePlayer({ hand: [11, 11, 11, 15, 16, 17, 21, 22, 23, 24, 25, 26, 27], queMen: Suit.Tong });
    const actions = getAvailableActions(player, 11, false, gs);
    const gangAction = actions.find(a => a.type === ActionType.Gang && a.gangType === MeldType.MingGang);
    expect(gangAction).toBeDefined();
  });

  it('自摸4张暗杠', () => {
    const player = makePlayer({ hand: [11, 11, 11, 11, 15, 16, 17, 21, 22, 23, 24, 25, 26, 27], queMen: Suit.Tong });
    const actions = getAvailableActions(player, 11, true, gs);
    const gangAction = actions.find(a => a.type === ActionType.Gang && a.gangType === MeldType.AnGang);
    expect(gangAction).toBeDefined();
  });

  it('碰后再摸到可补杠', () => {
    const melds: Meld[] = [{ type: MeldType.Peng, tiles: [15, 15, 15] }];
    const player = makePlayer({
      hand: [11, 12, 13, 15, 21, 22, 23, 24, 25, 26, 27],
      melds,
      queMen: Suit.Tong,
    });
    const actions = getAvailableActions(player, 15, true, gs);
    const gangAction = actions.find(a => a.type === ActionType.Gang && a.gangType === MeldType.BuGang);
    expect(gangAction).toBeDefined();
  });
});

// ============================================================
//  杠牌结算
// ============================================================

describe('settleGang', () => {
  it('暗杠：其余3家各付10分', () => {
    const players = [makePlayer({ index: 0, score: 0 }), makePlayer({ index: 1, score: 0 }),
                     makePlayer({ index: 2, score: 0 }), makePlayer({ index: 3, score: 0 })];
    settleGang(MeldType.AnGang, 0, undefined, players);
    expect(players[0].score).toBe(30);
    expect(players[1].score).toBe(-10);
    expect(players[2].score).toBe(-10);
    expect(players[3].score).toBe(-10);
  });

  it('明杠：点杠者付5分', () => {
    const players = [makePlayer({ index: 0, score: 0 }), makePlayer({ index: 1, score: 0 }),
                     makePlayer({ index: 2, score: 0 }), makePlayer({ index: 3, score: 0 })];
    settleGang(MeldType.MingGang, 0, 2, players);
    expect(players[0].score).toBe(5);
    expect(players[1].score).toBe(0);
    expect(players[2].score).toBe(-5);
    expect(players[3].score).toBe(0);
  });

  it('补杠：其余3家各付5分', () => {
    const players = [makePlayer({ index: 0, score: 0 }), makePlayer({ index: 1, score: 0 }),
                     makePlayer({ index: 2, score: 0 }), makePlayer({ index: 3, score: 0 })];
    settleGang(MeldType.BuGang, 1, undefined, players);
    expect(players[1].score).toBe(15);
    expect(players[0].score).toBe(-5);
    expect(players[2].score).toBe(-5);
    expect(players[3].score).toBe(-5);
  });

  it('已胡玩家不参与暗杠结算', () => {
    const players = [makePlayer({ index: 0, score: 0 }),
                     makePlayer({ index: 1, score: 0, isHu: true }),
                     makePlayer({ index: 2, score: 0 }),
                     makePlayer({ index: 3, score: 0 })];
    settleGang(MeldType.AnGang, 0, undefined, players);
    expect(players[0].score).toBe(20);
    expect(players[1].score).toBe(0);
    expect(players[2].score).toBe(-10);
    expect(players[3].score).toBe(-10);
  });
});

// ============================================================
//  工具函数
// ============================================================

describe('sortHand', () => {
  it('升序排列且不修改原数组', () => {
    const hand = [25, 15, 11, 19, 21, 29];
    const sorted = sortHand(hand);
    expect(sorted).toEqual([11, 15, 19, 21, 25, 29]);
    expect(hand).toEqual([25, 15, 11, 19, 21, 29]);
  });
});

describe('allPlayersChoseQue', () => {
  it('全部定缺返回 true', () => {
    const players = [makePlayer({ queMen: Suit.Tiao }), makePlayer({ queMen: Suit.Tong }),
                     makePlayer({ queMen: Suit.Tiao }), makePlayer({ queMen: Suit.Tong })];
    expect(allPlayersChoseQue(players)).toBe(true);
  });

  it('有未定缺返回 false', () => {
    const players = [makePlayer({ queMen: Suit.Tiao }), makePlayer({ queMen: null }),
                     makePlayer({ queMen: Suit.Tong }), makePlayer({ queMen: Suit.Tiao })];
    expect(allPlayersChoseQue(players)).toBe(false);
  });
});

describe('getNextActivePlayer', () => {
  it('正常轮转', () => {
    const players = [makePlayer(), makePlayer({ index: 1 }), makePlayer({ index: 2 }), makePlayer({ index: 3 })];
    expect(getNextActivePlayer(0, players)).toBe(1);
    expect(getNextActivePlayer(2, players)).toBe(3);
  });

  it('环形轮转 3→0', () => {
    const players = [makePlayer(), makePlayer({ index: 1 }), makePlayer({ index: 2 }), makePlayer({ index: 3 })];
    expect(getNextActivePlayer(3, players)).toBe(0);
  });

  it('跳过已胡玩家', () => {
    const players = [makePlayer(), makePlayer({ index: 1, isHu: true }),
                     makePlayer({ index: 2 }), makePlayer({ index: 3 })];
    expect(getNextActivePlayer(0, players)).toBe(2);
  });

  it('多人已胡时跳过', () => {
    const players = [makePlayer(), makePlayer({ index: 1, isHu: true }),
                     makePlayer({ index: 2, isHu: true }), makePlayer({ index: 3 })];
    expect(getNextActivePlayer(0, players)).toBe(3);
  });
});

describe('shouldGameEnd', () => {
  it('三家胡牌结束', () => {
    const gs = makeGameState({ huCount: 3, wall: [11, 12, 13] });
    expect(shouldGameEnd(gs)).toBe(true);
  });

  it('牌山摸完结束', () => {
    const gs = makeGameState({ huCount: 1, wall: [] });
    expect(shouldGameEnd(gs)).toBe(true);
  });

  it('正常情况继续', () => {
    const gs = makeGameState({ huCount: 1, wall: [11, 12, 13, 14, 15] });
    expect(shouldGameEnd(gs)).toBe(false);
  });
});

describe('updateRemainingTiles', () => {
  it('正常减少', () => {
    const map = new Map([[11, 4]]);
    updateRemainingTiles(map, 11, -1);
    expect(map.get(11)).toBe(3);
  });

  it('不会减到负数', () => {
    const map = new Map([[11, 1]]);
    updateRemainingTiles(map, 11, -5);
    expect(map.get(11)).toBe(0);
  });

  it('新牌从0开始', () => {
    const map = new Map<number, number>();
    updateRemainingTiles(map, 15, -1);
    expect(map.get(15)).toBe(0);
  });
});
