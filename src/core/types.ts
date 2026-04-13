/**
 * ============================================================
 *  四川麻将（血战到底）—— 类型定义文件
 *  定义牌的结构、玩家状态、游戏阶段等所有核心类型
 * ============================================================
 */

// ==================== 花色与牌面 ====================

/** 花色枚举：条、筒（二人花色简化版） */
export enum Suit {
  Tiao = 'tiao', // 条
  Tong = 'tong', // 筒
}

/** 牌面值：1~9 */
export type TileValue = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

/**
 * 单张麻将牌
 * 使用 suit + value 唯一标识一种牌（如 wan-3 表示三万）
 * id 用于区分同种牌的不同实例（每种牌有4张）
 */
export interface Tile {
  suit: Suit;
  value: TileValue;
  id: number; // 每张牌的唯一标识（0~107）
}

/**
 * 牌的编码：用一个数字表示一种牌
 * 万: 1~9, 条: 11~19, 筒: 21~29
 * 这种编码方便向听数计算和牌型判断
 */
export type TileCode = number;

/** 花色到编码偏移量的映射 */
export const SUIT_OFFSET: Record<Suit, number> = {
  [Suit.Tiao]: 10,
  [Suit.Tong]: 20,
};

// ==================== 编码工具函数 ====================

/** 将 Tile 转为 TileCode */
export function tileToCode(tile: Tile): TileCode {
  return SUIT_OFFSET[tile.suit] + tile.value;
}

/** 将 TileCode 转为花色和牌面值 */
export function codeToSuitValue(code: TileCode): { suit: Suit; value: TileValue } {
  if (code >= 21 && code <= 29) return { suit: Suit.Tong, value: (code - 20) as TileValue };
  return { suit: Suit.Tiao, value: (code - 10) as TileValue };
}

/** 获取 TileCode 对应的花色 */
export function codeToSuit(code: TileCode): Suit {
  if (code >= 21) return Suit.Tong;
  return Suit.Tiao;
}

/** 获取花色的中文名 */
export function suitName(suit: Suit): string {
  const names: Record<Suit, string> = {
    [Suit.Tiao]: '条',
    [Suit.Tong]: '筒',
  };
  return names[suit];
}

/** 获取牌的中文名（如 "三万"） */
export function tileName(code: TileCode): string {
  const numNames = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const { suit, value } = codeToSuitValue(code);
  return `${numNames[value]}${suitName(suit)}`;
}

// ==================== 副露（碰杠） ====================

/** 副露类型 */
export enum MeldType {
  Peng = 'peng',     // 碰
  MingGang = 'ming_gang',   // 明杠（直杠）—— 别人打出，自己手里有三张
  AnGang = 'an_gang',       // 暗杠 —— 自己摸到第四张
  BuGang = 'bu_gang',       // 补杠（面下杠）—— 已碰的牌摸到第四张
}

/** 一组副露 */
export interface Meld {
  type: MeldType;
  tiles: TileCode[]; // 组成副露的牌编码
  from?: number;     // 来源玩家索引（碰/明杠时记录）
}

// ==================== 杠牌相关 ====================

/** 杠牌结算信息 */
export interface GangSettlement {
  type: MeldType.MingGang | MeldType.AnGang | MeldType.BuGang;
  player: number;   // 杠牌玩家
  from?: number;     // 被杠玩家（明杠时）
  score: number;     // 单人结算分数
}

// ==================== 玩家状态 ====================

/** 玩家角色 */
export enum PlayerRole {
  Human = 'human',
  AI = 'ai',
}

/** 玩家状态 */
export interface PlayerState {
  index: number;          // 玩家座位号（0~3，0为真人）
  role: PlayerRole;
  hand: TileCode[];       // 手牌（编码数组）
  melds: Meld[];          // 副露区（碰、杠的牌）
  discards: TileCode[];   // 出牌记录（该玩家打出的牌）
  queMen: Suit | null;    // 定缺选择的花色（null 表示尚未定缺）
  isHu: boolean;          // 是否已胡牌
  huOrder: number;        // 胡牌顺序（0=未胡，1=第一个胡，2=第二个...）
  score: number;          // 当前积分
  isTing: boolean;        // 是否听牌
}

// ==================== 胡牌相关 ====================

/** 胡牌方式 */
export enum HuType {
  ZiMo = 'zi_mo',       // 自摸
  DianPao = 'dian_pao', // 点炮
}

