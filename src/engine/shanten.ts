import { isWinning } from './decompose';

const CACHE_LIMIT = 300_000;
const cache = new Map<string, number>();

function keyOf(counts: readonly number[], openMelds: number): string {
  let key = String(openMelds);
  for (let i = 0; i < counts.length; i += 1) key += `,${counts[i]}`;
  return key;
}

/** 标准型向听数：8 - 2×面子 - 搭子 - 将（面子/搭子上限 4 组） */
function searchStandard(counts: number[], openMelds: number): number {
  const n = counts.length;
  let best = 8;

  const rec = (from: number, melds: number, taatsu: number, pair: number): void => {
    const groups = Math.min(melds + openMelds, 4);
    const tt = Math.min(taatsu, 4 - groups);
    const cur = 8 - 2 * groups - tt - pair;
    if (cur < best) best = cur;
    if (best <= -1) return;

    let j = from;
    while (j < n && counts[j] === 0) j += 1;
    if (j >= n) return;
    const rank = j % 9;

    if (counts[j] >= 3) {
      counts[j] -= 3;
      rec(j, melds + 1, taatsu, pair);
      counts[j] += 3;
    }
    if (counts[j] >= 2) {
      if (pair === 0) {
        counts[j] -= 2;
        rec(j, melds, taatsu, 1);
        counts[j] += 2;
      }
      counts[j] -= 2;
      rec(j, melds, taatsu + 1, pair);
      counts[j] += 2;
    }
    if (rank <= 6 && counts[j + 1] > 0 && counts[j + 2] > 0) {
      counts[j] -= 1;
      counts[j + 1] -= 1;
      counts[j + 2] -= 1;
      rec(j, melds + 1, taatsu, pair);
      counts[j] += 1;
      counts[j + 1] += 1;
      counts[j + 2] += 1;
    }
    if (rank <= 7 && counts[j + 1] > 0) {
      counts[j] -= 1;
      counts[j + 1] -= 1;
      rec(j, melds, taatsu + 1, pair);
      counts[j] += 1;
      counts[j + 1] += 1;
    }
    if (rank <= 6 && counts[j + 2] > 0) {
      counts[j] -= 1;
      counts[j + 2] -= 1;
      rec(j, melds, taatsu + 1, pair);
      counts[j] += 1;
      counts[j + 2] += 1;
    }
    const saved = counts[j];
    counts[j] = 0;
    rec(j + 1, melds, taatsu, pair);
    counts[j] = saved;
  };

  rec(0, 0, 0, 0);
  return best;
}

function shantenSevenPairs(counts: readonly number[], openMelds: number): number {
  if (openMelds > 0) return 99;
  let pairs = 0;
  let kinds = 0;
  for (const c of counts) {
    if (c > 0) kinds += 1;
    pairs += Math.floor(c / 2);
  }
  let s = 6 - pairs;
  if (pairs + kinds < 7) s += 7 - pairs - kinds;
  return s;
}

/** 向听数；-1 表示已成胡牌型 */
export function shanten(counts: readonly number[], openMelds: number): number {
  const key = keyOf(counts, openMelds);
  const hit = cache.get(key);
  if (hit !== undefined) return hit;

  let best = searchStandard(counts.slice(), openMelds);
  if (openMelds === 0) {
    const s7 = shantenSevenPairs(counts, openMelds);
    if (s7 < best) best = s7;
  }
  // 公式可能对非胡牌型给出 -1，用精确判定兜底
  if (best <= -1 && !isWinning(counts, openMelds)) best = 0;
  if (cache.size > CACHE_LIMIT) cache.clear();
  cache.set(key, best);
  return best;
}

/** 精确听牌：加入哪张牌后构成胡牌型（不考虑剩余张数） */
export function waitsOf(counts: readonly number[], openMelds: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < counts.length; k += 1) {
    if (counts[k] >= 4) continue;
    const work = counts.slice();
    work[k] += 1;
    if (isWinning(work, openMelds)) out.push(k);
  }
  return out;
}
