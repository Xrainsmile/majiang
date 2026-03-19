/**
 * GameController.ts 单元测试
 * 测试完整游戏流程：开局→定缺→出牌循环→结算
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GameController, GameEvent } from '../core/GameController';
import { GamePhase, Suit, ActionType, PlayerRole } from '../core/types';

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
    it('startNewRound 后阶段正确', () => {
      controller.startNewRound(0);
      const state = controller.getState();
      // 无定缺，直接进入 Playing
      expect(state.phase).toBe(GamePhase.Playing);
    });

    it('发牌后事件触发', () => {
      controller.startNewRound(0);
      const dealEvent = events.find(e => e.type === 'deal_complete');
      expect(dealEvent).toBeDefined();
    });

    it('AI 不再自动定缺（两花色无需定缺）', () => {
      controller.startNewRound(0);
      const dingQueEvents = events.filter(e => e.type === 'ding_que');
      // 无定缺事件
      expect(dingQueEvents.length).toBe(0);
    });

    it('发牌数量正确', () => {
      controller.startNewRound(0);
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
      controller.startNewRound(0);
      controller.humanDingQue(Suit.Tong);
      // 不再触发定缺事件
      const humanDQ = events.find(
        e => e.type === 'ding_que' && e.data?.playerIndex === 0
      );
      expect(humanDQ).toBeUndefined();
    });

    it('startNewRound 直接进入 Playing 阶段', () => {
      controller.startNewRound(0);
      const state = controller.getState();
      expect(state.phase).toBe(GamePhase.Playing);
    });

    it('推荐定缺功能仍正常', () => {
      controller.startNewRound(0);
      const rec = controller.getRecommendedQueMen();
      expect([Suit.Tiao, Suit.Tong]).toContain(rec);
    });

    it('queMen 始终为 null', () => {
      controller.startNewRound(0);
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
      controller.startNewRound(0);

      const state = controller.getState();
      if (state.currentPlayerIndex === 0 && state.phase === GamePhase.Playing) {
        const hand = controller.getHumanHand();
        const tileToPlay = hand[0];

        controller.humanDiscard(tileToPlay);

        // 打出的牌应出现在出牌记录中
        expect(state.players[0].discards).toContain(tileToPlay);
        // 出牌记录应有一条
        expect(state.players[0].discards.length).toBeGreaterThanOrEqual(1);
      }
    });

    it('出牌事件触发', () => {
      controller.startNewRound(0);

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
      controller.startNewRound(0);
      const info = controller.getPlayerPublicInfo(1);
      expect(info.index).toBe(1);
      expect(info.role).toBe(PlayerRole.AI);
      expect(typeof info.handSize).toBe('number');
      expect(Array.isArray(info.melds)).toBe(true);
      expect(Array.isArray(info.discards)).toBe(true);
    });

    it('AI 手牌数量不暴露具体内容', () => {
      controller.startNewRound(0);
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

      controller.startNewRound(0);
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

      controller.startNewRound(0);
      expect(e1.length).toBeGreaterThan(0);
      expect(e1.length).toBe(e2.length);
    });
  });
});
