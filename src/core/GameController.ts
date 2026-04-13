/**
 * ============================================================
 *  四川麻将（血战到底）—— 游戏主控制器
 *  串联完整游戏流程：发牌 → 定缺 → 摸牌出牌循环 → 结算
 *  提供事件驱动的接口，供 React UI 层调用
 * ============================================================
 */

import {
  Suit, TileCode, Meld, MeldType, PlayerState, PlayerRole,
  GameState, GamePhase, ActionType, PlayerAction, AvailableAction,
  HuResult, HuType, FanType, RoundSettlement, GangSettlement,
  DiceResult, WallSegment,
  PLAYER_COUNT, FAN_SCORES,
  codeToSuit, handToCountMap, tileName,
} from './types';

import {
  dealCards, calculateShanten, checkHu, checkTing,
  getAvailableActions, settleGang, settleLiuJu,
  sortHand, allPlayersChoseQue, getNextActivePlayer,
  shouldGameEnd, updateRemainingTiles,
  rollDice, createFullDeck, shuffleDeck, buildWallSegments,
} from './GameEngine';

import { AIEngine, AI_PERSONALITIES, DEFAULT_AI_ASSIGNMENTS, AIPersonalityType } from './AIEngine';
import { PRNG } from './PRNG';

// ============================================================
//  事件系统：控制器通过事件通知 UI 层
// ============================================================

/** 游戏事件类型 */
export type GameEventType =
  | 'phase_change'      // 游戏阶段变化
  | 'deal_complete'     // 发牌完成
  | 'dice_roll'         // 掷骰子结果
  | 'wall_built'        // 牌山码好
  | 'dealing_progress'  // 发牌进度（动画用）
  | 'ding_que'          // 某玩家完成定缺
  | 'all_ding_que'      // 所有玩家定缺完毕
  | 'draw'              // 摸牌
  | 'discard'           // 出牌
  | 'peng'              // 碰
  | 'gang'              // 杠
  | 'hu'                // 胡牌
  | 'gang_settle'       // 杠牌结算
  | 'wait_action'       // 等待玩家操作（真人的碰/杠/胡/过）
  | 'player_out'        // 玩家胡牌退出
  | 'liu_ju'            // 流局
  | 'round_end'         // 一局结束
  | 'ai_thinking'       // AI 正在思考
  | 'ting_update';      // 听牌状态更新

/** 游戏事件 */
export interface GameEvent {
  type: GameEventType;
  data?: any;
}

/** 事件监听器 */
type EventListener = (event: GameEvent) => void;

// ============================================================
//  游戏主控制器
// ============================================================

export class GameController {
  /** 当前游戏状态 */
  private state: GameState;

  /** AI 引擎（每个 AI 玩家一个，支持不同个性） */
  private aiEngines: Map<number, AIEngine> = new Map();

  /** 事件监听器列表 */
  private listeners: EventListener[] = [];

  /** AI 操作延迟（毫秒，模拟思考时间，增强体验） */
  private aiDelay: number;

  /** 真人玩家待决策的操作列表 */
  private pendingActions: AvailableAction[] = [];

  /** 是否正在等待真人玩家操作 */
  private waitingForHuman: boolean = false;

  /** 等待操作的上下文（用于区分自摸/点炮、记录出牌者） */
  private pendingContext: {
    isSelfDraw: boolean;
    fromPlayer?: number;
  } | null = null;

  /** 当前局的结算结果 */
  private roundSettlement: RoundSettlement | null = null;

  /** 日志开关 */
  private enableLog: boolean = true;

  /** 全 AI 模式：P0 也由 AI 驱动（回归测试用） */
  private fullAIMode: boolean = false;

  /** PRNG 实例（每局创建新的，保证可复现） */
  private rng: PRNG;

  /** 外部指定的种子（用于调试回放，0 表示自动生成） */
  private forcedSeed: number = 0;

  constructor(aiDelay: number = 800) {
    this.aiDelay = aiDelay;
    this.rng = new PRNG();
    // 为 3 个 AI 玩家创建不同个性的引擎（P1, P2, P3）
    this.initAIEngines();
    // 初始化空状态
    this.state = this.createEmptyState();
  }

  /** 初始化 AI 引擎（为每个 AI 分配个性） */
  private initAIEngines(assignments?: AIPersonalityType[]): void {
    const assign = assignments || DEFAULT_AI_ASSIGNMENTS;
    this.aiEngines.clear();
    for (let i = 0; i < assign.length; i++) {
      const playerIdx = i + 1; // P1, P2, P3（P0 是真人）
      const personality = AI_PERSONALITIES[assign[i]];
      this.aiEngines.set(playerIdx, new AIEngine(personality));
    }
  }

