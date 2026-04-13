/**
 * ============================================================
 *  四川麻将（血战到底）—— AI 控制器
 *  实现基于向听数的进攻策略和基于危险度的防守策略
 *  支持多种 AI 个性（激进/保守/平衡），让对局更有趣
 * ============================================================
 */

import {
  Suit, TileCode, Meld, MeldType, PlayerState, GameState,
  ActionType, AIDecision, TileEvaluation, OpponentProfile,
  AvailableAction, ALL_TILE_CODES, codeToSuit, codeToSuitValue,
  handToCountMap, tileName, SUIT_OFFSET,
} from './types';

import {
  calculateShanten, calcAcceptTiles, checkTing, checkHu, recommendQueMen,
} from './GameEngine';

import { estimateRemainingTiles } from './TileTracker';

// ============================================================
//  AI 策略参数
// ============================================================

interface AIConfig {
  attackWeight: number;        // 进攻权重 0~1
  defenseWeight: number;       // 防守权重 0~1
  dangerThreshold: number;     // 危险牌阈值
  enableProfiling: boolean;    // 启用对手画像
  lateGameDefenseMultiplier: number; // 后期防守加权
}

// ============================================================
//  AI 个性系统
// ============================================================

/** AI 个性类型 */
export type AIPersonalityType = 'aggressive' | 'conservative' | 'balanced';

/** AI 个性配置（基于 AIConfig + 额外行为参数） */
export interface AIPersonality {
  type: AIPersonalityType;
  name: string;         // 中文名称（展示用）
  config: AIConfig;
  /** 碰牌积极性：向听可退步几步仍碰（0=不退步, 1=允许退步1） */
  pengTolerance: number;
  /** 杠牌激进度：明杠/补杠是否更激进 */
  gangAggression: number;
  /** 清一色偏好加成（越高越倾向做清一色） */
  qingYiSeBonus: number;
  /** 碰碰胡偏好加成 */
  pengPengBonus: number;
}

/** 激进型 —— "莽夫"：猛攻速攻，大牌优先，防守薄弱 */
const AGGRESSIVE_PERSONALITY: AIPersonality = {
  type: 'aggressive',
  name: '激进型',
  config: {
    attackWeight: 0.85,
    defenseWeight: 0.15,
    dangerThreshold: 0.9,
    enableProfiling: true,
    lateGameDefenseMultiplier: 1.1,
  },
  pengTolerance: 1,
  gangAggression: 1.5,
  qingYiSeBonus: 15,
  pengPengBonus: 10,
};

/** 保守型 —— "乌龟"：安全第一，小胡为主，极少冒险 */
const CONSERVATIVE_PERSONALITY: AIPersonality = {
  type: 'conservative',
  name: '保守型',
  config: {
    attackWeight: 0.5,
    defenseWeight: 0.5,
    dangerThreshold: 0.55,
    enableProfiling: true,
    lateGameDefenseMultiplier: 1.8,
  },
  pengTolerance: 0,
  gangAggression: 0.5,
  qingYiSeBonus: 0,
  pengPengBonus: 0,
};

/** 平衡型 —— "老手"：攻守兼备，伺机而动 */
const BALANCED_PERSONALITY: AIPersonality = {
  type: 'balanced',
  name: '平衡型',
  config: {
    attackWeight: 0.65,
    defenseWeight: 0.35,
    dangerThreshold: 0.75,
    enableProfiling: true,
    lateGameDefenseMultiplier: 1.6,
  },
  pengTolerance: 1,
  gangAggression: 1.0,
  qingYiSeBonus: 5,
  pengPengBonus: 5,
};

/** 全部预设个性 */
export const AI_PERSONALITIES: Record<AIPersonalityType, AIPersonality> = {
  aggressive: AGGRESSIVE_PERSONALITY,
  conservative: CONSERVATIVE_PERSONALITY,
  balanced: BALANCED_PERSONALITY,
};

/** 默认的 AI 个性分配（P1=激进, P2=保守, P3=平衡） */
export const DEFAULT_AI_ASSIGNMENTS: AIPersonalityType[] = [
  'aggressive',   // P1
  'conservative',  // P2
  'balanced',      // P3
];