/** 牌型（番型） */
export enum FanType {
  PingHu = 'ping_hu',           // 平胡（基础胡牌）
  PengPengHu = 'peng_peng_hu', // 碰碰胡（全是刻子/杠子+将）
  QingYiSe = 'qing_yi_se',     // 清一色（只有一种花色）
  QiDui = 'qi_dui',             // 七对子
  JinGouDiao = 'jin_gou_diao', // 金钩钓（全杠/碰，只剩一张牌）
  DaiYaoJiu = 'dai_yao_jiu',   // 带幺九（每组都含1或9）
  QingQiDui = 'qing_qi_dui',   // 清七对（清一色+七对）
  LongQiDui = 'long_qi_dui',   // 龙七对（有四张一样的七对）
  QingDui = 'qing_dui',         // 清碰碰胡（清一色+碰碰胡）
  JiangDui = 'jiang_dui',       // 将对（碰碰胡且全为258）
  MenQing = 'men_qing',         // 门清（无副露，自摸胡）
  TianHu = 'tian_hu',           // 天胡（庄家起手胡）
  DiHu = 'di_hu',               // 地胡（闲家第一次摸牌胡）
}

/** 胡牌结果 */
export interface HuResult {
  canHu: boolean;          // 能否胡牌
  huType?: HuType;         // 自摸/点炮
  fans?: FanType[];        // 包含的番型列表
  totalFan?: number;       // 总番数（用于算分）
  score?: number;          // 最终得分
  winTile?: TileCode;      // 胡的那张牌
}

// ==================== 听牌相关 ====================

/** 听牌信息 */
export interface TingInfo {
  isTing: boolean;          // 是否听牌
  waitTiles: TileCode[];    // 等的牌列表
  /** 每张等牌对应的可能得分和牌型 */
  waitDetails: {
    tile: TileCode;
    fans: FanType[];
    score: number;
    remainCount: number;  // 牌池中还剩多少张
  }[];
}

// ==================== 游戏阶段 ====================

/** 游戏阶段枚举 */
export enum GamePhase {
  Init = 'init',             // 初始化（等待开始）
  Rolling = 'rolling',       // 掷骰子阶段
  Dealing = 'dealing',       // 发牌阶段（动画）
  DingQue = 'ding_que',     // 定缺阶段（已废弃，仅兼容）
  Playing = 'playing',       // 出牌阶段（主循环）
  WaitAction = 'wait_action', // 等待玩家操作（碰/杠/胡）
  Settlement = 'settlement', // 结算阶段
  GameOver = 'game_over',   // 游戏结束
}

// ==================== 玩家可执行的操作 ====================

/** 操作类型 */
export enum ActionType {
  Draw = 'draw',         // 摸牌
  Discard = 'discard',   // 出牌
  Peng = 'peng',         // 碰
  Gang = 'gang',         // 杠（包含明杠、暗杠、补杠）
  Hu = 'hu',             // 胡
  Pass = 'pass',         // 过（跳过碰/杠/胡的机会）
  DingQue = 'ding_que', // 选择定缺花色
}

/** 玩家操作 */
export interface PlayerAction {
  type: ActionType;
  playerIndex: number;
  tile?: TileCode;      // 出的牌 / 碰杠胡的牌
  gangType?: MeldType;  // 杠的类型
  queSuit?: Suit;       // 定缺选择的花色
}

/** 可选操作（提示玩家可以做什么） */
export interface AvailableAction {
  type: ActionType;
  tiles?: TileCode[];   // 可选的牌列表
  gangType?: MeldType;
}

// ==================== 游戏全局状态 ====================

/** 骰子结果 */
export interface DiceResult {
  die1: number;  // 第一个骰子点数 (1-6)
  die2: number;  // 第二个骰子点数 (1-6)
  total: number; // 两个骰子之和
  /** 从哪个方位开始摸牌 (0=庄家, 1=下家, 2=对家, 3=上家) */
  drawSide: number;
  /** 从第几墩开始拿牌 (较小的骰子数+1) */
  startStack: number;
}

/** 牌山分段（四面，每面若干墩，每墩2张） */
export interface WallSegment {
  /** 方位 (0=庄家/下方, 1=右方/下家, 2=上方/对家, 3=左方/上家) */
  side: number;
  /** 此面的牌（按墩排列，每墩2张，从右到左） */
  stacks: [TileCode, TileCode][];
}

/** 游戏主状态 */
export interface GameState {
  /** 当前游戏阶段 */
  phase: GamePhase;

  /** 四个玩家的状态 */
  players: PlayerState[];

  /** 牌山（未摸的牌） */
  wall: TileCode[];

  /** 牌池（所有已打出的牌，用于 AI 推算） */
  discardPool: TileCode[];

  /** 当前轮到的玩家索引 */
  currentPlayerIndex: number;

  /** 庄家索引 */
  dealerIndex: number;

  /** 最后打出的牌及打出者 */
  lastDiscard: { tile: TileCode; playerIndex: number } | null;

  /** 已胡牌人数 */
  huCount: number;

  /** 本局的杠牌结算记录 */
  gangSettlements: GangSettlement[];

  /** 本局的胡牌结算记录（血战到底可能有多人胡） */
  huResults: {
    playerIndex: number;
    huResult: HuResult;
    fromPlayer?: number;
    isSelfDraw: boolean;
    totalScore: number;
  }[];