  /** 获取指定 AI 玩家的引擎 */
  private getAI(playerIndex: number): AIEngine {
    return this.aiEngines.get(playerIndex) || this.aiEngines.get(1)!;
  }

  /** 获取所有 AI 的个性信息（UI 展示用） */
  getAIPersonalities(): { playerIndex: number; type: AIPersonalityType; name: string }[] {
    const result: { playerIndex: number; type: AIPersonalityType; name: string }[] = [];
    for (const [idx, engine] of this.aiEngines) {
      result.push({ playerIndex: idx, type: engine.getPersonalityType(), name: engine.getPersonalityName() });
    }
    return result;
  }

  /** 设置强制种子（下一局生效，用于 URL 参数/调试） */
  setSeed(seed: number): void {
    this.forcedSeed = seed;
  }

  /** 获取当前局种子 */
  getSeed(): number {
    return this.rng.getSeed();
  }

  /** 设置 AI 延迟（毫秒，0=瞬间执行，用于调试） */
  setAIDelay(delay: number): void {
    this.aiDelay = delay;
  }

  /** 配置 AI 个性（公开接口，供 URL 参数调试系统调用） */
  configureAI(assignments: AIPersonalityType[]): void {
    this.initAIEngines(assignments);
  }

  /**
   * 启用全 AI 模式：P0 也由 AI 驱动（回归测试/模拟用）
   * 开启后 startNewRound 会将 P0 也设为 AI 角色，并为其创建 AI 引擎
   */
  setFullAIMode(enabled: boolean = true): void {
    this.fullAIMode = enabled;
    if (enabled && !this.aiEngines.has(0)) {
      // 为 P0 也创建一个平衡型 AI
      this.aiEngines.set(0, new AIEngine(AI_PERSONALITIES['balanced']));
    }
  }

  /** 判断指定玩家是否由 AI 驱动（考虑 fullAIMode） */
  private isPlayerAI(playerIndex: number): boolean {
    if (this.fullAIMode) return true;
    return this.state.players[playerIndex].role === PlayerRole.AI;
  }

  /** 游戏日志输出 */
  private log(tag: string, ...args: any[]): void {
    if (this.enableLog) {
      console.log(`[麻将][${tag}]`, ...args);
    }
  }

  // ==================== 公开接口 ====================

  /** 获取当前游戏状态（只读副本） */
  getState(): Readonly<GameState> {
    return this.state;
  }

  /** 获取真人玩家待选操作 */
  getPendingActions(): AvailableAction[] {
    return [...this.pendingActions];
  }

  /** 获取结算结果 */
  getSettlement(): RoundSettlement | null {
    return this.roundSettlement;
  }

