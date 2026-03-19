/**
 * types.ts 单元测试
 * 测试编码转换、工具函数等基础功能
 */
import { describe, it, expect } from 'vitest';
import {
  Suit, tileToCode, codeToSuitValue, codeToSuit,
  suitName, tileName, handToCountMap, countMapToHand,
  ALL_TILE_CODES, SUIT_OFFSET, TileValue,
} from '../core/types';

// ============================================================
//  编码转换函数
// ============================================================

describe('tileToCode', () => {
  it('条子牌编码正确 (11~19)', () => {
    for (let v = 1; v <= 9; v++) {
      const code = tileToCode({ suit: Suit.Tiao, value: v as TileValue, id: 0 });
      expect(code).toBe(v + 10);
    }
  });

  it('筒子牌编码正确 (21~29)', () => {
    for (let v = 1; v <= 9; v++) {
      const code = tileToCode({ suit: Suit.Tong, value: v as TileValue, id: 0 });
      expect(code).toBe(v + 20);
    }
  });
});

describe('codeToSuitValue', () => {
  it('条子编码反解正确', () => {
    expect(codeToSuitValue(11)).toEqual({ suit: Suit.Tiao, value: 1 });
    expect(codeToSuitValue(15)).toEqual({ suit: Suit.Tiao, value: 5 });
    expect(codeToSuitValue(19)).toEqual({ suit: Suit.Tiao, value: 9 });
  });

  it('筒子编码反解正确', () => {
    expect(codeToSuitValue(21)).toEqual({ suit: Suit.Tong, value: 1 });
    expect(codeToSuitValue(25)).toEqual({ suit: Suit.Tong, value: 5 });
    expect(codeToSuitValue(29)).toEqual({ suit: Suit.Tong, value: 9 });
  });
});

describe('codeToSuit', () => {
  it('正确识别两种花色', () => {
    expect(codeToSuit(11)).toBe(Suit.Tiao);
    expect(codeToSuit(19)).toBe(Suit.Tiao);
    expect(codeToSuit(21)).toBe(Suit.Tong);
    expect(codeToSuit(29)).toBe(Suit.Tong);
  });
});

// ============================================================
//  中文名称函数
// ============================================================

describe('suitName', () => {
  it('花色中文名正确', () => {
    expect(suitName(Suit.Tiao)).toBe('条');
    expect(suitName(Suit.Tong)).toBe('筒');
  });
});

describe('tileName', () => {
  it('条子牌名称正确', () => {
    expect(tileName(11)).toBe('一条');
    expect(tileName(15)).toBe('五条');
    expect(tileName(19)).toBe('九条');
  });

  it('筒子牌名称正确', () => {
    expect(tileName(21)).toBe('一筒');
    expect(tileName(25)).toBe('五筒');
    expect(tileName(29)).toBe('九筒');
  });
});

// ============================================================
//  手牌计数工具函数
// ============================================================

describe('handToCountMap', () => {
  it('空手牌返回空 Map', () => {
    const map = handToCountMap([]);
    expect(map.size).toBe(0);
  });

  it('正确统计各牌数量', () => {
    const hand = [11, 11, 11, 12, 13, 13, 21, 21];
    const map = handToCountMap(hand);
    expect(map.get(11)).toBe(3);
    expect(map.get(12)).toBe(1);
    expect(map.get(13)).toBe(2);
    expect(map.get(21)).toBe(2);
    expect(map.get(15)).toBeUndefined();
  });

  it('四张相同牌', () => {
    const map = handToCountMap([15, 15, 15, 15]);
    expect(map.get(15)).toBe(4);
    expect(map.size).toBe(1);
  });
});

describe('countMapToHand', () => {
  it('空 Map 返回空数组', () => {
    expect(countMapToHand(new Map())).toEqual([]);
  });

  it('正确还原并排序', () => {
    const map = new Map<number, number>([[21, 2], [13, 1], [11, 3]]);
    const hand = countMapToHand(map);
    expect(hand).toEqual([11, 11, 11, 13, 21, 21]);
  });

  it('与 handToCountMap 互逆', () => {
    const original = [11, 12, 13, 13, 21, 21, 25, 25, 25];
    const map = handToCountMap(original);
    const restored = countMapToHand(map);
    expect(restored).toEqual([...original].sort((a, b) => a - b));
  });
});

// ============================================================
//  常量验证
// ============================================================

describe('常量', () => {
  it('ALL_TILE_CODES 包含 18 种牌', () => {
    expect(ALL_TILE_CODES.length).toBe(18);
  });

  it('SUIT_OFFSET 偏移量正确', () => {
    expect(SUIT_OFFSET[Suit.Tiao]).toBe(10);
    expect(SUIT_OFFSET[Suit.Tong]).toBe(20);
  });
});