// ============================================================
//  AI 主控制器
// ============================================================

export class AIEngine {
  private config: AIConfig;
  private personality: AIPersonality;
  private profiles: Map<number, OpponentProfile> = new Map();

  constructor(personality: AIPersonality = BALANCED_PERSONALITY) {
    this.personality = personality;
    this.config = personality.config;
  }

  /** 获取当前个性类型 */
  getPersonalityType(): AIPersonalityType {
    return this.personality.type;
  }

  /** 获取个性中文名 */
  getPersonalityName(): string {
    return this.personality.name;
  }

  /** AI 定缺 */
  chooseQueMen(hand: TileCode[]): Suit {
    return recommendQueMen(hand);
  }

  /**
   * 核心：AI 出牌决策
   * 综合向听数、有效进张、危险度选出最优出牌
   */
  getBestDiscard(player: PlayerState, gameState: GameState): AIDecision {
    const { hand, melds, queMen } = player;

    // 1. 更新对手画像
    if (this.config.enableProfiling) {
      this.updateProfiles(player.index, gameState);
    }

    // 2. 优先打缺门牌（如果有定缺的话）
    if (queMen) {
      const queCards = hand.filter(c => codeToSuit(c) === queMen);
      if (queCards.length > 0) {
        const safest = this.findSafestTile(queCards, player, gameState);
        return {
          action: ActionType.Discard, tile: safest,
          evaluation: 100, reason: `优先打缺门: ${tileName(safest)}`,
        };
      }
    }

    // 2.5 听牌快速路径：已听牌时，选能保持听牌且最安全的牌打
    const curShanten = calculateShanten(hand, melds.length);
    if (curShanten <= 0) {
      // 已经听牌（向听=0或-1），找打哪张能保持听牌
      const keepTingCandidates: { tile: TileCode; danger: number; accepts: number }[] = [];
      for (let i = 0; i < hand.length; i++) {
        const tile = hand[i];
        if (queMen && codeToSuit(tile) === queMen) continue;
        // 跳过重复牌
        if (i > 0 && hand[i] === hand[i - 1]) continue;
        const newHand = [...hand.slice(0, i), ...hand.slice(i + 1)];
        const shantenAfter = calculateShanten(newHand, melds.length);
        if (shantenAfter <= 0) {
          const danger = this.calcDanger(tile, player.index, gameState);
          const accepts = calcAcceptTiles(newHand, melds.length).reduce((s, a) => s + a.remain, 0);
          keepTingCandidates.push({ tile, danger, accepts });
        }
      }
      if (keepTingCandidates.length > 0) {
        // 优先选进张多的，进张相同选最安全的
        keepTingCandidates.sort((a, b) => {
          if (b.accepts !== a.accepts) return b.accepts - a.accepts;
          return a.danger - b.danger;
        });
        const best = keepTingCandidates[0];
        return {
          action: ActionType.Discard, tile: best.tile,
          evaluation: 999, reason: `听牌中，安全出: ${tileName(best.tile)} 进张=${best.accepts}`,
        };
      }
    }

    // 3. 评估所有手牌
    const evals = this.evaluateAllTiles(player, gameState);

    // 4. 游戏阶段调整
    const adjusted = this.adjustForPhase(evals, gameState);
    adjusted.sort((a, b) => b.score - a.score);

    const best = adjusted[0];
    return {
      action: ActionType.Discard, tile: best.tile,
      evaluation: best.score, reason: this.buildReason(best),
    };
  }

