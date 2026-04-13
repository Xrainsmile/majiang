/**
 * ============================================================
 *  PRNG（伪随机数生成器）—— Park-Miller 乘法同余算法
 *  
 *  提供可复现的随机数序列：相同种子 → 相同结果
 *  用于游戏核心逻辑（洗牌、掷骰子），实现：
 *    1. 种子回放：知道 seed 就能重现一局牌
 *    2. Bug 复现：记录 seed 方便调试
 *    3. 确定性测试：单元测试不再依赖随机
 * ============================================================
 */

/**
 * Park-Miller PRNG（又名 Lehmer RNG）
 * 
 * 算法：next = (seed * 16807) % 2147483647
 * 周期：2^31 - 2（约 21.5 亿），足够麻将使用
 * 
 * 参考：Pomax/mahjong 项目的 prng.js
 */
export class PRNG {
  private state: number;
  private readonly initialSeed: number;

  /** 
   * @param seed 整数种子。传 0 或不传则自动生成随机种子
   */
  constructor(seed?: number) {
    const s = seed && seed > 0 ? seed : PRNG.generateSeed();
    // 确保种子在有效范围内 [1, 2^31 - 2]
    this.initialSeed = ((s % 2147483646) + 1) | 0;
    this.state = this.initialSeed;
  }

  /** 获取初始种子（用于记录/回放） */
  getSeed(): number {
    return this.initialSeed;
  }

  /**
   * 生成下一个随机数，范围 [0, 1)（等价于 Math.random()）
   */
  random(): number {
    // Park-Miller 常数：a = 16807, m = 2^31 - 1 = 2147483647
    this.state = (this.state * 16807) % 2147483647;
    // 归一化到 [0, 1)
    return (this.state - 1) / 2147483646;
  }

  /**
   * 生成 [0, max) 范围内的整数（等价于 Math.floor(Math.random() * max)）
   */
  randomInt(max: number): number {
    return Math.floor(this.random() * max);
  }

  /**
   * 生成 [min, max] 范围内的整数
   */
  randomIntRange(min: number, max: number): number {
    return min + Math.floor(this.random() * (max - min + 1));
  }

  /**
   * 重置到初始种子（重新开始同一序列）
   */
  reset(): void {
    this.state = this.initialSeed;
  }

  /**
   * 生成基于当前时间的随机种子
   */
  static generateSeed(): number {
    // 使用时间戳 + 一点随机性，确保每次不同
    return ((Date.now() * 9301 + 49297) % 233280) + 1;
  }
}
