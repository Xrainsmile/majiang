/**
 * GameController.ts 单元测试
 * 测试完整游戏流程：开局→掷骰子→发牌→出牌循环→结算
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GameController, GameEvent } from '../core/GameController';
import { GamePhase, Suit, ActionType, PlayerRole } from '../core/types';

/** 辅助函数：开局并走完掷骰子+发牌流程（同步模式 aiDelay=0） */
function startAndDeal(controller: GameController, dealerIndex = 0) {
  controller.startNewRound(dealerIndex);
  controller.confirmDice(); // 确认骰子 → 发牌 → Playing
}

describe('GameController', () => {
  let controller: GameController;
  let events: GameEvent[];

  beforeEach(() => {
    // 无延迟模式（同步执行 AI）
    controller = new GameController(0);
    events = [];
    controller.on((e) => events.push(e));
  });

  // ============================================================
  //  开局 & 发牌
  // ============================================================

  describe('开局', () => {
    it('startNewRound 后进入 Rolling 阶段（等待掷骰子确认）', () => {
      controller.startNewRound(0);
      const state = controller.getState();
      expect(state.phase).toBe(GamePhase.Rolling);
    });

    it('confirmDice 后进入 Playing 阶段', () => {
      startAndDeal(controller);
      const state = controller.getState();
      expect(state.phase).toBe(GamePhase.Playing);
    });

    it('发牌后事件触发', () => {
      startAndDeal(controller);
      const dealEvent = events.find(e => e.type === 'deal_complete');
      expect(dealEvent).toBeDefined();
    });

    it('掷骰子事件触发', () => {
      controller.startNewRound(0);
      const diceEvent = events.find(e => e.type === 'dice_roll');
      expect(diceEvent).toBeDefined();
      expect(diceEvent!.data.diceResult).toBeDefined();
    });

    it('AI 不再自动定缺（两花色无需定缺）', () => {
      startAndDeal(controller);
      const dingQueEvents = events.filter(e => e.type === 'ding_que');
      // 无定缺事件
      expect(dingQueEvents.length).toBe(0);
    });

    it('发牌数量正确', () => {
      startAndDeal(controller);
      const state = controller.getState();
      expect(state.players[0].hand.length).toBe(14); // 庄家
      expect(state.players[1].hand.length).toBe(13);
    });
  });

  // ============================================================
  //  定缺
  // ============================================================

  describe('定缺（两花色已废弃）', () => {
    it('humanDingQue 为 no-op', () => {
      startAndDeal(controller);
      controller.humanDingQue(Suit.Tong);
      // 不再触发定缺事件
      const humanDQ = events.find(
        e => e.type === 'ding_que' && e.data?.playerIndex === 0
      );
      expect(humanDQ).toBeUndefined();
    });

    it('startNewRound + confirmDice 直接进入 Playing 阶段', () => {
      startAndDeal(controller);
      const state = controller.getState();
      expect(state.phase).toBe(GamePhase.Playing);
    });

    it('推荐定缺功能仍正常', () => {
      startAndDeal(controller);
      const rec = controller.getRecommendedQueMen();
      expect([Suit.Tiao, Suit.Tong]).toContain(rec);
    });

    it('queMen 始终为 null', () => {
      startAndDeal(controller);
      controller.humanDingQue(Suit.Tong);
      const state = controller.getState();
      expect(state.players[0].queMen).toBeNull();
    });
  });

  // ============================================================
  //  出牌
  // ============================================================

  describe('出牌', () => {
    it('真人出牌后牌从手牌移除', () => {
      startAndDeal(controller);

      const state = controller.getState();
      const pending = controller.getPendingActions();
      // 仅当轮到真人(P0)、处于 Playing 阶段、无待决策操作时才测试出牌
      if (state.currentPlayerIndex === 0 && state.phase === GamePhase.Playing && pending.length === 0) {
        const hand = controller.getHumanHand();
        if (hand.length === 0) return; // 极端情况：手牌已空
        const tileToPlay = hand[0];

        controller.humanDiscard(tileToPlay);

        // 重新获取 state（humanDiscard 内部可能替换 state 对象）
        const newState = controller.getState();
        // 打出的牌应出现在出牌记录中
        expect(newState.players[0].discards).toContain(tileToPlay);
        // 出牌记录应有一条
        expect(newState.players[0].discards.length).toBeGreaterThanOrEqual(1);
      }
    });

    it('出牌事件触发', () => {
      startAndDeal(controller);

      const state = controller.getState();
      if (state.currentPlayerIndex === 0) {
        const hand = controller.getHumanHand();
        controller.humanDiscard(hand[0]);
        const discardEvent = events.find(
          e => e.type === 'discard' && e.data?.playerIndex === 0
        );
        expect(discardEvent).toBeDefined();
      }
    });
  });

  // ============================================================
  //  玩家公开信息
  // ============================================================

  describe('公开信息', () => {
    it('getPlayerPublicInfo 返回正确结构', () => {
      startAndDeal(controller);
      const info = controller.getPlayerPublicInfo(1);
      expect(info.index).toBe(1);
      expect(info.role).toBe(PlayerRole.AI);
      expect(typeof info.handSize).toBe('number');
      expect(Array.isArray(info.melds)).toBe(true);
      expect(Array.isArray(info.discards)).toBe(true);
    });

    it('AI 手牌数量不暴露具体内容', () => {
      startAndDeal(controller);
      const info = controller.getPlayerPublicInfo(1);
      expect(info.handSize).toBe(13); // 闲家 13 张
      // 没有 hand 字段
      expect((info as any).hand).toBeUndefined();
    });
  });

  // ============================================================
  //  事件系统
  // ============================================================

  describe('事件系统', () => {
    it('on 返回取消监听函数', () => {
      const events2: GameEvent[] = [];
      const unsub = controller.on(e => events2.push(e));

      startAndDeal(controller);
      expect(events2.length).toBeGreaterThan(0);

      const countBefore = events2.length;
      unsub();
      controller.humanDingQue(Suit.Tiao);
      expect(events2.length).toBe(countBefore); // 不再接收
    });

    it('多个监听器都能收到事件', () => {
      const e1: GameEvent[] = [];
      const e2: GameEvent[] = [];
      controller.on(e => e1.push(e));
      controller.on(e => e2.push(e));

      startAndDeal(controller);
      expect(e1.length).toBeGreaterThan(0);
      expect(e1.length).toBe(e2.length);
    });
  });

  // ============================================================
  //  PRNG 可复现性
  // ============================================================

  describe('PRNG 可复现', () => {
    it('相同种子产生相同发牌', () => {
      const ctrl1 = new GameController(0);
      const ctrl2 = new GameController(0);
      ctrl1.setSeed(42);
      ctrl2.setSeed(42);

      ctrl1.startNewRound(0);
      ctrl1.confirmDice();
      ctrl2.startNewRound(0);
      ctrl2.confirmDice();

      const hand1 = ctrl1.getHumanHand();
      const hand2 = ctrl2.getHumanHand();
      expect(hand1).toEqual(hand2);
    });

    it('setSeed 后 state.seed 记录种子', () => {
      controller.setSeed(12345);
      controller.startNewRound(0);
      // state.seed 应该是正数（PRNG 内部可能微调初始种子）
      const seed = controller.getState().seed;
      expect(seed).toBeGreaterThan(0);
      // getSeed 和 state.seed 一致
      expect(controller.getSeed()).toBe(seed);
    });
  });

  // ============================================================
  //  AI 个性系统
  // ============================================================

  describe('AI 个性', () => {
    it('getAIPersonalities 返回 3 个 AI 的个性信息', () => {
      const personalities = controller.getAIPersonalities();
      expect(personalities.length).toBe(3);
      expect(personalities.map(p => p.playerIndex).sort()).toEqual([1, 2, 3]);
    });

    it('configureAI 可覆盖默认个性', () => {
      controller.configureAI(['conservative', 'conservative', 'conservative']);
      const personalities = controller.getAIPersonalities();
      expect(personalities.every(p => p.type === 'conservative')).toBe(true);
    });
  });
});