  /**
   * AI 操作决策（碰/杠/胡/过）
   */
  decideAction(
    player: PlayerState,
    actions: AvailableAction[],
    gameState: GameState
  ): AIDecision {
    // 胡牌最优先
    const hu = actions.find(a => a.type === ActionType.Hu);
    if (hu) {
      return { action: ActionType.Hu, tile: hu.tiles?.[0], evaluation: 1000, reason: '胡牌' };
    }

    // 杠牌决策
    for (const gang of actions.filter(a => a.type === ActionType.Gang)) {
      if (this.shouldGang(player, gang, gameState)) {
        return {
          action: ActionType.Gang, tile: gang.tiles?.[0], gangType: gang.gangType,
          evaluation: 500, reason: `杠: ${tileName(gang.tiles![0])}`,
        };
      }
    }

    // 碰牌决策
    const peng = actions.find(a => a.type === ActionType.Peng);
    if (peng && this.shouldPeng(player, peng, gameState)) {
      return {
        action: ActionType.Peng, tile: peng.tiles?.[0],
        evaluation: 300, reason: `碰: ${tileName(peng.tiles![0])}`,
      };
    }

    return { action: ActionType.Pass, evaluation: 0, reason: '过' };
  }

  // ============================================================
  //  牌效评估（向听数 + 有效进张）
  // ============================================================

  private evaluateAllTiles(player: PlayerState, gs: GameState): TileEvaluation[] {
    const { hand, melds, queMen } = player;
    const curShanten = calculateShanten(hand, melds.length);
    const results: TileEvaluation[] = [];

    // 个性化：检测是否在做清一色方向
    const suitCounts: Record<Suit, number> = { [Suit.Tiao]: 0, [Suit.Tong]: 0 };
    for (const c of hand) suitCounts[codeToSuit(c)]++;
    for (const m of melds) for (const t of m.tiles) suitCounts[codeToSuit(t)]++;
    const dominantSuit = suitCounts[Suit.Tiao] >= suitCounts[Suit.Tong] ? Suit.Tiao : Suit.Tong;
    const totalTiles = hand.length + melds.length * 3;
    const dominantRatio = suitCounts[dominantSuit] / totalTiles;

    // 个性化：检测碰碰胡倾向（手牌中对子/刻子多）
    const cm = handToCountMap(hand);
    let pairOrTripleCount = 0;
    for (const count of cm.values()) {
      if (count >= 2) pairOrTripleCount++;
    }

    // 牌河追踪：基于不完全信息推算剩余牌（替代上帝视角）
    const estimatedRemaining = estimateRemainingTiles(player.index, gs);

    for (let i = 0; i < hand.length; i++) {
      const tile = hand[i];
      if (queMen && codeToSuit(tile) === queMen) continue;

      // 模拟打出后
      const newHand = [...hand.slice(0, i), ...hand.slice(i + 1)];
      const shantenAfter = calculateShanten(newHand, melds.length);
      const accepts = calcAcceptTiles(newHand, melds.length, estimatedRemaining);
      const acceptCount = accepts.reduce((s, a) => s + a.remain, 0);
      const dangerLevel = this.calcDanger(tile, player.index, gs);

      // 进攻分
      let atk = 0;
      if (shantenAfter > curShanten) atk -= 50;      // 向听倒退重罚
      else if (shantenAfter < curShanten) atk += 40;  // 向听前进加分（提高奖励）
      atk += acceptCount * 6;                          // 有效进张越多越好（大幅提升权重）
      atk += this.calcIsolation(tile, hand) * 5;      // 孤张优先打出

      // 听牌加速：向听数<=1时额外奖励进张多的选择
      if (curShanten <= 1 && shantenAfter <= curShanten) {
        atk += acceptCount * 4;                        // 接近听牌时更看重进张
        if (shantenAfter === -1) atk += 200;           // 打出后直接听牌：巨大加分
        if (shantenAfter < curShanten) atk += 80;      // 向听前进时额外大奖励
      }

      // 个性化：清一色偏好 —— 打非主花色的牌加分
      if (this.personality.qingYiSeBonus > 0 && dominantRatio >= 0.6) {
        if (codeToSuit(tile) !== dominantSuit) {
          atk += this.personality.qingYiSeBonus;       // 鼓励打掉非主花色
        }
      }

      // 个性化：碰碰胡偏好 —— 保留对子/刻子，打孤张
      if (this.personality.pengPengBonus > 0 && pairOrTripleCount >= 3) {
        const tileCount = cm.get(tile) || 0;
        if (tileCount === 1) {
          atk += this.personality.pengPengBonus;         // 孤张加分（鼓励打出）
        }
      }

      // 防守分（大幅降低防守惩罚，避免过度保守导致流局）
      let def = 0;
      def -= dangerLevel * 18;                         // 危险牌扣分（从40降到18）
      if (gs.discardPool.includes(tile)) def += 5;     // 已出过相对安全

      const score = atk * this.config.attackWeight + def * this.config.defenseWeight;
      results.push({ tile, shantenAfter, acceptCount, dangerLevel, score });
    }

    return results;
  }

