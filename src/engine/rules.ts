import type { SuitName } from './tiles';

export interface RuleConfig {
  readonly id: string;
  readonly name: string;
  /** 参与的花色，顺序即花色下标 */
  readonly suits: readonly SuitName[];
  /** 换三张 */
  readonly swapThree: boolean;
  /** 定缺（关闭后无花猪、无缺门限制） */
  readonly dingque: boolean;
  /** 底分（虚拟豆） */
  readonly baseScore: number;
  /** 封顶番数；null = 不封顶 */
  readonly maxFan: number | null;
  /** true = 自摸 +1 番；false = 自摸加底 */
  readonly zimoAddFan: boolean;
  /** 一炮多响 */
  readonly allowMultiRon: boolean;
  /** 呼叫转移 */
  readonly callTransfer: boolean;
  /** 血战至几家胡牌后结束 */
  readonly maxWinners: number;
  /** 牌山为空时禁止开杠（引擎在任何模式下都要求杠后有牌可补） */
  readonly forbidGangAtEmptyWall: boolean;
}

export const SICHUAN_108: RuleConfig = {
  id: 'sichuan108',
  name: '三花色血战到底',
  suits: ['wan', 'tiao', 'tong'],
  swapThree: true,
  dingque: true,
  baseScore: 100,
  maxFan: 5,
  zimoAddFan: true,
  allowMultiRon: true,
  callTransfer: true,
  maxWinners: 3,
  forbidGangAtEmptyWall: true,
};

export const SICHUAN_72: RuleConfig = {
  id: 'sichuan72',
  name: '两花色条筒快节奏血战',
  suits: ['tiao', 'tong'],
  swapThree: false,
  dingque: false,
  baseScore: 100,
  maxFan: 5,
  zimoAddFan: true,
  allowMultiRon: true,
  callTransfer: true,
  maxWinners: 3,
  forbidGangAtEmptyWall: true,
};

export function withOverrides(base: RuleConfig, patch: Partial<RuleConfig>): RuleConfig {
  return { ...base, ...patch };
}