  /** 每种牌在牌山+手牌中的剩余数量（AI 用于推算） */
  remainingTiles: Map<TileCode, number>;

  /** 回合数 */
  turnCount: number;

  /** 骰子结果 */
  diceResult: DiceResult | null;

  /** 牌山分段（四面） */
  wallSegments: WallSegment[];

  /** PRNG 种子（用于回放/调试，相同 seed 产生相同牌局） */
  seed: number;
}

// ==================== AI 相关类型 ====================

/** AI 出牌决策结果 */
export interface AIDecision {
  action: ActionType;
  tile?: TileCode;       // 要打出/操作的牌
  gangType?: MeldType;   // 杠类型
  queSuit?: Suit;        // 定缺选择
  /** 决策评估分数（用于调试） */
  evaluation: number;
  /** 决策理由（用于调试日志） */
  reason: string;
}

/** AI 对某张牌的评估 */
export interface TileEvaluation {
  tile: TileCode;
  /** 打出此牌后的向听数 */
  shantenAfter: number;
  /** 打出此牌后的有效进张数 */
  acceptCount: number;
  /** 此牌的危险度（0~1，越高越容易点炮） */
  dangerLevel: number;
  /** 综合评分（越高越应该打出） */
  score: number;
}

/** 对手画像（AI 推测对手策略） */
export interface OpponentProfile {
  playerIndex: number;
  /** 推测的定缺花色 */
  inferredQue: Suit | null;
  /** 推测做牌方向（如清一色偏向的花色） */
  inferredTargetSuit: Suit | null;
  /** 是否可能听牌 */
  likelyTing: boolean;
  /** 各花色的危险牌列表 */
  dangerTiles: Map<TileCode, number>; // tile -> 危险度(0~100)
  /** 最近 N 张出牌记录 */
  recentDiscards: TileCode[];
}

// ==================== 结算相关 ====================

/** 单局结算结果 */
export interface RoundSettlement {
  /** 各玩家最终得分变化 */
  scoreChanges: number[];
  /** 胡牌信息（血战到底可能多人胡） */
  huResults: {
    playerIndex: number;
    huResult: HuResult;
    fromPlayer?: number; // 点炮者
    isSelfDraw?: boolean;
    totalScore?: number;  // 本次胡牌的总得分
  }[];
  /** 流局查叫结果 */
  chaJiaoResults?: {
    playerIndex: number;
    isTing: boolean;
    isHuaZhu: boolean;  // 是否花猪（有未打完的缺门牌）
    penalty: number;     // 赔付金额
    waitTiles?: TileCode[];  // 听牌列表（有叫时显示）
  }[];
  /** 杠牌结算汇总 */
  gangResults: GangSettlement[];
}

// ==================== 常量定义 ====================

/** 所有有效的牌编码列表 */
export const ALL_TILE_CODES: TileCode[] = [
  11, 12, 13, 14, 15, 16, 17, 18, 19, // 条
  21, 22, 23, 24, 25, 26, 27, 28, 29, // 筒
];

/** 每种牌的总数量 */
export const TILE_COUNT_PER_TYPE = 4;

/** 总牌数 (2花色 × 9面 × 4张 = 72) */
export const TOTAL_TILES = 72;

/** 玩家总数 */
export const PLAYER_COUNT = 4;

/** 起手牌数（庄家14张，闲家13张） */
export const INITIAL_HAND_SIZE_DEALER = 14;
export const INITIAL_HAND_SIZE_NON_DEALER = 13;

/**
 * 番数对应的基础分
 * 四川麻将常见的计番方式（可根据需要调整）
 */
export const FAN_SCORES: Record<FanType, number> = {
  [FanType.PingHu]: 1,
  [FanType.PengPengHu]: 2,
  [FanType.QingYiSe]: 4,
  [FanType.QiDui]: 4,
  [FanType.JinGouDiao]: 4,
  [FanType.DaiYaoJiu]: 4,
  [FanType.QingQiDui]: 16,
  [FanType.LongQiDui]: 16,
  [FanType.QingDui]: 16,
  [FanType.JiangDui]: 8,
  [FanType.MenQing]: 2,
  [FanType.TianHu]: 16,
  [FanType.DiHu]: 16,
};

/**
 * 将手牌数组转换为计数 Map
 * key: TileCode, value: 该牌出现次数
 */
export function handToCountMap(hand: TileCode[]): Map<TileCode, number> {
  const map = new Map<TileCode, number>();
  for (const code of hand) {
    map.set(code, (map.get(code) || 0) + 1);
  }
  return map;
}

/**
 * 将计数 Map 转回手牌数组
 */
export function countMapToHand(map: Map<TileCode, number>): TileCode[] {
  const hand: TileCode[] = [];
  for (const [code, count] of map) {
    for (let i = 0; i < count; i++) {
      hand.push(code);
    }
  }
  return hand.sort((a, b) => a - b);
}
