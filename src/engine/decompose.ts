export interface ConcealedMeld {
  readonly type: 'triplet' | 'sequence';
  readonly kinds: readonly [number, number, number];
}

export interface Decomposition {
  readonly concealed: readonly ConcealedMeld[];
  /** 将牌牌种；七对时为 -1 */
  readonly pair: number;
  readonly sevenPairs: boolean;
}

export function totalTiles(counts: readonly number[]): number {
  let total = 0;
  for (const c of counts) total += c;
  return total;
}

/** 暗七对：门清 + 恰好 14 张 + 每种 0/2/4 张 */
export function isSevenPairs(counts: readonly number[], openMelds: number): boolean {
  if (openMelds !== 0) return false;
  if (totalTiles(counts) !== 14) return false;
  for (const c of counts) {
    if (c !== 0 && c !== 2 && c !== 4) return false;
  }
  return true;
}

/** 剩余牌能否恰好拆成 need 组面子（精确、带回溯） */
function canFormMelds(counts: number[], need: number): boolean {
  let i = 0;
  while (i < counts.length && counts[i] === 0) i += 1;
  if (i >= counts.length) return need === 0;
  if (need === 0) return false;
  const rank = i % 9;

  if (counts[i] >= 3) {
    counts[i] -= 3;
    const ok = canFormMelds(counts, need - 1);
    counts[i] += 3;
    if (ok) return true;
  }
  if (rank <= 6 && counts[i + 1] > 0 && counts[i + 2] > 0) {
    counts[i] -= 1;
    counts[i + 1] -= 1;
    counts[i + 2] -= 1;
    const ok = canFormMelds(counts, need - 1);
    counts[i] += 1;
    counts[i + 1] += 1;
    counts[i + 2] += 1;
    if (ok) return true;
  }
  return false;
}

function collectMelds(counts: number[], need: number, acc: ConcealedMeld[], out: ConcealedMeld[][]): void {
  let i = 0;
  while (i < counts.length && counts[i] === 0) i += 1;
  if (i >= counts.length) {
    if (need === 0) out.push(acc.slice());
    return;
  }
  if (need === 0) return;
  const rank = i % 9;

  if (counts[i] >= 3) {
    counts[i] -= 3;
    acc.push({ type: 'triplet', kinds: [i, i, i] });
    collectMelds(counts, need - 1, acc, out);
    acc.pop();
    counts[i] += 3;
  }
  if (rank <= 6 && counts[i + 1] > 0 && counts[i + 2] > 0) {
    counts[i] -= 1;
    counts[i + 1] -= 1;
    counts[i + 2] -= 1;
    acc.push({ type: 'sequence', kinds: [i, i + 1, i + 2] });
    collectMelds(counts, need - 1, acc, out);
    acc.pop();
    counts[i] += 1;
    counts[i + 1] += 1;
    counts[i + 2] += 1;
  }
}

/** 枚举「4 - 副露数」组面子 + 1 对将的全部拆法 */
export function decomposeStandard(counts: readonly number[], openMelds: number): Decomposition[] {
  const need = 4 - openMelds;
  if (need < 0) return [];
  if (totalTiles(counts) !== need * 3 + 2) return [];
  const work = counts.slice();
  const out: Decomposition[] = [];
  for (let p = 0; p < work.length; p += 1) {
    if (work[p] < 2) continue;
    work[p] -= 2;
    const sets: ConcealedMeld[][] = [];
    collectMelds(work, need, [], sets);
    for (const melds of sets) out.push({ concealed: melds, pair: p, sevenPairs: false });
    work[p] += 2;
  }
  return out;
}

export function isWinning(counts: readonly number[], openMelds: number): boolean {
  if (isSevenPairs(counts, openMelds)) return true;
  const need = 4 - openMelds;
  if (need < 0) return false;
  if (totalTiles(counts) !== need * 3 + 2) return false;
  const work = counts.slice();
  for (let p = 0; p < work.length; p += 1) {
    if (work[p] < 2) continue;
    work[p] -= 2;
    const ok = canFormMelds(work, need);
    work[p] += 2;
    if (ok) return true;
  }
  return false;
}