  /** 计算孤立度（与周围牌的关联越少 = 越孤立 → 越适合打出） */
  private calcIsolation(tile: TileCode, hand: TileCode[]): number {
    const suit = codeToSuit(tile);
    const { value } = codeToSuitValue(tile);
    const cm = handToCountMap(hand);
    let conn = 0;

    if ((cm.get(tile) || 0) >= 2) conn += 3;
    if ((cm.get(tile) || 0) >= 3) conn += 5;

    const offset = SUIT_OFFSET[suit];
    for (let d = -2; d <= 2; d++) {
      if (d === 0) continue;
      const av = value + d;
      if (av >= 1 && av <= 9 && cm.has(offset + av)) {
        conn += Math.abs(d) === 1 ? 2 : 1;
      }
    }
    return Math.max(0, 8 - conn);
  }

  // ============================================================
  //  危险度计算（防守核心）
  // ============================================================

  /** 计算某牌对所有对手的最大危险度 (0~1) */
  private calcDanger(tile: TileCode, aiIdx: number, gs: GameState): number {
    let max = 0;
    for (const opp of gs.players) {
      if (opp.index === aiIdx || opp.isHu) continue;
      max = Math.max(max, this.calcDangerFor(tile, opp, gs));
    }
    return Math.min(1, max);
  }

  /** 针对单个对手的危险度 */
  private calcDangerFor(tile: TileCode, opp: PlayerState, gs: GameState): number {
    let d = 0;
    const tileSuit = codeToSuit(tile);
    const { value } = codeToSuitValue(tile);

    // 是对手缺门 → 安全
    if (opp.queMen && tileSuit === opp.queMen) return 0;

    // 牌池中已有同款 → 安全
    d -= gs.discardPool.filter(t => t === tile).length * 0.2;

    // 对手画像分析
    const prof = this.profiles.get(opp.index);
    if (prof) {
      if (prof.inferredTargetSuit && tileSuit === prof.inferredTargetSuit) d += 0.4;
      if (prof.likelyTing) d += 0.3;
      const sp = prof.dangerTiles.get(tile);
      if (sp !== undefined) d += sp / 100;
    }

    // 中间牌更危险
    if (value >= 3 && value <= 7) d += 0.1;

    // 对手手牌少 → 可能听牌
    if (opp.hand.length <= 4) d += 0.3;
    else if (opp.hand.length <= 7) d += 0.15;

    // 相邻牌缺席度
    const offset = SUIT_OFFSET[tileSuit];
    let absent = 0;
    for (let delta = -2; delta <= 2; delta++) {
      if (delta === 0) continue;
      const av = value + delta;
      if (av >= 1 && av <= 9 && !gs.discardPool.includes(offset + av)) absent++;
    }
    d += absent * 0.05;

    return Math.max(0, Math.min(1, d));
  }

  // ============================================================
  //  对手画像推测
  // ============================================================

  private updateProfiles(aiIdx: number, gs: GameState): void {
    for (const opp of gs.players) {
      if (opp.index === aiIdx || opp.isHu) continue;

      const p: OpponentProfile = this.profiles.get(opp.index) || {
        playerIndex: opp.index, inferredQue: null, inferredTargetSuit: null,
        likelyTing: false, dangerTiles: new Map(), recentDiscards: [],
      };

      p.recentDiscards = opp.discards.slice(-10);
      p.inferredQue = this.inferQue(opp);
      p.inferredTargetSuit = this.inferTarget(opp);
      p.likelyTing = this.inferTing(opp, gs);
      this.fillDangerMap(p, opp, gs);
      this.profiles.set(opp.index, p);
    }
  }

