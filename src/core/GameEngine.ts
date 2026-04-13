/**
 * ============================================================
 *  四川麻将（血战到底）—— 规则引擎核心
 *  实现发牌、洗牌、胡牌检查、向听数计算等核心纯函数
 *  所有函数均为纯函数，不依赖外部状态
 * ============================================================
 */

import {
  Suit,
  TileCode,
  TileValue,
  Tile,
  Meld,
  MeldType,
  PlayerState,
  PlayerRole,
  GameState,
  GamePhase,
  HuResult,
  HuType,
  FanType,
  TingInfo,
  GangSettlement,
  RoundSettlement,
  AvailableAction,
  ActionType,
  DiceResult,
  WallSegment,
  ALL_TILE_CODES,
  TILE_COUNT_PER_TYPE,
  TOTAL_TILES,
  PLAYER_COUNT,
  INITIAL_HAND_SIZE_DEALER,
  INITIAL_HAND_SIZE_NON_DEALER,
  FAN_SCORES,
  tileToCode,
  codeToSuit,
  codeToSuitValue,
  handToCountMap,
  countMapToHand,
  SUIT_OFFSET,
} from './types';

import { PRNG } from './PRNG';

// ============================================================
//  第一部分：洗牌 & 发牌
// ============================================================

/**
 * 生成完整的108张牌库
 * 万(1~9) × 4 + 条(11~19) × 4 + 筒(21~29) × 4 = 108张
 */
export function createFullDeck(): TileCode[] {
  const deck: TileCode[] = [];
  for (const code of ALL_TILE_CODES) {
    for (let i = 0; i < TILE_COUNT_PER_TYPE; i++) {
      deck.push(code);
    }
  }
  return deck;
}

/**
 * Fisher-Yates 洗牌算法
 * 保证每种排列等概率出现
 * @param deck 原始牌组
 * @param rng  可选 PRNG 实例，不传则使用 Math.random()
 */
