/**
 * ============================================================
 *  URL 参数调试系统
 *  
 *  通过 URL query 参数控制游戏行为，方便调试和回放：
 *  
 *  ?seed=12345     — 指定 PRNG 种子（复现牌局）
 *  ?debug=true     — 开启调试面板（显示种子、AI 个性等）
 *  ?ai=a,c,b       — 指定 3 个 AI 的个性（a=aggressive, c=conservative, b=balanced）
 *  ?delay=0        — AI 延迟毫秒（0=瞬间，用于快速测试）
 *  
 *  示例：
 *    /majiang/?seed=42&debug=true
 *    /majiang/?seed=42&ai=a,a,a&delay=0
 * ============================================================
 */

import { AIPersonalityType } from '../core/AIEngine';

/** 解析后的调试参数 */
export interface DebugParams {
  /** PRNG 种子（0=自动生成） */
  seed: number;
  /** 是否显示调试面板 */
  debug: boolean;
  /** 3 个 AI 的个性指定（null=使用默认） */
  aiPersonalities: AIPersonalityType[] | null;
  /** AI 延迟毫秒（null=使用默认） */
  aiDelay: number | null;
}

/** 个性缩写映射 */
const PERSONALITY_ALIASES: Record<string, AIPersonalityType> = {
  a: 'aggressive',
  c: 'conservative',
  b: 'balanced',
  aggressive: 'aggressive',
  conservative: 'conservative',
  balanced: 'balanced',
};

/**
 * 从当前 URL 解析调试参数
 */
export function parseDebugParams(): DebugParams {
  const params = new URLSearchParams(window.location.search);

  // seed
  const seedStr = params.get('seed');
  const seed = seedStr ? parseInt(seedStr, 10) || 0 : 0;

  // debug
  const debugStr = params.get('debug');
  const debug = debugStr === 'true' || debugStr === '1';

  // ai personalities
  let aiPersonalities: AIPersonalityType[] | null = null;
  const aiStr = params.get('ai');
  if (aiStr) {
    const parts = aiStr.split(',').map(s => s.trim().toLowerCase());
    if (parts.length === 3) {
      const parsed = parts.map(p => PERSONALITY_ALIASES[p]).filter(Boolean);
      if (parsed.length === 3) {
        aiPersonalities = parsed;
      }
    }
  }

  // delay
  const delayStr = params.get('delay');
  const aiDelay = delayStr !== null ? parseInt(delayStr, 10) : null;

  return { seed, debug, aiPersonalities, aiDelay: aiDelay !== null && !isNaN(aiDelay) ? aiDelay : null };
}

/**
 * 生成包含当前种子的分享 URL
 */
export function buildReplayUrl(seed: number, includeDebug: boolean = false): string {
  const base = window.location.origin + window.location.pathname;
  const params = new URLSearchParams();
  params.set('seed', String(seed));
  if (includeDebug) params.set('debug', 'true');
  return `${base}?${params.toString()}`;
}
