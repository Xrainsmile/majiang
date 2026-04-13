/**
 * ============================================================
 *  牌河追踪器（TileTracker）—— 基于不完全信息的剩余牌推算
 *  
 *  替代上帝视角的 GameState.remainingTiles：
 *  AI 只能通过「已看到的牌」来推算每种牌的剩余数量，包括：
 *    - 自己的手牌
 *    - 所有人的副露（碰、杠）
 *    - 所有人的出牌（牌河 / discardPool）
 *  
 *  总数量(4) - 已见数量 = 推算剩余数量
 *  
 *  参考：Pomax/mahjong 的 TileTracker 理念
 * ============================================================
 */

import {
  TileCode, PlayerState, GameState,
  ALL_TILE_CODES, TILE_COUNT_PER_TYPE,
} from './types';

/**
 * 基于不完全信息推算剩余牌数
 * @param aiPlayerIndex AI 自己的座位号
 * @param gameState 当前游戏状态
 * @returns 与 GameState.remainingTiles 相同格式的 Map<TileCode, number>
 */
export function estimateRemainingTiles(
  aiPlayerIndex: number,
  gameState: GameState
): Map<TileCode, number> {
  // 初始化：每种牌 4 张
  const seen = new Map<TileCode, number>();
  for (const code of ALL_TILE_CODES) {
    seen.set(code, 0);
  }

  // 1. 自己的手牌（AI 知道自己的牌）
  const myHand = gameState.players[aiPlayerIndex].hand;
  for (const tile of myHand) {
    seen.set(tile, (seen.get(tile) || 0) + 1);
  }

  // 2. 所有人的副露（公开信息）
  for (const player of gameState.players) {
    for (const meld of player.melds) {
      for (const tile of meld.tiles) {
        seen.set(tile, (seen.get(tile) || 0) + 1);
      }
    }
  }

  // 3. 所有人的出牌（牌河，公开信息）
  for (const player of gameState.players) {
    for (const tile of player.discards) {
      seen.set(tile, (seen.get(tile) || 0) + 1);
    }
  }

  // 推算剩余：总数 - 已见 = 可能还在牌山或其他人手中
  const remaining = new Map<TileCode, number>();
  for (const code of ALL_TILE_CODES) {
    const seenCount = seen.get(code) || 0;
    const remain = Math.max(0, TILE_COUNT_PER_TYPE - seenCount);
    remaining.set(code, remain);
  }

  return remaining;
}
