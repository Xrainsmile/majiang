export type SuitName = 'wan' | 'tiao' | 'tong';

export const RANKS = 9;
export const COPIES = 4;

export const SUIT_LABEL: Readonly<Record<SuitName, string>> = {
  wan: '万',
  tiao: '条',
  tong: '筒',
};

export const RANK_LABEL: readonly string[] = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];

/** 牌种总数：花色数 × 9（108 张模式 27 种，72 张模式 18 种） */
export function kindTotal(suits: readonly SuitName[]): number {
  return suits.length * RANKS;
}

/** 牌种编码：花色下标 × 9 + 点数下标（0=一 … 8=九） */
export function kindOf(suit: number, rank: number): number {
  return suit * RANKS + rank;
}

export function suitOf(kind: number): number {
  return Math.floor(kind / RANKS);
}

export function rankOf(kind: number): number {
  return kind % RANKS;
}

/** 实体牌编码：牌种 × 4 + 第几张（0..3），全局唯一 */
export function instanceOf(kind: number, copy: number): number {
  return kind * COPIES + copy;
}

export function kindOfInstance(instance: number): number {
  return Math.floor(instance / COPIES);
}

export function copyOfInstance(instance: number): number {
  return instance % COPIES;
}

export function tileLabel(suits: readonly SuitName[], kind: number): string {
  const suit = suits[suitOf(kind)];
  return `${RANK_LABEL[rankOf(kind)]}${SUIT_LABEL[suit]}`;
}

export function buildDeck(suits: readonly SuitName[]): number[] {
  const deck: number[] = [];
  for (let kind = 0; kind < kindTotal(suits); kind += 1) {
    for (let copy = 0; copy < COPIES; copy += 1) deck.push(instanceOf(kind, copy));
  }
  return deck;
}

export function emptyCounts(kindTotalCount: number): number[] {
  return new Array<number>(kindTotalCount).fill(0);
}

export function countsOfInstances(instances: readonly number[], kindTotalCount: number): number[] {
  const counts = emptyCounts(kindTotalCount);
  for (const inst of instances) counts[kindOfInstance(inst)] += 1;
  return counts;
}

export function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/** 确定性随机数（mulberry32），保证牌谱可复现 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