  /** 注册事件监听 */
  on(listener: EventListener): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  /** 发射事件 */
  private emit(type: GameEventType, data?: any): void {
    const event: GameEvent = { type, data };
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  // ==================== 游戏流程控制 ====================

  /**
   * 开始新的一局
   * @param dealerIndex 庄家索引（默认0）
   */
  startNewRound(dealerIndex: number = 0): void {
    // 每局创建新 PRNG（使用强制种子或自动生成）
    this.rng = new PRNG(this.forcedSeed > 0 ? this.forcedSeed : undefined);
    const seed = this.rng.getSeed();

    this.log('开局', `庄家=P${dealerIndex}`, `种子=${seed}`);
    // 阶段1：掷骰子
    this.state = this.createEmptyState();
    this.state.dealerIndex = dealerIndex;
    this.state.seed = seed;
    this.state.phase = GamePhase.Rolling;
    this.roundSettlement = null;
    this.waitingForHuman = false;
    this.pendingActions = [];
    this.pendingContext = null;

    // 掷骰子（使用 PRNG）
    const diceResult = rollDice(dealerIndex, this.rng);
    this.state.diceResult = diceResult;

    this.emit('phase_change', { phase: GamePhase.Rolling });
    this.emit('dice_roll', { diceResult });

    // 构建牌山（使用 PRNG 洗牌）
    const deck = shuffleDeck(createFullDeck(), this.rng);
    const wallSegments = buildWallSegments(deck);
    this.state.wallSegments = wallSegments;

    this.emit('wall_built', { wallSegments });

    // 等待 UI 确认骰子结果后再继续发牌
    // UI 需要调用 confirmDice() 来触发发牌
    this._pendingDeal = { dealerIndex, diceResult };
  }

  /** 存放待发牌信息，等骰子确认后使用 */
  private _pendingDeal: { dealerIndex: number; diceResult: DiceResult } | null = null;

  /** UI 确认骰子结果后调用，开始发牌 */
  confirmDice(): void {
    if (!this._pendingDeal) return;
    const { dealerIndex, diceResult } = this._pendingDeal;
    this._pendingDeal = null;
    if (this.aiDelay > 0) {
      this.executeDeal(dealerIndex, diceResult);
    } else {
      this.executeDeal(dealerIndex, diceResult);
    }
  }

  /**
   * 执行发牌流程（带动画事件）
   */
  private executeDeal(dealerIndex: number, diceResult: DiceResult): void {
    this.state.phase = GamePhase.Dealing;
    this.emit('phase_change', { phase: GamePhase.Dealing });

    // 用 dealCards 实际发牌（传递 PRNG 保证可复现）
    const seed = this.state.seed;
    this.state = dealCards(dealerIndex, diceResult, this.rng);
    this.state.seed = seed; // 保持种子（dealCards 内部会重新创建 state）
    this.state.phase = GamePhase.Dealing; // 保持在发牌阶段

    // 发射发牌进度事件（用于UI逐步展示抓牌动画）
    const totalSteps = 3 * PLAYER_COUNT + PLAYER_COUNT + 1;

    if (this.aiDelay > 0) {
      let step = 0;
      const stepDelay = 200;

      const emitStep = () => {
        step++;
        this.emit('dealing_progress', {
          step,
          totalSteps,
          progress: step / totalSteps,
        });

        if (step < totalSteps) {
          setTimeout(emitStep, stepDelay);
        } else {
          this.finishDeal(dealerIndex);
        }
      };

      setTimeout(emitStep, 300);
    } else {
      // 测试模式：立即完成发牌
      this.finishDeal(dealerIndex);
    }
  }

  /**
   * 发牌完成，进入Playing阶段
   */
  private finishDeal(dealerIndex: number): void {
    this.emit('deal_complete', {
      dealerIndex,
      players: this.state.players.map(p => ({
        index: p.index,
        handSize: p.hand.length,
        role: p.role,
      })),
    });

    // 无需定缺
    for (const player of this.state.players) {
      player.queMen = null;
    }

    this.state.phase = GamePhase.Playing;
    this.emit('phase_change', { phase: GamePhase.Playing });

    // 庄家先出牌
    this.startTurn(this.state.dealerIndex);
  }

  /**
   * 真人玩家选择定缺（已废弃——两花色无需定缺）
   */
  humanDingQue(_suit: Suit): void {
    // no-op: 两花色模式不再需要定缺
  }

  /**
   * 真人玩家出牌
   */
  humanDiscard(tile: TileCode): void {
    if (this.state.currentPlayerIndex !== 0) return;
    if (this.state.phase !== GamePhase.Playing) return;

    const human = this.state.players[0];
    const tileIdx = human.hand.indexOf(tile);
    if (tileIdx === -1) return;

    this.executeDiscard(0, tile);
  }

  /**
   * 真人玩家选择操作（碰/杠/胡/过）
   */
  humanAction(action: ActionType, tile?: TileCode, gangType?: MeldType): void {
    if (!this.waitingForHuman) return;

    this.waitingForHuman = false;
    this.pendingActions = [];

    switch (action) {
      case ActionType.Hu: {
        // 从 pendingContext 获取准确的自摸/点炮信息
        const ctx = this.pendingContext;
        const fromPlayer = ctx && !ctx.isSelfDraw ? ctx.fromPlayer : undefined;
        this.log('真人操作', `胡牌 tile=${tile} isSelfDraw=${ctx?.isSelfDraw} fromPlayer=${fromPlayer}`);
        this.pendingContext = null;
        this.executeHu(0, tile!, fromPlayer);
        break;
      }
      case ActionType.Peng:
        this.pendingContext = null;
        this.executePeng(0, tile!);
        break;
      case ActionType.Gang:
        this.pendingContext = null;
        this.executeGang(0, tile!, gangType!);
        break;
      case ActionType.Pass:
        this.pendingContext = null;
        this.afterDiscardCheck();
        break;
    }
  }

  // ==================== 内部流程：定缺 ====================

  /** AI 自动定缺 */
  private processAIDingQue(): void {
    for (const player of this.state.players) {
      if (player.role === PlayerRole.AI && player.queMen === null) {
        const suit = this.getAI(player.index).chooseQueMen(player.hand);
        player.queMen = suit;
        this.emit('ding_que', { playerIndex: player.index, suit });
      }
    }

    // 如果真人也已定缺（比如 AI 模式），直接进入下一阶段
    if (allPlayersChoseQue(this.state.players)) {
      this.onAllDingQue();
    }
  }

  /** 所有人定缺完毕，进入出牌阶段 */
  private onAllDingQue(): void {
    this.state.phase = GamePhase.Playing;
    this.emit('all_ding_que', {
      queMenList: this.state.players.map(p => ({ index: p.index, queMen: p.queMen })),
    });
    this.emit('phase_change', { phase: GamePhase.Playing });

    // 庄家先出牌（庄家14张，需要出一张）
    this.startTurn(this.state.dealerIndex);
  }

  // ==================== 内部流程：出牌主循环 ====================

  /**
   * 开始一个玩家的回合
   */
  private startTurn(playerIndex: number): void {
    if (shouldGameEnd(this.state)) {
      this.log('回合', `游戏应结束，调用 endRound`);
      this.endRound();
      return;
    }

    const player = this.state.players[playerIndex];
    if (player.isHu) {
      // 跳过已胡玩家
      const next = getNextActivePlayer(playerIndex, this.state.players);
      this.log('回合', `P${playerIndex} 已胡，跳到 P${next}`);
      this.startTurn(next);
      return;
    }

    this.state.currentPlayerIndex = playerIndex;
    this.state.turnCount++;
    this.log('回合', `=== 第${this.state.turnCount}回合 P${playerIndex}(${player.role}) 牌山剩${this.state.wall.length}张 ===`);

    // 庄家第一回合已有14张，不用摸牌
    const isFirstDealerTurn = this.state.turnCount === 1 && playerIndex === this.state.dealerIndex;

    if (!isFirstDealerTurn) {
      // 摸牌
      if (this.state.wall.length === 0) {
        this.log('回合', `牌山空，流局`);
        this.endRound();
        return;
      }

      const drawnTile = this.state.wall.pop()!;
      player.hand.push(drawnTile);
      updateRemainingTiles(this.state.remainingTiles, drawnTile, -1);
      this.log('摸牌', `P${playerIndex} 摸到 ${tileName(drawnTile)}(${drawnTile}) 手牌数=${player.hand.length}`);

      this.emit('draw', { playerIndex, tile: drawnTile });

      // 检查自摸操作（暗杠、补杠、自摸胡）
      const selfActions = getAvailableActions(player, drawnTile, true, this.state);

      if (selfActions.length > 0) {
        this.log('自摸检查', `P${playerIndex} 可选操作: ${selfActions.map(a => a.type).join(',')}`);
        if (!this.isPlayerAI(playerIndex)) {
          // 真人玩家：等待操作
          this.pendingActions = [...selfActions, { type: ActionType.Pass }];
          this.waitingForHuman = true;
          this.pendingContext = { isSelfDraw: true };
          this.emit('wait_action', {
            playerIndex,
            actions: this.pendingActions,
            tile: drawnTile,
            isSelfDraw: true,
          });
          return;
        } else {
          // AI 自动决策（带延迟，模拟思考）
          const decision = this.getAI(playerIndex).decideAction(player, selfActions, this.state);
          this.log('AI决策', `P${playerIndex} 决定 ${decision.action} 理由:${decision.reason}`);
          if (decision.action === ActionType.Hu) {
            this.scheduleAI(() => {
              this.executeHu(playerIndex, drawnTile);
            }, 'react');
            return;
          }
          if (decision.action === ActionType.Gang) {
            this.scheduleAI(() => {
              this.executeGang(playerIndex, decision.tile!, decision.gangType!);
            }, 'react');
            return;
          }
          // 否则继续出牌
        }
      }
    } else {
      this.log('回合', `庄家P${playerIndex}首回合，不摸牌，手牌数=${player.hand.length}`);
    }

    // 出牌
    if (!this.isPlayerAI(playerIndex)) {
      // 更新听牌信息给 UI
      this.updateTingInfo(player);
      this.log('出牌', `等待人类P${playerIndex}出牌`);
    } else {
      // AI 出牌（带思考延迟，模拟真人看牌出牌的节奏）
      this.emit('ai_thinking', { playerIndex });
      this.scheduleAI(() => {
        const decision = this.getAI(playerIndex).getBestDiscard(player, this.state);
        this.log('AI出牌', `P${playerIndex} 打出 ${tileName(decision.tile!)}(${decision.tile}) 理由:${decision.reason}`);
        this.executeDiscard(playerIndex, decision.tile!);
      }, 'think');
    }
  }

  /** 更新玩家听牌信息 */
  private updateTingInfo(player: PlayerState): void {
    // 对每张可出的牌，检查出掉后是否听牌
    const tingMap: { discard: TileCode; ting: any }[] = [];

    for (const tile of new Set(player.hand)) {
      const newHand = player.hand.filter((_, i) => i !== player.hand.indexOf(tile));
      const info = checkTing(newHand, player.melds, player.queMen, this.state.remainingTiles);
      if (info.isTing) {
        tingMap.push({ discard: tile, ting: info });
      }
    }

    this.emit('ting_update', { playerIndex: player.index, tingMap });
  }

  // ==================== 执行操作 ====================

  /** 执行出牌 */
  private executeDiscard(playerIndex: number, tile: TileCode): void {
    const player = this.state.players[playerIndex];

    // 从手牌移除
    const idx = player.hand.indexOf(tile);
    if (idx === -1) {
      this.log('出牌', `⚠ P${playerIndex} 手牌中未找到 ${tileName(tile)}(${tile})`);
      return;
    }
    player.hand.splice(idx, 1);
    player.hand = sortHand(player.hand);

    // 加入出牌记录和牌池
    player.discards.push(tile);
    this.state.discardPool.push(tile);
    this.state.lastDiscard = { tile, playerIndex };

    this.log('出牌', `P${playerIndex} 打出 ${tileName(tile)}(${tile}) 手牌剩${player.hand.length}张`);
    this.emit('discard', { playerIndex, tile, tileName: tileName(tile) });

    // 检查其他玩家是否可以碰/杠/胡
    this.checkOtherPlayersActions(playerIndex, tile);
  }

  /** 检查其他玩家对打出的牌的操作 */
  private checkOtherPlayersActions(fromPlayer: number, tile: TileCode): void {
    // 按优先级收集：胡 > 杠 > 碰
    // 多人胡牌时，按座位顺序（离打出者最近的优先）
    const candidates: {
      playerIndex: number;
      actions: AvailableAction[];
    }[] = [];

    for (let offset = 1; offset < PLAYER_COUNT; offset++) {
      const idx = (fromPlayer + offset) % PLAYER_COUNT;
      const player = this.state.players[idx];
      if (player.isHu) continue;

      const actions = getAvailableActions(player, tile, false, this.state);
      if (actions.length > 0) {
        candidates.push({ playerIndex: idx, actions });
        this.log('反应检查', `P${idx} 对 ${tileName(tile)} 可: ${actions.map(a => a.type).join(',')}`);
      }
    }

    if (candidates.length === 0) {
      this.afterDiscardCheck();
      return;
    }

    // 优先处理胡牌
    const huCandidates = candidates.filter(c => c.actions.some(a => a.type === ActionType.Hu));
    if (huCandidates.length > 0) {
      // 处理第一个可以胡的玩家（按座次优先）
      const first = huCandidates[0];
      if (!this.isPlayerAI(first.playerIndex)) {
        this.pendingActions = [...first.actions, { type: ActionType.Pass }];
        this.waitingForHuman = true;
        this.pendingContext = { isSelfDraw: false, fromPlayer };
        this.emit('wait_action', {
          playerIndex: first.playerIndex,
          actions: this.pendingActions,
          tile,
          isSelfDraw: false,
        });
        return;
      } else {
        const decision = this.getAI(first.playerIndex).decideAction(
          this.state.players[first.playerIndex], first.actions, this.state
        );
        if (decision.action === ActionType.Hu) {
          this.scheduleAI(() => {
            this.executeHu(first.playerIndex, tile, fromPlayer);
          }, 'react');
          return;
        }
        // AI 放弃胡牌，继续检查碰/杠（fall through）
      }
    }

    // 其次处理杠/碰（只有一个人可以杠/碰）
    const gangPengCandidates = candidates.filter(
      c => c.actions.some(a => a.type === ActionType.Gang || a.type === ActionType.Peng)
    );

    if (gangPengCandidates.length > 0) {
      const first = gangPengCandidates[0];
      if (!this.isPlayerAI(first.playerIndex)) {
        this.pendingActions = [...first.actions, { type: ActionType.Pass }];
        this.waitingForHuman = true;
        this.pendingContext = { isSelfDraw: false, fromPlayer };
        this.emit('wait_action', {
          playerIndex: first.playerIndex,
          actions: this.pendingActions,
          tile,
          isSelfDraw: false,
        });
        return;
      } else {
        const decision = this.getAI(first.playerIndex).decideAction(
          this.state.players[first.playerIndex], first.actions, this.state
        );
        if (decision.action === ActionType.Gang) {
          this.scheduleAI(() => {
            this.executeGang(first.playerIndex, tile, decision.gangType!, fromPlayer);
          }, 'react');
          return;
        }
        if (decision.action === ActionType.Peng) {
          this.scheduleAI(() => {
            this.executePeng(first.playerIndex, tile, fromPlayer);
          }, 'react');
          return;
        }
        // AI 放弃碰杠，继续（fall through 到 afterDiscardCheck）
      }
    }

    // 无人操作，下一家
    this.afterDiscardCheck();
  }

  /** 出牌检查后的处理（无人碰杠胡） */
  private afterDiscardCheck(): void {
    const last = this.state.lastDiscard;
    if (!last) return;

    const next = getNextActivePlayer(last.playerIndex, this.state.players);
    this.startTurn(next);
  }

  /** 执行胡牌 */
  private executeHu(playerIndex: number, winTile: TileCode, fromPlayer?: number): void {
    const player = this.state.players[playerIndex];
    const isSelfDraw = fromPlayer === undefined;
    this.log('胡牌', `🎉 P${playerIndex} ${isSelfDraw ? '自摸' : `胡P${fromPlayer}的牌`} ${tileName(winTile)}(${winTile})`);

    // 对于自摸，winTile 已在手牌末尾；需要去掉它再传入 checkHu（checkHu 会自己加回来）
    // 对于点炮，winTile 不在手牌中
    const handForCheck = isSelfDraw
      ? player.hand.filter((_, i) => i !== player.hand.lastIndexOf(winTile))
      : [...player.hand];

    const huResult = checkHu(
      handForCheck,
      player.melds,
      winTile,
      player.queMen,
      isSelfDraw
    );

    if (!huResult.canHu) {
      // 安全回退：checkHu 不通过时不能 bare return（会导致游戏卡死）
      // 可能是 getAvailableActions 与 executeHu 手牌处理不一致导致
      this.log('胡牌', `⚠ checkHu 不通过，跳过胡牌继续游戏`);
      if (isSelfDraw) {
        // 自摸路径：回到正常出牌流程
        this.state.currentPlayerIndex = playerIndex;
        if (!this.isPlayerAI(playerIndex)) {
          this.updateTingInfo(player);
        } else {
          this.scheduleAI(() => {
            const decision = this.getAI(playerIndex).getBestDiscard(player, this.state);
            this.executeDiscard(playerIndex, decision.tile!);
          }, 'think');
        }
      } else {
        // 点炮路径：继续下家
        this.afterDiscardCheck();
      }
      return;
    }

    // 点炮胡：从出牌者 discards 和牌池中移除被胡的牌
    if (!isSelfDraw && fromPlayer !== undefined) {
      const fromP = this.state.players[fromPlayer];
      const discIdx = fromP.discards.lastIndexOf(winTile);
      if (discIdx !== -1) fromP.discards.splice(discIdx, 1);
      if (this.state.discardPool.length > 0 &&
          this.state.discardPool[this.state.discardPool.length - 1] === winTile) {
        this.state.discardPool.pop();
      }
    }

    // 标记胡牌
    this.state.huCount++;
    player.isHu = true;
    player.huOrder = this.state.huCount;

    // 计分（基础5分 × 番数）
    const BASE_POINT = 5;
    const totalFan = huResult.totalFan || 1;
    const totalScore = totalFan * BASE_POINT;
    if (isSelfDraw) {
      // 自摸：其余未胡玩家每人付 totalScore
      for (const other of this.state.players) {
        if (other.index === playerIndex || other.isHu) continue;
        other.score -= totalScore;
        player.score += totalScore;
      }
    } else if (fromPlayer !== undefined) {
      // 点炮：点炮者付 totalScore（四川麻将只有点炮者赔）
      this.state.players[fromPlayer].score -= totalScore;
      player.score += totalScore;
    }

    // 记录胡牌结算信息（用于结算界面展示明细）
    this.state.huResults.push({
      playerIndex,
      huResult,
      fromPlayer,
      isSelfDraw,
      totalScore,
    });

    this.emit('hu', {
      playerIndex,
      huResult,
      fromPlayer,
      isSelfDraw,
      winTile,
      tileName: tileName(winTile),
    });

    this.emit('player_out', { playerIndex, huOrder: player.huOrder });

    // 血战到底：检查是否结束
    if (shouldGameEnd(this.state)) {
      this.endRound();
    } else {
      // 继续游戏——血战到底，剩余玩家继续打
      if (isSelfDraw) {
        // 自摸后：自摸者退出，从自摸者的下一个活跃玩家继续
        const next = getNextActivePlayer(playerIndex, this.state.players);
        this.log('胡牌', `自摸后继续：P${playerIndex}退出，P${next}开始摸牌`);
        this.startTurn(next);
      } else {
        // 点炮后：胡牌者退出，从点炮者(出牌者)的下家继续摸牌
        // 注意：是从出牌者的下一个活跃玩家继续，不是从胡牌者的下家
        const next = getNextActivePlayer(fromPlayer!, this.state.players);
        this.log('胡牌', `点炮后继续：P${playerIndex}胡P${fromPlayer}的牌退出，P${next}开始摸牌`);
        this.startTurn(next);
      }
    }
  }

  /** 执行碰牌 */
  private executePeng(playerIndex: number, tile: TileCode, fromPlayer?: number): void {
    const player = this.state.players[playerIndex];
    const from = fromPlayer ?? this.state.lastDiscard?.playerIndex;
    this.log('碰牌', `P${playerIndex} 碰 ${tileName(tile)}(${tile}) 来自P${from}`);

    // 从手牌中移除2张
    let removed = 0;
    player.hand = player.hand.filter(t => {
      if (t === tile && removed < 2) { removed++; return false; }
      return true;
    });

    // 从牌池中移除最后一张（被碰走）
    if (this.state.discardPool.length > 0 &&
        this.state.discardPool[this.state.discardPool.length - 1] === tile) {
      this.state.discardPool.pop();
    }
    // 从出牌者的 discards 中也移除（UI 不再显示被碰走的牌）
    if (from !== undefined) {
      const fromPlayer = this.state.players[from];
      const discIdx = fromPlayer.discards.lastIndexOf(tile);
      if (discIdx !== -1) fromPlayer.discards.splice(discIdx, 1);
    }

    // 添加副露
    player.melds.push({
      type: MeldType.Peng,
      tiles: [tile, tile, tile],
      from,
    });

    player.hand = sortHand(player.hand);

    this.emit('peng', { playerIndex, tile, from });

    // 碰后需要出牌
    this.state.currentPlayerIndex = playerIndex;

    if (!this.isPlayerAI(playerIndex)) {
      this.updateTingInfo(player);
      // 等真人出牌
    } else {
      this.scheduleAI(() => {
        const decision = this.getAI(playerIndex).getBestDiscard(player, this.state);
        this.executeDiscard(playerIndex, decision.tile!);
      }, 'think');
    }
  }

  /** 执行杠牌 */
  private executeGang(
    playerIndex: number,
    tile: TileCode,
    gangType: MeldType,
    fromPlayer?: number
  ): void {
    const player = this.state.players[playerIndex];
    this.log('杠牌', `P${playerIndex} ${gangType} ${tileName(tile)}(${tile}) 来自P${fromPlayer ?? '自己'}`);

    switch (gangType) {
      case MeldType.AnGang: {
        // 暗杠：从手牌移除4张
        player.hand = player.hand.filter(t => t !== tile);
        player.melds.push({ type: MeldType.AnGang, tiles: [tile, tile, tile, tile] });
        break;
      }
      case MeldType.MingGang: {
        // 明杠：从手牌移除3张
        let removed = 0;
        player.hand = player.hand.filter(t => {
          if (t === tile && removed < 3) { removed++; return false; }
          return true;
        });
        // 从牌池移除
        if (this.state.discardPool.length > 0 &&
            this.state.discardPool[this.state.discardPool.length - 1] === tile) {
          this.state.discardPool.pop();
        }
        // 从出牌者的 discards 中也移除
        const mingFrom = fromPlayer ?? this.state.lastDiscard?.playerIndex;
        if (mingFrom !== undefined) {
          const fromP = this.state.players[mingFrom];
          const discIdx = fromP.discards.lastIndexOf(tile);
          if (discIdx !== -1) fromP.discards.splice(discIdx, 1);
        }
        player.melds.push({
          type: MeldType.MingGang,
          tiles: [tile, tile, tile, tile],
          from: mingFrom,
        });
        break;
      }
      case MeldType.BuGang: {
        // 补杠：从手牌移除1张，碰变杠
        const pengMeld = player.melds.find(m => m.type === MeldType.Peng && m.tiles[0] === tile);
        if (pengMeld) {
          const idx = player.hand.indexOf(tile);
          if (idx !== -1) player.hand.splice(idx, 1);
          pengMeld.type = MeldType.BuGang;
          pengMeld.tiles.push(tile);
        }
        break;
      }
    }

    player.hand = sortHand(player.hand);

    // 杠牌结算
    const settlement = settleGang(gangType, playerIndex, fromPlayer, this.state.players);
    this.state.gangSettlements.push(settlement);

    this.emit('gang', { playerIndex, tile, gangType });
    this.emit('gang_settle', { settlement });

    // 杠后从牌山末尾摸一张牌
    if (this.state.wall.length > 0) {
      const drawnTile = this.state.wall.pop()!;
      player.hand.push(drawnTile);
      updateRemainingTiles(this.state.remainingTiles, drawnTile, -1);
      player.hand = sortHand(player.hand);

      this.emit('draw', { playerIndex, tile: drawnTile, isGangDraw: true });

      // 检查杠后自摸
      const selfActions = getAvailableActions(player, drawnTile, true, this.state);
      if (selfActions.length > 0) {
        if (!this.isPlayerAI(playerIndex)) {
          this.pendingActions = [...selfActions, { type: ActionType.Pass }];
          this.waitingForHuman = true;
          this.pendingContext = { isSelfDraw: true };
          this.emit('wait_action', {
            playerIndex,
            actions: this.pendingActions,
            tile: drawnTile,
            isSelfDraw: true,
          });
          return;
        } else {
          const decision = this.getAI(playerIndex).decideAction(player, selfActions, this.state);
          if (decision.action === ActionType.Hu) {
            this.scheduleAI(() => {
              this.executeHu(playerIndex, drawnTile);
            }, 'react');
            return;
          }
          if (decision.action === ActionType.Gang) {
            // 杠上杠
            this.scheduleAI(() => {
              this.executeGang(playerIndex, decision.tile!, decision.gangType!);
            }, 'react');
            return;
          }
        }
      }

      // 杠后出牌
      this.state.currentPlayerIndex = playerIndex;
      if (!this.isPlayerAI(playerIndex)) {
        this.updateTingInfo(player);
      } else {
        this.scheduleAI(() => {
          const decision = this.getAI(playerIndex).getBestDiscard(player, this.state);
          this.executeDiscard(playerIndex, decision.tile!);
        }, 'think');
      }
    } else {
      this.endRound();
    }
  }

  // ==================== 结算 ====================

  /** 结束本局 */
  private endRound(): void {
    this.log('结算', `=== 本局结束 === 胡牌数=${this.state.huCount} 牌山剩${this.state.wall.length}`);
    this.state.phase = GamePhase.Settlement;
    this.emit('phase_change', { phase: GamePhase.Settlement });

    // 判断是流局还是正常结束
    const isLiuJu = this.state.huCount < 3 && this.state.wall.length === 0;

    if (isLiuJu) {
      // 流局查叫
      const liuJuResult = settleLiuJu(this.state.players, this.state);
      this.roundSettlement = liuJuResult;

      // 应用分数
      for (let i = 0; i < PLAYER_COUNT; i++) {
        this.state.players[i].score += liuJuResult.scoreChanges[i];
      }

      this.emit('liu_ju', { settlement: liuJuResult });
    } else {
      // 正常结束（3家胡牌或其他）
      // 将记录的胡牌信息构建到结算结果中
      this.roundSettlement = {
        scoreChanges: this.state.players.map(p => p.score),
        huResults: this.state.huResults.map(hr => ({
          playerIndex: hr.playerIndex,
          huResult: hr.huResult,
          fromPlayer: hr.fromPlayer,
          isSelfDraw: hr.isSelfDraw,
          totalScore: hr.totalScore,
        })),
        gangResults: this.state.gangSettlements,
      };
    }

    this.state.phase = GamePhase.GameOver;
    this.emit('round_end', { settlement: this.roundSettlement });
    this.emit('phase_change', { phase: GamePhase.GameOver });
  }

  // ==================== 工具方法 ====================

  /** AI 延迟执行（模拟思考，随机化延迟让节奏更自然） */
  private scheduleAI(fn: () => void, mode: 'think' | 'react' = 'think'): void {
    if (this.aiDelay <= 0) {
      fn(); // 无延迟直接执行（测试模式）
      return;
    }
    let delay: number;
    if (mode === 'react') {
      // 碰/杠/胡等快速反应：0.6~1.6秒
      delay = 600 + Math.random() * 1000;
    } else {
      // 出牌思考：1.5~4.0秒（真人需要想想出什么牌，偶尔会更慢）
      delay = 1500 + Math.random() * 2500;
      // 10%概率额外慢一些（模拟真人犹豫）
      if (Math.random() < 0.1) {
        delay += 1500 + Math.random() * 2000;
      }
    }
    setTimeout(fn, delay);
  }

  /** 创建空状态 */
  private createEmptyState(): GameState {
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
    return {
      phase: GamePhase.Init,
      players,
      wall: [],
      discardPool: [],
      currentPlayerIndex: 0,
      dealerIndex: 0,
      lastDiscard: null,
      huCount: 0,
      gangSettlements: [],
      huResults: [],
      remainingTiles: new Map(),
      turnCount: 0,
      diceResult: null,
      wallSegments: [],
      seed: 0,
    };
  }

  /**
   * 获取真人玩家的手牌（排序后）
   * 方便 UI 直接使用
   */
  getHumanHand(): TileCode[] {
    return sortHand(this.state.players[0].hand);
  }

  /**
   * 获取推荐定缺花色
   */
  getRecommendedQueMen(): Suit {
    return this.getAI(1).chooseQueMen(this.state.players[0].hand);
  }

  /**
   * 获取指定玩家的公开信息（AI 看不到手牌）
   */
  getPlayerPublicInfo(playerIndex: number) {
    const p = this.state.players[playerIndex];
    return {
      index: p.index,
      role: p.role,
      handSize: p.hand.length,
      melds: p.melds,
      discards: p.discards,
      queMen: p.queMen,
      isHu: p.isHu,
      huOrder: p.huOrder,
      score: p.score,
    };
  }
}