  /** 推测缺门：开局出牌最多的花色 */
  private inferQue(opp: PlayerState): Suit | null {
    if (opp.queMen) return opp.queMen;
    const sc: Record<Suit, number> = { [Suit.Tiao]: 0, [Suit.Tong]: 0 };
    for (const t of opp.discards.slice(0, 6)) sc[codeToSuit(t)]++;
    let best = Suit.Tiao, max = 0;
    for (const s of [Suit.Tiao, Suit.Tong]) {
      if (sc[s] > max) { max = sc[s]; best = s; }
    }
    return max >= 3 ? best : null;
  }

  /** 推测清一色目标花色 */
  private inferTarget(opp: PlayerState): Suit | null {
    if (opp.discards.length < 6) return null;

    // 副露全同花色
    const meldSuits = new Set(opp.melds.flatMap(m => m.tiles.map(codeToSuit)));
    if (meldSuits.size === 1 && opp.melds.length >= 1) {
      const target = Array.from(meldSuits)[0];
      const sc: Record<Suit, number> = { [Suit.Tiao]: 0, [Suit.Tong]: 0 };
      for (const t of opp.discards) sc[codeToSuit(t)]++;
      const others = ([Suit.Tiao, Suit.Tong] as Suit[])
        .filter(s => s !== target)
        .reduce((sum, s) => sum + sc[s], 0);
      if (others >= opp.discards.length * 0.7) return target;
    }

    // 某花色一张没出
    const sc: Record<Suit, number> = { [Suit.Tiao]: 0, [Suit.Tong]: 0 };
    for (const t of opp.discards) sc[codeToSuit(t)]++;
    for (const s of [Suit.Tiao, Suit.Tong] as Suit[]) {
      if (sc[s] === 0 && opp.discards.length >= 8) {
        const que = this.inferQue(opp);
        if (que && s !== que) return s;
      }
    }
    return null;
  }

  /** 推测是否听牌 */
  private inferTing(opp: PlayerState, gs: GameState): boolean {
    if (opp.melds.length >= 3 && opp.hand.length <= 4) return true;
    // 只在牌山很少（<15）时才基于手牌数推测听牌（从30降到15，避免过早防守）
    if (gs.wall.length < 15 && opp.hand.length <= 4) return true;
    if (opp.discards.length >= 3) {
      const recent = opp.discards.slice(-3);
      const rawCount = recent.filter(t => !gs.discardPool.slice(0, -3).includes(t)).length;
      if (rawCount >= 2) return true;
    }
    return false;
  }

  /** 填充对手各牌危险度 */
  private fillDangerMap(p: OpponentProfile, opp: PlayerState, gs: GameState): void {
    const dm = new Map<TileCode, number>();
    for (const code of ALL_TILE_CODES) {
      const suit = codeToSuit(code);
      if (p.inferredQue && suit === p.inferredQue) { dm.set(code, 0); continue; }
      let d = 0;
      if (p.inferredTargetSuit && suit === p.inferredTargetSuit) d += 40;
      if (p.likelyTing) {
        if (!gs.discardPool.includes(code)) d += 30;
        const { value } = codeToSuitValue(code);
        if (value >= 3 && value <= 7) d += 15;
      }
      const suitDisc = opp.discards.filter(t => codeToSuit(t) === suit);
      if (suitDisc.length === 0 && opp.discards.length >= 5) d += 20;
      dm.set(code, Math.min(100, d));
    }
    p.dangerTiles = dm;
  }

  // ============================================================
  //  碰杠决策
  // ============================================================