export function shuffleDeck(deck: TileCode[], rng?: PRNG): TileCode[] {
  const rand = rng ? () => rng.random() : Math.random;
  const shuffled = [...deck];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

/**
 * 掷骰子
 * 返回两个骰子的结果和推算的抓牌方位、起始墩
 * @param dealerIndex 庄家索引
 * @param rng 可选 PRNG 实例，不传则使用 Math.random()
 */
export function rollDice(dealerIndex: number, rng?: PRNG): DiceResult {
  const rand = rng ? () => rng.random() : Math.random;
  const die1 = Math.floor(rand() * 6) + 1;
  const die2 = Math.floor(rand() * 6) + 1;
  const total = die1 + die2;

  // 从庄家开始逆时针数方位:
  // total % 4: 1,5,9→庄家(0); 2,6,10→下家(1); 3,7,11→对家(2); 4,8,12→上家(3)
  const drawSideOffset = ((total - 1) % 4);
  const drawSide = (dealerIndex + drawSideOffset) % PLAYER_COUNT;

  // 较小的骰子数为x，从右边起留x墩，从第x+1墩开始拿
  const startStack = Math.min(die1, die2);

  return { die1, die2, total, drawSide, startStack };
}

/**
 * 构建四面牌山（每面若干墩，每墩2张上下叠放）
 * 72张牌 = 36墩 = 每面9墩
 */
export function buildWallSegments(deck: TileCode[]): WallSegment[] {
  const stacksPerSide = Math.ceil(deck.length / 2 / PLAYER_COUNT); // 9
  const segments: WallSegment[] = [];
  let idx = 0;

  for (let side = 0; side < PLAYER_COUNT; side++) {
    const stacks: [TileCode, TileCode][] = [];
    for (let s = 0; s < stacksPerSide && idx + 1 < deck.length; s++) {
      stacks.push([deck[idx], deck[idx + 1]]);
      idx += 2;
    }
    segments.push({ side, stacks });
  }

  return segments;
}

/**
 * 按照真实麻将规则从牌山中抓牌
 * @param segments 牌山分段
 * @param diceResult 骰子结果
 * @param dealerIndex 庄家索引
 * @returns 按抓牌顺序排列的所有牌 + 更新后的牌山分段
 */
export function drawFromWall(
  segments: WallSegment[],
  diceResult: DiceResult,
): { drawOrder: TileCode[]; remainingSegments: WallSegment[] } {
  // 深拷贝牌山
  const segs = segments.map(s => ({
    ...s,
    stacks: s.stacks.map(st => [...st] as [TileCode, TileCode]),
  }));

  // 从 drawSide 的牌山、右边起跳过 startStack 墩，从第 startStack+1 墩开始
  const drawSide = diceResult.drawSide;
  const skipStacks = diceResult.startStack;

  // 构建线性抓牌序列（从开牌位置开始，逆时针绕一圈）
  // 每面的牌从右到左排列（index 0 = 最右墩）
  // 开牌后，从开牌位置向左取牌
  const allStacks: { side: number; stackIdx: number; tiles: [TileCode, TileCode] }[] = [];

  // 从 drawSide 开始，逆时针排列所有墩
  for (let offset = 0; offset < PLAYER_COUNT; offset++) {
    const sideIdx = (drawSide + offset) % PLAYER_COUNT;
    const seg = segs[sideIdx];
    if (offset === 0) {
      // 开牌面：从右数跳过 skipStacks 墩，从第 skipStacks 索引开始
      for (let i = skipStacks; i < seg.stacks.length; i++) {
        allStacks.push({ side: sideIdx, stackIdx: i, tiles: seg.stacks[i] });
      }
    } else {
      // 其他面：从右(index 0)开始全部取
      for (let i = 0; i < seg.stacks.length; i++) {
        allStacks.push({ side: sideIdx, stackIdx: i, tiles: seg.stacks[i] });
      }
    }
  }

  // 补上 drawSide 的被跳过的墩（跳牌用的尾部牌）
  const tailStacks: { side: number; stackIdx: number; tiles: [TileCode, TileCode] }[] = [];
  {
    const seg = segs[drawSide];
    // 被跳过的墩是 index 0 到 skipStacks-1（右边起的前几墩）
    for (let i = 0; i < skipStacks && i < seg.stacks.length; i++) {
      tailStacks.push({ side: drawSide, stackIdx: i, tiles: seg.stacks[i] });
    }
  }

  // 抓牌顺序：每次取2墩（4张），先取上层再取下层
  const drawOrder: TileCode[] = [];

  for (const stack of allStacks) {
    // 每墩上层(index 0)先，下层(index 1)后
    drawOrder.push(stack.tiles[0]);
    drawOrder.push(stack.tiles[1]);
  }
  for (const stack of tailStacks) {
    drawOrder.push(stack.tiles[0]);
    drawOrder.push(stack.tiles[1]);
  }

  return { drawOrder, remainingSegments: segs };
}

/**
 * 发牌：给四个玩家发初始手牌
 * 庄家14张（多摸一张，直接出牌），闲家13张
 * @returns 发牌后的游戏状态
 */
export function dealCards(dealerIndex: number, diceResult?: DiceResult, rng?: PRNG): GameState {
  const deck = shuffleDeck(createFullDeck(), rng);

  // 构建牌山分段
  const wallSegments = buildWallSegments(deck);

  // 掷骰子（如果没有传入）
  const dice = diceResult || rollDice(dealerIndex, rng);

  // 按照真实规则从牌山抓牌
  const { drawOrder } = drawFromWall(wallSegments, dice);

  // 按照麻将规则发牌：庄家先每人4张×3轮=12张，然后庄家跳牌拿2张（共14张），其余各拿1张（共13张）
  const players: PlayerState[] = [];
  for (let i = 0; i < PLAYER_COUNT; i++) {
    players.push({
      index: i,
      role: i === 0 ? PlayerRole.Human : PlayerRole.AI,
      hand: [],
      melds: [],
      discards: [],
      queMen: null,
      isHu: false,
      huOrder: 0,
      score: 0,
      isTing: false,
    });
  }

  let drawIdx = 0;

  // 3轮，每轮每人4张（按逆时针从庄家开始）
  for (let round = 0; round < 3; round++) {
    for (let offset = 0; offset < PLAYER_COUNT; offset++) {
      const playerIdx = (dealerIndex + offset) % PLAYER_COUNT;
      for (let k = 0; k < 4; k++) {
        if (drawIdx < drawOrder.length) {
          players[playerIdx].hand.push(drawOrder[drawIdx++]);
        }
      }
    }
  }

  // 跳牌：庄家拿2张，其他各拿1张
  // 庄家先拿第1张和第3张（跳着拿），其余按顺序各1张
  if (drawIdx < drawOrder.length) {
    players[dealerIndex].hand.push(drawOrder[drawIdx++]); // 庄家第1张
  }
  for (let offset = 1; offset < PLAYER_COUNT; offset++) {
    const playerIdx = (dealerIndex + offset) % PLAYER_COUNT;
    if (drawIdx < drawOrder.length) {
      players[playerIdx].hand.push(drawOrder[drawIdx++]);
    }
  }
  if (drawIdx < drawOrder.length) {
    players[dealerIndex].hand.push(drawOrder[drawIdx++]); // 庄家跳牌第2张
  }

  // 手牌排序
  for (const p of players) {
    p.hand.sort((a, b) => a - b);
  }

  // 牌山 = 剩余未发的牌
  const wall = drawOrder.slice(drawIdx);

  // 计算剩余牌数量
  const remainingTiles = new Map<TileCode, number>();
  for (const code of wall) {
    remainingTiles.set(code, (remainingTiles.get(code) || 0) + 1);
  }

  // 更新牌山分段：标记已取走的牌
  // 简化处理：重新用剩余牌构建分段
  const remainingSegments = buildWallSegments(wall);

  return {
    phase: GamePhase.Playing,
    players,
    wall,
    discardPool: [],
    currentPlayerIndex: dealerIndex,
    dealerIndex,
    lastDiscard: null,
    huCount: 0,
    gangSettlements: [],
    huResults: [],
    remainingTiles,
    turnCount: 0,
    diceResult: dice,
    wallSegments: remainingSegments,
    seed: rng ? rng.getSeed() : 0,
  };
}

// ============================================================
//  第二部分：定缺逻辑
// ============================================================

/**
 * 智能推荐定缺花色
 * 选择手牌中"最弱"的花色（张数最少、牌力最差）
 * 用于 AI 自动定缺，也可作为真人玩家的推荐
 */
export function recommendQueMen(hand: TileCode[]): Suit {
  const suitInfo: Record<Suit, { count: number; score: number }> = {
    [Suit.Tiao]: { count: 0, score: 0 },
    [Suit.Tong]: { count: 0, score: 0 },
  };

  // 统计各花色的牌数和"牌力值"
  for (const code of hand) {
    const suit = codeToSuit(code);
    const { value } = codeToSuitValue(code);
    suitInfo[suit].count += 1;
    // 牌力评估：中间牌（3~7）比边张（1,2,8,9）更有价值
    // 因为中间牌可组成更多顺子
    const positionScore = value >= 3 && value <= 7 ? 2 : 1;
    suitInfo[suit].score += positionScore;
  }

  // 统计各花色中的对子/刻子（成型度）
  const countMap = handToCountMap(hand);
  for (const [code, count] of countMap) {
    const suit = codeToSuit(code);
    if (count >= 2) suitInfo[suit].score += count * 2; // 对子/刻子加分
  }

  // 检查顺子潜力
  for (const suit of [Suit.Tiao, Suit.Tong]) {
    const offset = SUIT_OFFSET[suit];
    for (let v = 1; v <= 7; v++) {
      const c1 = countMap.get(offset + v) || 0;
      const c2 = countMap.get(offset + v + 1) || 0;
      const c3 = countMap.get(offset + v + 2) || 0;
      if (c1 > 0 && c2 > 0 && c3 > 0) {
        suitInfo[suit].score += 5; // 已成顺子大加分
      } else if ((c1 > 0 && c2 > 0) || (c2 > 0 && c3 > 0)) {
        suitInfo[suit].score += 2; // 搭子加分
      }
    }
  }

  // 选择综合分最低的花色作为缺门
  let minSuit = Suit.Tiao;
  let minScore = Infinity;

  for (const suit of [Suit.Tiao, Suit.Tong]) {
    // 综合分 = 牌力分 + 数量权重
    const totalScore = suitInfo[suit].score + suitInfo[suit].count * 3;
    if (totalScore < minScore) {
      minScore = totalScore;
      minSuit = suit;
    }
  }

  return minSuit;
}

// ============================================================
//  第三部分：向听数计算（Shanten Number）
// ============================================================

/**
 * 向听数（Shanten Number）：
 * 表示距离听牌还需要多少步
 * - 向听数 = -1 → 已经胡牌
 * - 向听数 = 0  → 听牌状态
 * - 向听数 = 1  → 还差一步听牌
 * - 向听数 = N  → 还差 N 步听牌
 *
 * 四川麻将标准胡牌形式：
 * N 个面子（顺子或刻子）+ 1 个雀头（对子）
 * 特殊形式：七对子
 */

/**
 * 计算手牌的向听数（核心算法）
 * 采用递归拆牌法，尝试所有可能的拆牌方式
 * @param hand 手牌编码数组（不含副露）
 * @param meldCount 已有的副露数量
 * @returns 最小向听数
 */
export function calculateShanten(hand: TileCode[], meldCount: number = 0): number {
  const countMap = new Map<TileCode, number>();
  for (const code of hand) {
    countMap.set(code, (countMap.get(code) || 0) + 1);
  }

  // 普通胡牌形式的向听数
  const normalShanten = calcNormalShanten(countMap, meldCount);

  // 七对子的向听数（仅在无副露时判断）
  const qiduiShanten = meldCount === 0 ? calcQiDuiShanten(countMap) : Infinity;

  return Math.min(normalShanten, qiduiShanten);
}

/**
 * 计算普通胡牌形式的向听数
 * 公式：向听数 = 2 * (4 - meldCount - 面子数) - 搭子数 - 雀头数
 * 其中搭子包括：对子（未作雀头）、两面搭、嵌张搭
 */
function calcNormalShanten(countMap: Map<TileCode, number>, meldCount: number): number {
  // 需要的面子数
  const needMentsu = 4 - meldCount;
  let bestShanten = Infinity;

  // 枚举所有可能的雀头
  const codes = Array.from(countMap.keys()).sort((a, b) => a - b);

  // 不选雀头的情况（暂时无雀头）
  const result1 = extractMentsu(new Map(countMap), needMentsu, 0, false);
  const shanten1 = 2 * (needMentsu - result1.mentsuCount) - result1.partialCount;
  bestShanten = Math.min(bestShanten, shanten1);

  // 选雀头的情况
  for (const code of codes) {
    const count = countMap.get(code)!;
    if (count >= 2) {
      const mapCopy = new Map(countMap);
      mapCopy.set(code, count - 2);
      if (mapCopy.get(code) === 0) mapCopy.delete(code);

      const result2 = extractMentsu(mapCopy, needMentsu, 0, true);
      const shanten2 = 2 * (needMentsu - result2.mentsuCount) - result2.partialCount - 1;
      bestShanten = Math.min(bestShanten, shanten2);
    }
  }

  return bestShanten;
}

/**
 * 递归提取面子和搭子
 * @param countMap 当前剩余手牌计数
 * @param maxMentsu 最多还能提取的面子数
 * @param startCode 搜索起始编码（避免重复搜索）
 * @param hasJantou 是否已有雀头
 * @returns 面子数和搭子数
 */
function extractMentsu(
  countMap: Map<TileCode, number>,
  maxMentsu: number,
  startCode: number,
  hasJantou: boolean
): { mentsuCount: number; partialCount: number } {
  if (maxMentsu <= 0) {
    // 已无法提取更多面子，数剩余搭子
    return { mentsuCount: 0, partialCount: countPartials(countMap) };
  }

  let best = { mentsuCount: 0, partialCount: countPartials(countMap) };

  const codes = Array.from(countMap.keys()).filter(c => c >= startCode).sort((a, b) => a - b);

  for (const code of codes) {
    const count = countMap.get(code);
    if (!count || count <= 0) continue;

    // 尝试提取刻子（三张相同的牌）
    if (count >= 3) {
      const mapCopy = new Map(countMap);
      mapCopy.set(code, count - 3);
      if (mapCopy.get(code) === 0) mapCopy.delete(code);

      const result = extractMentsu(mapCopy, maxMentsu - 1, code, hasJantou);
      const candidate = {
        mentsuCount: result.mentsuCount + 1,
        partialCount: result.partialCount,
      };
      if (compareMentsu(candidate, best) > 0) {
        best = candidate;
      }
    }

    // 尝试提取顺子（三张连续的牌，同花色）
    const suit = codeToSuit(code);
    const { value } = codeToSuitValue(code);
    if (value <= 7) {
      const code2 = code + 1;
      const code3 = code + 2;
      // 确保三张牌同花色
      if (codeToSuit(code2) === suit && codeToSuit(code3) === suit) {
        const count2 = countMap.get(code2) || 0;
        const count3 = countMap.get(code3) || 0;
        if (count2 > 0 && count3 > 0) {
          const mapCopy = new Map(countMap);
          mapCopy.set(code, count - 1);
          mapCopy.set(code2, count2 - 1);
          mapCopy.set(code3, count3 - 1);
          if (mapCopy.get(code) === 0) mapCopy.delete(code);
          if (mapCopy.get(code2) === 0) mapCopy.delete(code2);
          if (mapCopy.get(code3) === 0) mapCopy.delete(code3);

          const result = extractMentsu(mapCopy, maxMentsu - 1, code, hasJantou);
          const candidate = {
            mentsuCount: result.mentsuCount + 1,
            partialCount: result.partialCount,
          };
          if (compareMentsu(candidate, best) > 0) {
            best = candidate;
          }
        }
      }
    }
  }

  return best;
}

/**
 * 计算搭子数（对子、两面搭、嵌张搭）
 * 搭子 = 差一张就能成面子的两张牌
 */
function countPartials(countMap: Map<TileCode, number>): number {
  const mapCopy = new Map(countMap);
  let partials = 0;

  const codes = Array.from(mapCopy.keys()).sort((a, b) => a - b);

  for (const code of codes) {
    const count = mapCopy.get(code) || 0;
    if (count <= 0) continue;

    // 对子搭子
    if (count >= 2) {
      mapCopy.set(code, count - 2);
      partials++;
      continue; // 优先消耗对子
    }

    // 两面搭 / 顺子搭
    const suit = codeToSuit(code);
    const { value } = codeToSuitValue(code);

    // 相邻牌搭子 (如 23, 可等 1 或 4)
    if (value <= 8) {
      const nextCode = code + 1;
      if (codeToSuit(nextCode) === suit) {
        const nextCount = mapCopy.get(nextCode) || 0;
        if (nextCount > 0) {
          mapCopy.set(code, (mapCopy.get(code) || 0) - 1);
          mapCopy.set(nextCode, nextCount - 1);
          partials++;
          continue;
        }
      }
    }

    // 嵌张搭子 (如 24, 等 3)
    if (value <= 7) {
      const skipCode = code + 2;
      if (codeToSuit(skipCode) === suit) {
        const skipCount = mapCopy.get(skipCode) || 0;
        if (skipCount > 0) {
          mapCopy.set(code, (mapCopy.get(code) || 0) - 1);
          mapCopy.set(skipCode, skipCount - 1);
          partials++;
          continue;
        }
      }
    }
  }

  return partials;
}

/** 比较两个面子+搭子组合的优劣 */
function compareMentsu(
  a: { mentsuCount: number; partialCount: number },
  b: { mentsuCount: number; partialCount: number }
): number {
  // 面子数优先
  if (a.mentsuCount !== b.mentsuCount) return a.mentsuCount - b.mentsuCount;
  // 面子数相同则比搭子数
  return a.partialCount - b.partialCount;
}

/**
 * 七对子向听数
 * 七对子 = 7个对子
 * 向听数 = 6 - 对子数
 */
function calcQiDuiShanten(countMap: Map<TileCode, number>): number {
  let pairCount = 0;
  for (const count of countMap.values()) {
    pairCount += Math.floor(count / 2);
  }
  return 6 - pairCount;
}

// ============================================================
//  第四部分：胡牌检查
// ============================================================

/**
 * 检查手牌是否可以胡牌
 * @param hand 手牌
 * @param melds 副露
 * @param winTile 胡的那张牌
 * @param queMen 定缺花色
 * @param isSelfDraw 是否自摸
 * @returns 胡牌结果
 */
export function checkHu(
  hand: TileCode[],
  melds: Meld[],
  winTile: TileCode,
  queMen: Suit | null,
  isSelfDraw: boolean
): HuResult {
  // 规则1：手牌中不能有缺门花色的牌（无定缺时跳过）
  if (queMen && hand.some(code => codeToSuit(code) === queMen)) {
    return { canHu: false };
  }

  // 将胡牌加入手牌进行判断
  const fullHand = [...hand, winTile].sort((a, b) => a - b);
  const countMap = handToCountMap(fullHand);

  // 检查是否能拆成 N面子 + 1雀头 的形式
  const canNormal = checkNormalHu(countMap);
  // 检查七对子
  const canQiDui = melds.length === 0 && checkQiDuiHu(countMap);

  if (!canNormal && !canQiDui) {
    return { canHu: false };
  }

  // 识别番型
  const fans = identifyFans(fullHand, melds, winTile, queMen, isSelfDraw, canQiDui);

  // 如果没有任何番型也不能胡（四川麻将需要至少有番）
  // 注：平胡就是基础番，通常默认算1番
  if (fans.length === 0) {
    fans.push(FanType.PingHu);
  }

  // 计算总得分（番型得分相乘）
  const totalFan = calculateTotalFan(fans);

  return {
    canHu: true,
    huType: isSelfDraw ? HuType.ZiMo : HuType.DianPao,
    fans,
    totalFan,
    score: totalFan,
    winTile,
  };
}

/**
 * 检查普通胡牌形式：N面子 + 1雀头
 * 使用递归拆牌法
 */
function checkNormalHu(countMap: Map<TileCode, number>): boolean {
  const codes = Array.from(countMap.keys()).sort((a, b) => a - b);

  // 枚举雀头
  for (const code of codes) {
    const count = countMap.get(code)!;
    if (count < 2) continue;

    const mapCopy = new Map(countMap);
    mapCopy.set(code, count - 2);
    if (mapCopy.get(code) === 0) mapCopy.delete(code);

    if (canSplitToMentsu(mapCopy)) {
      return true;
    }
  }

  return false;
}

/**
 * 尝试将牌全部拆成面子（顺子或刻子）
 * 贪心 + 递归
 */
function canSplitToMentsu(countMap: Map<TileCode, number>): boolean {
  // 找到第一个有牌的编码
  const codes = Array.from(countMap.keys()).sort((a, b) => a - b);
  let firstCode: TileCode | null = null;

  for (const code of codes) {
    if ((countMap.get(code) || 0) > 0) {
      firstCode = code;
      break;
    }
  }

  // 全部拆完 = 胡牌成功
  if (firstCode === null) return true;

  const count = countMap.get(firstCode)!;

  // 尝试刻子
  if (count >= 3) {
    const mapCopy = new Map(countMap);
    mapCopy.set(firstCode, count - 3);
    if (mapCopy.get(firstCode) === 0) mapCopy.delete(firstCode);
    if (canSplitToMentsu(mapCopy)) return true;
  }

  // 尝试顺子
  const suit = codeToSuit(firstCode);
  const { value } = codeToSuitValue(firstCode);
  if (value <= 7) {
    const code2 = firstCode + 1;
    const code3 = firstCode + 2;
    if (codeToSuit(code2) === suit && codeToSuit(code3) === suit) {
      const count2 = countMap.get(code2) || 0;
      const count3 = countMap.get(code3) || 0;
      if (count2 > 0 && count3 > 0) {
        const mapCopy = new Map(countMap);
        mapCopy.set(firstCode, count - 1);
        mapCopy.set(code2, count2 - 1);
        mapCopy.set(code3, count3 - 1);
        if (mapCopy.get(firstCode) === 0) mapCopy.delete(firstCode);
        if (mapCopy.get(code2) === 0) mapCopy.delete(code2);
        if (mapCopy.get(code3) === 0) mapCopy.delete(code3);
        if (canSplitToMentsu(mapCopy)) return true;
      }
    }
  }

  return false;
}

/**
 * 检查七对子胡牌：7个对子
 */
function checkQiDuiHu(countMap: Map<TileCode, number>): boolean {
  let pairCount = 0;
  for (const count of countMap.values()) {
    if (count % 2 !== 0) return false; // 有单张就不行
    pairCount += count / 2;
  }
  return pairCount === 7;
}

// ============================================================
//  第五部分：番型识别
// ============================================================

/**
 * 识别胡牌包含的所有番型
 */
function identifyFans(
  fullHand: TileCode[],
  melds: Meld[],
  winTile: TileCode,
  queMen: Suit,
  isSelfDraw: boolean,
  isQiDui: boolean
): FanType[] {
  const fans: FanType[] = [];
  const countMap = handToCountMap(fullHand);

  // 收集所有花色
  const allTiles = [...fullHand, ...melds.flatMap(m => m.tiles)];
  const suits = new Set(allTiles.map(t => codeToSuit(t)));

  // ===== 清一色：所有牌（含副露）只有一种花色 =====
  const isQingYiSe = suits.size === 1;
  if (isQingYiSe) fans.push(FanType.QingYiSe);

  // ===== 碰碰胡：全是刻子/杠子 + 雀头（无顺子）=====
  const isPengPengHu = checkPengPengHu(fullHand, melds);
  if (isPengPengHu) fans.push(FanType.PengPengHu);

  // ===== 七对子 =====
  if (isQiDui) {
    fans.push(FanType.QiDui);

    // 龙七对：七对子中有四张一样的（杠子）
    let hasGangInQiDui = false;
    for (const count of countMap.values()) {
      if (count === 4) {
        hasGangInQiDui = true;
        break;
      }
    }
    if (hasGangInQiDui) fans.push(FanType.LongQiDui);

    // 清七对：清一色 + 七对
    if (isQingYiSe) {
      fans.push(FanType.QingQiDui);
    }
  }

  // ===== 金钩钓：手牌只剩一张，其余全是碰/杠 =====
  if (fullHand.length === 2 && melds.length === 4) {
    fans.push(FanType.JinGouDiao);
  }

  // ===== 清碰碰胡：清一色 + 碰碰胡 =====
  if (isQingYiSe && isPengPengHu) {
    fans.push(FanType.QingDui);
  }

  // ===== 带幺九：每组面子/雀头都含1或9 =====
  const isDaiYaoJiu = checkDaiYaoJiu(fullHand, melds);
  if (isDaiYaoJiu) fans.push(FanType.DaiYaoJiu);

  // ===== 将对：碰碰胡且所有牌都是2、5、8 =====
  if (isPengPengHu) {
    const isJiangDui = allTiles.every(t => {
      const { value } = codeToSuitValue(t);
      return value === 2 || value === 5 || value === 8;
    });
    if (isJiangDui) fans.push(FanType.JiangDui);
  }

  // ===== 门清：无副露且自摸 =====
  if (melds.length === 0 && isSelfDraw) {
    fans.push(FanType.MenQing);
  }

  // 如果没有特殊番型，默认平胡
  if (fans.length === 0) {
    fans.push(FanType.PingHu);
  }

  return fans;
}

/**
 * 检查碰碰胡：手牌 + 副露全部由刻子/杠子 + 一个雀头组成
 */
function checkPengPengHu(hand: TileCode[], melds: Meld[]): boolean {
  // 副露必须全是碰或杠
  for (const meld of melds) {
    if (meld.type !== MeldType.Peng && meld.type !== MeldType.MingGang &&
        meld.type !== MeldType.AnGang && meld.type !== MeldType.BuGang) {
      return false;
    }
  }

  // 手牌拆分：应该全是刻子 + 一个对子
  const countMap = handToCountMap(hand);
  let pairCount = 0;

  for (const count of countMap.values()) {
    if (count === 2) {
      pairCount++;
    } else if (count !== 3 && count !== 0) {
      return false; // 有非刻子/对子的存在
    }
  }

  return pairCount === 1; // 恰好一个对子（雀头）
}

/**
 * 检查带幺九：每一组面子/雀头都包含1或9
 * 正确实现：需要递归拆牌，验证拆出的每组面子和雀头中都至少有一张幺九牌
 */
function checkDaiYaoJiu(hand: TileCode[], melds: Meld[]): boolean {
  // 1. 检查副露中每组是否含幺九
  for (const meld of melds) {
    const hasYaoJiu = meld.tiles.some(t => {
      const { value } = codeToSuitValue(t);
      return value === 1 || value === 9;
    });
    if (!hasYaoJiu) return false;
  }

  // 2. 检查手牌拆分后每组面子/雀头是否都含幺九
  //    使用递归拆牌法：枚举雀头 → 拆面子 → 验证每组
  const countMap = handToCountMap(hand);
  const codes = Array.from(countMap.keys()).sort((a, b) => a - b);

  for (const code of codes) {
    const count = countMap.get(code)!;
    if (count < 2) continue;

    // 枚举雀头
    const { value: pairVal } = codeToSuitValue(code);
    const pairHasYaoJiu = pairVal === 1 || pairVal === 9;

    const mapCopy = new Map(countMap);
    mapCopy.set(code, count - 2);
    if (mapCopy.get(code) === 0) mapCopy.delete(code);

    // 递归拆面子并收集每组
    const groups: TileCode[][] = [];
    if (splitMentsuCollect(mapCopy, groups) && pairHasYaoJiu) {
      // 验证每组面子都含幺九
      const allGroupsHaveYaoJiu = groups.every(group =>
        group.some(t => {
          const { value } = codeToSuitValue(t);
          return value === 1 || value === 9;
        })
      );
      if (allGroupsHaveYaoJiu) return true;
    }
  }

  // 3. 七对子形式的带幺九：每对都含幺九
  if (hand.length === 14 && melds.length === 0) {
    const cm = handToCountMap(hand);
    let isPairs = true;
    for (const count of cm.values()) {
      if (count !== 2 && count !== 4) { isPairs = false; break; }
    }
    if (isPairs) {
      const allPairsYaoJiu = Array.from(cm.keys()).every(t => {
        const { value } = codeToSuitValue(t);
        return value === 1 || value === 9;
      });
      if (allPairsYaoJiu) return true;
    }
  }

  return false;
}

/**
 * 递归拆面子并收集每组牌（用于带幺九检查）
 */
function splitMentsuCollect(countMap: Map<TileCode, number>, groups: TileCode[][]): boolean {
  const codes = Array.from(countMap.keys()).sort((a, b) => a - b);
  let firstCode: TileCode | null = null;

  for (const code of codes) {
    if ((countMap.get(code) || 0) > 0) {
      firstCode = code;
      break;
    }
  }

  if (firstCode === null) return true; // 全部拆完

  const count = countMap.get(firstCode)!;

  // 尝试刻子
  if (count >= 3) {
    const mapCopy = new Map(countMap);
    mapCopy.set(firstCode, count - 3);
    if (mapCopy.get(firstCode) === 0) mapCopy.delete(firstCode);
    const newGroups = [...groups, [firstCode, firstCode, firstCode] as TileCode[]];
    if (splitMentsuCollect(mapCopy, newGroups)) {
      groups.length = 0;
      groups.push(...newGroups);
      return true;
    }
  }

  // 尝试顺子
  const suit = codeToSuit(firstCode);
  const { value } = codeToSuitValue(firstCode);
  if (value <= 7) {
    const code2 = (firstCode + 1) as TileCode;
    const code3 = (firstCode + 2) as TileCode;
    if (codeToSuit(code2) === suit && codeToSuit(code3) === suit) {
      const count2 = countMap.get(code2) || 0;
      const count3 = countMap.get(code3) || 0;
      if (count2 > 0 && count3 > 0) {
        const mapCopy = new Map(countMap);
        mapCopy.set(firstCode, count - 1);
        mapCopy.set(code2, count2 - 1);
        mapCopy.set(code3, count3 - 1);
        if (mapCopy.get(firstCode) === 0) mapCopy.delete(firstCode);
        if (mapCopy.get(code2) === 0) mapCopy.delete(code2);
        if (mapCopy.get(code3) === 0) mapCopy.delete(code3);
        const newGroups = [...groups, [firstCode, code2, code3] as TileCode[]];
        if (splitMentsuCollect(mapCopy, newGroups)) {
          groups.length = 0;
          groups.push(...newGroups);
          return true;
        }
      }
    }
  }

  return false;
}

/**
 * 计算总番数
 * 四川麻将番型计分规则：基础分累加后作为倍数
 */
function calculateTotalFan(fans: FanType[]): number {
  let total = 0;
  for (const fan of fans) {
    total += FAN_SCORES[fan] || 0;
  }
  // 最低1番
  return Math.max(total, 1);
}

// ============================================================
//  第六部分：有效进张 & 听牌检查
// ============================================================

/**
 * 计算有效进张（Ukeireru）
 * 有效进张 = 摸到哪些牌可以减少向听数
 * @param hand 手牌
 * @param meldCount 副露数
 * @returns 有效进张列表及其剩余数量
 */
export function calcAcceptTiles(
  hand: TileCode[],
  meldCount: number,
  remainingTiles?: Map<TileCode, number>
): { tile: TileCode; remain: number }[] {
  const currentShanten = calculateShanten(hand, meldCount);
  const result: { tile: TileCode; remain: number }[] = [];

  for (const code of ALL_TILE_CODES) {
    // 如果手牌中已有4张该牌，不可能再摸到
    const handCount = hand.filter(t => t === code).length;
    if (handCount >= 4) continue;

    // 尝试加入该牌后重新计算向听数
    const newHand = [...hand, code];
    const newShanten = calculateShanten(newHand, meldCount);

    if (newShanten < currentShanten) {
      const remain = remainingTiles ? (remainingTiles.get(code) || 0) : (4 - handCount);
      if (remain > 0) {
        result.push({ tile: code, remain });
      }
    }
  }

  return result;
}

/**
 * 检查听牌信息
 * 听牌 = 向听数为0时，等哪些牌可以胡
 */
export function checkTing(
  hand: TileCode[],
  melds: Meld[],
  queMen: Suit | null,
  remainingTiles?: Map<TileCode, number>
): TingInfo {
  const shanten = calculateShanten(hand, melds.length);

  if (shanten > 0) {
    return { isTing: false, waitTiles: [], waitDetails: [] };
  }

  const waitTiles: TileCode[] = [];
  const waitDetails: TingInfo['waitDetails'] = [];

  for (const code of ALL_TILE_CODES) {
    // 缺门的牌不能胡（无定缺时不过滤）
    if (queMen && codeToSuit(code) === queMen) continue;

    // 检查能否以该牌胡牌
    const huResult = checkHu(hand, melds, code, queMen, true);
    if (huResult.canHu) {
      const handCount = hand.filter(t => t === code).length;
      const meldCount = melds.flatMap(m => m.tiles).filter(t => t === code).length;
      const remain = remainingTiles
        ? (remainingTiles.get(code) || 0)
        : Math.max(0, 4 - handCount - meldCount);

      waitTiles.push(code);
      waitDetails.push({
        tile: code,
        fans: huResult.fans || [],
        score: huResult.score || 0,
        remainCount: remain,
      });
    }
  }

  return {
    isTing: waitTiles.length > 0,
    waitTiles,
    waitDetails,
  };
}

// ============================================================
//  第七部分：碰杠检查
// ============================================================

/**
 * 检查玩家可以对某张牌做哪些操作
 * @param player 当前玩家状态
 * @param tile 被打出的牌（或自己摸到的牌）
 * @param isSelfDraw 是否是自己摸到的
 */
export function getAvailableActions(
  player: PlayerState,
  tile: TileCode,
  isSelfDraw: boolean,
  gameState: GameState
): AvailableAction[] {
  const actions: AvailableAction[] = [];
  const hand = player.hand;
  const countMap = handToCountMap(hand);
  const tileCount = countMap.get(tile) || 0;

  // ===== 胡牌检查 =====
  {
    // 自摸时，手牌已包含摸到的牌（drawnTile=tile），需要精确移除它再传给 checkHu
    // 注意：不能用 hand.filter((_, i) => i < hand.length - 1)，因为 sortHand 后牌序已变
    let handForHuCheck: TileCode[];
    if (isSelfDraw) {
      // 精确移除一张 tile（而非假设它在最后位置）
      const idx = hand.indexOf(tile);
      handForHuCheck = idx !== -1
        ? [...hand.slice(0, idx), ...hand.slice(idx + 1)]
        : hand.slice(0, hand.length - 1); // 极端 fallback
    } else {
      handForHuCheck = hand;
    }
    const huResult = checkHu(
      handForHuCheck,
      player.melds,
      tile,
      player.queMen,
      isSelfDraw
    );
    if (huResult.canHu) {
      actions.push({ type: ActionType.Hu, tiles: [tile] });
    }
  }

  // ===== 杠牌检查 =====
  if (isSelfDraw) {
    // 暗杠：手牌中有4张相同的
    for (const [code, count] of countMap) {
      if (count === 4) {
        actions.push({
          type: ActionType.Gang,
          tiles: [code],
          gangType: MeldType.AnGang,
        });
      }
    }

    // 补杠：已碰的牌摸到第四张
    for (const meld of player.melds) {
      if (meld.type === MeldType.Peng) {
        const meldCode = meld.tiles[0];
        if (hand.includes(meldCode)) {
          actions.push({
            type: ActionType.Gang,
            tiles: [meldCode],
            gangType: MeldType.BuGang,
          });
        }
      }
    }
  } else {
    // 明杠：手牌中有3张，别人打出第4张
    if (tileCount === 3) {
      actions.push({
        type: ActionType.Gang,
        tiles: [tile],
        gangType: MeldType.MingGang,
      });
    }

    // 碰：手牌中有2张
    if (tileCount >= 2) {
      actions.push({
        type: ActionType.Peng,
        tiles: [tile],
      });
    }
  }

  return actions;
}

// ============================================================
//  第八部分：杠牌即时结算
// ============================================================

/**
 * 杠牌分数结算（刮风下雨）
 * 基础分 = 5
 * - 明杠（直杠：他人打出第四张）：刮风，引杠者付 1×5=5
 * - 补杠（面下杠：碰后自摸第四张）：刮风，未胡者各付 1×5=5
 * - 暗杠（自摸四张未碰）：下雨，未胡者各付 2×5=10
 */
export function settleGang(
  gangType: MeldType,
  gangPlayer: number,
  fromPlayer: number | undefined,
  players: PlayerState[]
): GangSettlement {
  const BASE_POINT = 5;
  let scorePerPerson = 0;

  switch (gangType) {
    case MeldType.AnGang:
      // 下雨：2倍基础分
      scorePerPerson = 2 * BASE_POINT; // 10
      break;
    case MeldType.MingGang:
      // 刮风：1倍基础分，引杠者一人付
      scorePerPerson = 1 * BASE_POINT; // 5
      break;
    case MeldType.BuGang:
      // 刮风：1倍基础分，未胡者各付
      scorePerPerson = 1 * BASE_POINT; // 5
      break;
  }

  const settlement: GangSettlement = {
    type: gangType,
    player: gangPlayer,
    from: fromPlayer,
    score: scorePerPerson,
  };

  // 暗杠和补杠：其余未胡者各付
  if (gangType === MeldType.AnGang || gangType === MeldType.BuGang) {
    for (let i = 0; i < PLAYER_COUNT; i++) {
      if (i === gangPlayer || players[i].isHu) continue;
      players[i].score -= scorePerPerson;
      players[gangPlayer].score += scorePerPerson;
    }
  }

  // 明杠：引杠者（打出那张牌的人）一人付
  if (gangType === MeldType.MingGang && fromPlayer !== undefined) {
    players[fromPlayer].score -= scorePerPerson;
    players[gangPlayer].score += scorePerPerson;
  }

  return settlement;
}

// ============================================================
//  第九部分：流局查叫 & 花猪结算
// ============================================================

/**
 * 流局查叫结算
 * 规则：
 * 1. 流局时检查所有未胡玩家是否听牌（有叫）
 * 2. 有叫（听牌）= 胜利方，无叫（未听牌）= 失败方
 * 3. 无叫玩家需赔给有叫玩家"最大可能的分数"（查大叫） × 基础分
 * 4. 花猪（手牌中仍有定缺花色的牌）需要顶格赔偿
 * 5. 流局且未听牌的玩家，需退回本局杠牌所得（刮风下雨退回）
 */
export function settleLiuJu(players: PlayerState[], gameState: GameState): RoundSettlement {
  const BASE_POINT = 5;
  const scoreChanges = new Array(PLAYER_COUNT).fill(0);
  const chaJiaoResults: RoundSettlement['chaJiaoResults'] = [];

  // 先判断每个玩家是否听牌、是否花猪
  const playerTingInfo: {
    isTing: boolean;
    isHuaZhu: boolean;
    maxScore: number; // 听牌玩家的最大可能得分（已乘以基础分）
    waitTiles: TileCode[]; // 听哪些牌
  }[] = [];

  for (const player of players) {
    if (player.isHu) {
      // 已胡的玩家不参与流局结算
      playerTingInfo.push({ isTing: true, isHuaZhu: false, maxScore: 0, waitTiles: [] });
      continue;
    }

    // 检查是否花猪（手牌中有定缺花色的牌；无定缺时不可能是花猪）
    const isHuaZhu = player.queMen
      ? player.hand.some(code => codeToSuit(code) === player.queMen)
      : false;

    if (isHuaZhu) {
      playerTingInfo.push({ isTing: false, isHuaZhu: true, maxScore: 0, waitTiles: [] });
      continue;
    }

    // 检查是否听牌（有叫）
    const tingInfo = checkTing(
      player.hand,
      player.melds,
      player.queMen,
      gameState.remainingTiles
    );

    let maxScore = 0;
    if (tingInfo.isTing) {
      // 取最大可能得分 × 基础分
      const maxFan = Math.max(...tingInfo.waitDetails.map(d => d.score), 1);
      maxScore = maxFan * BASE_POINT;
    }

    playerTingInfo.push({
      isTing: tingInfo.isTing,
      isHuaZhu: false,
      maxScore,
      waitTiles: tingInfo.waitTiles,
    });
  }

  // 结算：无叫（未听/花猪）赔给有叫（听牌）玩家
  for (let i = 0; i < PLAYER_COUNT; i++) {
    if (players[i].isHu) continue;

    const info = playerTingInfo[i];
    let totalPenalty = 0;

    if (info.isHuaZhu) {
      // 花猪：赔给所有听牌玩家顶格（最大番型 × 2 的惩罚）
      for (let j = 0; j < PLAYER_COUNT; j++) {
        if (j === i || players[j].isHu) continue;
        const otherInfo = playerTingInfo[j];
        if (otherInfo.isTing) {
          const penalty = otherInfo.maxScore * 2; // 顶格赔偿
          scoreChanges[i] -= penalty;
          scoreChanges[j] += penalty;
          totalPenalty += penalty;
        }
      }
    } else if (!info.isTing) {
      // 无叫（未听牌）：赔给有叫玩家其最大可能得分
      for (let j = 0; j < PLAYER_COUNT; j++) {
        if (j === i || players[j].isHu) continue;
        const otherInfo = playerTingInfo[j];
        if (otherInfo.isTing) {
          scoreChanges[i] -= otherInfo.maxScore;
          scoreChanges[j] += otherInfo.maxScore;
          totalPenalty += otherInfo.maxScore;
        }
      }
    }

    chaJiaoResults!.push({
      playerIndex: i,
      isTing: info.isTing,
      isHuaZhu: info.isHuaZhu,
      penalty: totalPenalty,
      waitTiles: info.waitTiles,
    });
  }

  // 流局退回杠分：未听牌玩家退回本局暗杠(下雨)所得
  for (const gs of gameState.gangSettlements) {
    const gangPlayerInfo = playerTingInfo[gs.player];
    // 暗杠(下雨)的杠主未听牌时需要退回
    if (gs.type === MeldType.AnGang && gangPlayerInfo && !gangPlayerInfo.isTing && !players[gs.player].isHu) {
      for (let k = 0; k < PLAYER_COUNT; k++) {
        if (k === gs.player || players[k].isHu) continue;
        scoreChanges[gs.player] -= gs.score;
        scoreChanges[k] += gs.score;
      }
    }
  }

  return {
    scoreChanges,
    huResults: [],
    chaJiaoResults,
    gangResults: gameState.gangSettlements,
  };
}

// ============================================================
//  第十部分：工具函数
// ============================================================

/**
 * 对手牌进行排序（按花色、牌值排序）
 */
export function sortHand(hand: TileCode[]): TileCode[] {
  return [...hand].sort((a, b) => a - b);
}

/**
 * 检查是否所有玩家都已定缺
 */
export function allPlayersChoseQue(players: PlayerState[]): boolean {
  return players.every(p => p.queMen !== null);
}

/**
 * 获取下一个未胡牌的玩家
 */
export function getNextActivePlayer(
  currentIndex: number,
  players: PlayerState[]
): number {
  let next = (currentIndex + 1) % PLAYER_COUNT;
  let count = 0;
  while (players[next].isHu && count < PLAYER_COUNT) {
    next = (next + 1) % PLAYER_COUNT;
    count++;
  }
  return next;
}

/**
 * 检查游戏是否应该结束
 * 条件：三家胡牌 或 牌山摸完
 */
export function shouldGameEnd(gameState: GameState): boolean {
  // 三家胡牌
  if (gameState.huCount >= 3) return true;
  // 牌山摸完
  if (gameState.wall.length === 0) return true;
  return false;
}

/**
 * 更新牌山剩余牌的计数
 */
export function updateRemainingTiles(
  remaining: Map<TileCode, number>,
  tile: TileCode,
  delta: number
): void {
  const current = remaining.get(tile) || 0;
  remaining.set(tile, Math.max(0, current + delta));
}
