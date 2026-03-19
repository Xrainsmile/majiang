/**
 * ============================================================
 *  四川麻将（血战到底）—— AI 控制器
 *  实现基于向听数的进攻策略和基于危险度的防守策略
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

/** 极难 AI 配置 */
const HARD_CONFIG: AIConfig = {
  attackWeight: 0.6,
  defenseWeight: 0.4,
  dangerThreshold: 0.75,
  enableProfiling: true,
  lateGameDefenseMultiplier: 2.0,
};

// ============================================================
//  AI 主控制器
// ============================================================

export class AIEngine {
  private config: AIConfig;
  private profiles: Map<number, OpponentProfile> = new Map();

  constructor(config: AIConfig = HARD_CONFIG) {
    this.config = config;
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

    for (let i = 0; i < hand.length; i++) {
      const tile = hand[i];
      if (queMen && codeToSuit(tile) === queMen) continue;

      // 模拟打出后
      const newHand = [...hand.slice(0, i), ...hand.slice(i + 1)];
      const shantenAfter = calculateShanten(newHand, melds.length);
      const accepts = calcAcceptTiles(newHand, melds.length, gs.remainingTiles);
      const acceptCount = accepts.reduce((s, a) => s + a.remain, 0);
      const dangerLevel = this.calcDanger(tile, player.index, gs);

      // 进攻分
      let atk = 0;
      if (shantenAfter > curShanten) atk -= 50;      // 向听倒退重罚
      else if (shantenAfter < curShanten) atk += 30;  // 向听前进加分
      atk += acceptCount * 3;                          // 有效进张越多越好
      atk += this.calcIsolation(tile, hand) * 5;      // 孤张优先打出

      // 防守分
      let def = 0;
      def -= dangerLevel * 40;                         // 危险牌扣分
      if (gs.discardPool.includes(tile)) def += 10;    // 已出过相对安全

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
    if (gs.wall.length < 30 && opp.hand.length <= 7) return true;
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

  /** 是否应该杠 */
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
      return newShanten <= 0; // 杠后仍然听牌才杠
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
      const newShanten = calculateShanten(filtered, player.melds.length + 1);
      return newShanten <= calculateShanten(player.hand, player.melds.length);
    }

    return false;
  }

  /** 是否应该碰 */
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

    // 碰后向听数不变或更好就碰
    if (newShanten <= curShanten) return true;

    // 如果做碰碰胡/清一色方向且向听数只差1，也碰
    if (newShanten === curShanten + 1) {
      const allSame = player.hand.every(c =>
        codeToSuit(c) === codeToSuit(tile) || codeToSuit(c) === player.queMen
      );
      if (allSame) return true; // 清一色方向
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
    // 牌山剩余少 → 加大防守权重
    const defMultiplier = wallRatio < 0.3
      ? this.config.lateGameDefenseMultiplier
      : wallRatio < 0.5 ? 1.5 : 1.0;

    return evals.map(e => ({
      ...e,
      score: e.score - e.dangerLevel * 20 * (defMultiplier - 1),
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