  /** 是否应该杠（受个性 gangAggression 影响） */
  private shouldGang(player: PlayerState, action: AvailableAction, gs: GameState): boolean {
    const tile = action.tiles![0];
    // 缺门花色不杠
    if (player.queMen && codeToSuit(tile) === player.queMen) return false;

    // 暗杠几乎总是值得的（赚分）
    if (action.gangType === MeldType.AnGang) return true;

    // 补杠：如果已听牌，杠后仍听则杠
    if (action.gangType === MeldType.BuGang) {
      const handWithout = player.hand.filter(c => c !== tile);
      const newShanten = calculateShanten(handWithout, player.melds.length + 1);
      // 激进型：即使向听+1也敢杠（搏杠后摸牌运气）
      const threshold = this.personality.gangAggression >= 1.5 ? 1 : 0;
      return newShanten <= threshold;
    }

    // 明杠：降低向听数或已听牌时杠
    if (action.gangType === MeldType.MingGang) {
      const handWithout = player.hand.filter(c => c !== tile);
      // 移除3张后计算
      let removed = 0;
      const filtered = handWithout.filter(c => {
        if (c === tile && removed < 3) { removed++; return false; }
        return true;
      });
      const curShanten = calculateShanten(player.hand, player.melds.length);
      const newShanten = calculateShanten(filtered, player.melds.length + 1);
      // 激进型容忍向听退步1步仍杠
      const tolerance = this.personality.gangAggression >= 1.5 ? 1 : 0;
      return newShanten <= curShanten + tolerance;
    }

    return false;
  }

  /** 是否应该碰（受个性 pengTolerance 影响） */
  private shouldPeng(player: PlayerState, action: AvailableAction, gs: GameState): boolean {
    const tile = action.tiles![0];
    // 缺门花色不碰
    if (player.queMen && codeToSuit(tile) === player.queMen) return false;

    // 碰后移除2张计算向听数
    const newHand = [...player.hand];
    let removed = 0;
    const filtered = newHand.filter(c => {
      if (c === tile && removed < 2) { removed++; return false; }
      return true;
    });

    const curShanten = calculateShanten(player.hand, player.melds.length);
    const newShanten = calculateShanten(filtered, player.melds.length + 1);

    // 碰后向听数在容忍范围内就碰
    if (newShanten <= curShanten + this.personality.pengTolerance) return true;

    // 如果做碰碰胡/清一色方向且向听数只差1，也碰
    if (newShanten === curShanten + 1) {
      const allSame = player.hand.every(c =>
        codeToSuit(c) === codeToSuit(tile) || codeToSuit(c) === player.queMen
      );
      if (allSame) return true; // 清一色方向
    }

    // 保守型额外检查：牌山极少时不碰（避免暴露更多信息）
    if (this.personality.type === 'conservative' && gs.wall.length < 8) {
      return false;
    }

    return false;
  }

  // ============================================================
  //  辅助函数
  // ============================================================

  /** 从候选牌中选最安全的 */
  private findSafestTile(tiles: TileCode[], player: PlayerState, gs: GameState): TileCode {
    let safest = tiles[0];
    let minDanger = Infinity;

    for (const t of tiles) {
      const d = this.calcDanger(t, player.index, gs);
      // 牌池中出现越多越安全
      const poolBonus = gs.discardPool.filter(x => x === t).length * 0.15;
      const adjusted = d - poolBonus;

      if (adjusted < minDanger) {
        minDanger = adjusted;
        safest = t;
      }
    }
    return safest;
  }

  /** 根据游戏阶段调整评分 */
  private adjustForPhase(evals: TileEvaluation[], gs: GameState): TileEvaluation[] {
    const wallRatio = gs.wall.length / 72;
    // 后期防守加权降低：避免过度保守导致流局
    const defMultiplier = wallRatio < 0.15
      ? this.config.lateGameDefenseMultiplier * 0.6  // 末期（牌山<11张）：温和加防
      : wallRatio < 0.3 ? 1.2 : 1.0;                // 中后期微调

    return evals.map(e => ({
      ...e,
      score: e.score - e.dangerLevel * 8 * (defMultiplier - 1),  // 从20降到8
    }));
  }

  /** 构建决策理由（调试用） */
  private buildReason(ev: TileEvaluation): string {
    const parts: string[] = [];
    parts.push(`打 ${tileName(ev.tile)}`);
    parts.push(`向听=${ev.shantenAfter}`);
    parts.push(`进张=${ev.acceptCount}`);
    parts.push(`危险=${(ev.dangerLevel * 100).toFixed(0)}%`);
    parts.push(`评分=${ev.score.toFixed(1)}`);
    return parts.join(' | ');
  }
}
