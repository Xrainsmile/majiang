import type { GameSnapshot } from '../engine/game';
import type { AICandidate, AILevel, AIOptions } from './levels';
import type { Action } from '../engine/game';

/** 主线程 → Worker 的请求 */
export type AIRequest =
  | {
      readonly id: number;
      readonly type: 'decide';
      readonly snapshot: GameSnapshot;
      readonly seat: number;
      readonly level: AILevel;
      readonly options?: AIOptions;
    }
  | {
      readonly id: number;
      readonly type: 'replay';
      readonly snapshot: GameSnapshot;
      readonly seat: number;
      readonly options?: AIOptions;
      /** 只评估这些动作（玩家实际可选的牌），为空则评估全部 */
      readonly candidateTiles?: readonly number[];
    };

/** Worker → 主线程的响应 */
export interface AIResponse {
  readonly id: number;
  readonly ok: boolean;
  readonly error?: string;
  readonly action?: Action;
  readonly candidates?: readonly AICandidate[];
  readonly elapsedMs?: number;
}
