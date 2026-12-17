import type { Action } from '../engine/game';
import type { MatchRecord } from '../storage/db';

export type RankName = '未定段' | '初学' | '入门' | '熟手' | '好手' | '高手' | '大师';
export type StyleName = '牌路未定' | '做清一色' | '做七对' | '做对对' | '爱杠' | '爱碰' | '多自摸' | '求速胡' | '牌路杂';

export interface IdentityView {
  readonly rank: RankName;
  readonly style: StyleName;
  readonly rankLine: string;
  readonly tips: readonly string[];
  readonly games: number;
}

const WINDOW = 20;
const MIN_GAMES = 5;
const HARD_MIN = 8;
const SUITS = ['万', '条', '筒'] as const;

const LADDER: readonly { readonly name: RankName; readonly rate: number; readonly avg: number }[] = [
  { name: '大师', rate: 0.6, avg: 1000 },
  { name: '高手', rate: 0.55, avg: 700 },
  { name: '好手', rate: 0.5, avg: 400 },
  { name: '熟手', rate: 0.45, avg: 200 },
  { name: '入门', rate: 0.35, avg: 0 },
];

/** 四舍五入。小数部分正好是 0.5 时远离 0。count <= 0 时返回 0。 */
export function roundMean(total: number, count: number): number {
  if (count <= 0) return 0;
  const q = total / count;
  const sign = q < 0 ? -1 : 1;
  const abs = Math.abs(q);
  const base = Math.floor(abs);
  const frac = abs - base;
  const up = frac > 0.5 || Math.abs(frac - 0.5) < 1e-9;
  return sign * (base + (up ? 1 : 0));
}

function windowOf(matches: readonly MatchRecord[]): MatchRecord[] {
  return matches
    .slice()
    .sort((a, b) => {
      if (a.timestamp !== b.timestamp) return b.timestamp - a.timestamp;
      if (a.id === b.id) return 0;
      return a.id < b.id ? 1 : -1;
    })
    .slice(0, WINDOW);
}

function hasFan(record: MatchRecord, name: string): boolean {
  return record.fanItems.some((item) => item === name || item.startsWith(`${name} `));
}

const CLAIM_RESPONSE = new Set<Action['type']>(['pass', 'ron', 'pong', 'ming_gang']);

interface ActionTally {
  readonly dealIn: number;
  readonly pong: number;
  readonly gang: number;
}

/**
 * 胡优先于碰和明杠。同一轮应答里有别人胡时，记 1 次点炮（仅自己打出的那张），
 * 这轮声明的碰和明杠不成立。补杠后紧跟别人胡是抢杠，这手补杠不成立。
 */
function tallyActions(actions: readonly Action[]): ActionTally {
  let dealIn = 0;
  let pong = 0;
  let gang = 0;
  let index = 0;
  while (index < actions.length) {
    const action = actions[index];
    if (action.type === 'discard') {
      const responses: Action[] = [];
      index += 1;
      while (index < actions.length && CLAIM_RESPONSE.has(actions[index].type)) {
        responses.push(actions[index]);
        index += 1;
      }
      const hu = responses.some((item) => item.type === 'ron' && item.seat !== action.seat);
      if (action.seat === 0 && hu) dealIn += 1;
      if (!hu) {
        for (const item of responses) {
          if (item.seat !== 0) continue;
          if (item.type === 'pong') pong += 1;
          if (item.type === 'ming_gang') gang += 1;
        }
      }
      continue;
    }
    if (action.seat === 0 && action.type === 'an_gang') gang += 1;
    if (action.seat === 0 && action.type === 'bu_gang') {
      let robbed = false;
      for (let look = index + 1; look < actions.length; look += 1) {
        const next = actions[look];
        if (next.type !== 'pass' && next.type !== 'ron') break;
        if (next.type === 'ron' && next.seat !== 0) robbed = true;
      }
      if (!robbed) gang += 1;
    }
    index += 1;
  }
  return { dealIn, pong, gang };
}

function isHard(level: string): boolean {
  return level === 'medium' || level === 'master';
}

function rateRank(wins: number, games: number, avg: number): RankName {
  for (const step of LADDER) {
    if (wins / games >= step.rate && avg >= step.avg) return step.name;
  }
  return '初学';
}

function assessStyle(rows: readonly MatchRecord[]): StyleName {
  if (rows.length < MIN_GAMES) return '牌路未定';
  const wins = rows.filter((row) => row.won);
  const qing = wins.filter((row) => hasFan(row, '清一色')).length;
  if (qing >= 2 && qing * 2 >= wins.length) return '做清一色';
  const seven = wins.filter((row) => hasFan(row, '暗七对')).length;
  if (seven >= 2 && seven * 2 >= wins.length) return '做七对';
  const pung = wins.filter((row) => hasFan(row, '对对胡') || hasFan(row, '将对') || hasFan(row, '金钩钓')).length;
  if (pung >= 2 && pung * 2 >= wins.length) return '做对对';
  const tallies = rows.map((row) => tallyActions(row.actionLog));
  const gangs = tallies.reduce((sum, tally) => sum + tally.gang, 0);
  if (gangs >= rows.length) return '爱杠';
  const pongs = tallies.reduce((sum, tally) => sum + tally.pong, 0);
  if (pongs >= rows.length * 2) return '爱碰';
  const zimo = wins.filter((row) => row.zimo).length;
  if (wins.length >= 3 && zimo * 10 >= wins.length * 7) return '多自摸';
  const ping = wins.filter((row) => hasFan(row, '平胡')).length;
  if (wins.length >= 3 && ping * 10 >= wins.length * 6) return '求速胡';
  return '牌路杂';
}

function dingqueSuit(record: MatchRecord): number | null {
  if (record.modeId !== 'sichuan108') return null;
  for (const action of record.actionLog) {
    if (action.type === 'dingque' && action.seat === 0) return action.suit;
  }
  return null;
}

function dingqueTip(rows: readonly MatchRecord[]): string | null {
  const games = rows.filter((row) => row.modeId === 'sichuan108');
  if (games.length < MIN_GAMES) return null;
  const buckets = [0, 1, 2].map((suit) => ({
    suit,
    records: games.filter((row) => dingqueSuit(row) === suit),
  }));
  const eligible = buckets.filter((bucket) => {
    if (bucket.records.length * 10 < games.length * 7) return false;
    const avg = roundMean(
      bucket.records.reduce((sum, row) => sum + row.delta, 0),
      bucket.records.length,
    );
    return avg < 0;
  });
  if (eligible.length === 0) return null;
  eligible.sort((a, b) => {
    if (a.records.length !== b.records.length) return b.records.length - a.records.length;
    const avgA = roundMean(a.records.reduce((sum, row) => sum + row.delta, 0), a.records.length);
    const avgB = roundMean(b.records.reduce((sum, row) => sum + row.delta, 0), b.records.length);
    if (avgA !== avgB) return avgA - avgB;
    return a.suit - b.suit;
  });
  const best = eligible[0];
  const avg = roundMean(
    best.records.reduce((sum, row) => sum + row.delta, 0),
    best.records.length,
  );
  return `108 张里有 ${best.records.length} 局定缺定${SUITS[best.suit]}，这几局场均亏 ${Math.abs(avg)}。定缺换一门。`;
}

function assessTips(rows: readonly MatchRecord[], style: StyleName): readonly string[] {
  if (rows.length < MIN_GAMES) return ['再打满 5 局再看牌风。'];
  const wins = rows.filter((row) => row.won).length;
  const tallies = rows.map((row) => tallyActions(row.actionLog));
  const dealIn = tallies.reduce((sum, tally) => sum + tally.dealIn, 0);
  const pongs = tallies.reduce((sum, tally) => sum + tally.pong, 0);
  const avg = roundMean(
    rows.reduce((sum, row) => sum + row.delta, 0),
    rows.length,
  );
  const tips: string[] = [];
  const dealt = dealIn >= 4;
  const fewWins = wins / rows.length < 0.35;
  if (dealt) tips.push(`最近 ${rows.length} 局点了 ${dealIn} 次炮。没听牌时，先打定缺和单张。`);
  if (tips.length < 3 && fewWins) tips.push(`最近 ${rows.length} 局只胡了 ${wins} 局。有小牌能胡就先胡。`);
  if (tips.length < 3 && pongs >= rows.length * 2 && wins / rows.length < 0.45) {
    tips.push('碰得勤，胡得不多。差一张再碰。');
  }
  if (tips.length < 3) {
    const ding = dingqueTip(rows);
    if (ding) tips.push(ding);
  }
  if (tips.length < 3 && avg < 0 && !dealt && !fewWins) {
    tips.push(`最近场均亏 ${Math.abs(avg)}。胡到的牌番数偏小。`);
  }
  if (tips.length === 0) tips.push(`牌风是${style}。按这个继续打。`);
  return tips.slice(0, 3);
}

function rankLine(games: number, wins: number, avg: number, rank: RankName, provisional: RankName, hard: number): string {
  if (games < MIN_GAMES) return `再打 ${MIN_GAMES - games} 局，就能看近期手感。`;
  const verb = avg < 0 ? '亏' : '赚';
  const head = `近期手感参考：最近 ${games} 局胡了 ${wins} 局，场均${verb} ${Math.abs(avg)}，接近${rank}。`;
  if (rank === '熟手' && (provisional === '好手' || provisional === '高手' || provisional === '大师')) {
    return `${head}难一点的对局有 ${hard} 局，满 8 局会更接近${provisional}。`;
  }
  return head;
}

export function assessIdentity(matches: readonly MatchRecord[]): IdentityView {
  const rows = windowOf(matches);
  const games = rows.length;
  const style = assessStyle(rows);
  const tips = assessTips(rows, style);
  if (games < MIN_GAMES) {
    return { rank: '未定段', style, rankLine: rankLine(games, 0, 0, '未定段', '未定段', 0), tips, games };
  }
  const wins = rows.filter((row) => row.won).length;
  const avg = roundMean(
    rows.reduce((sum, row) => sum + row.delta, 0),
    games,
  );
  const hard = rows.filter((row) => isHard(row.level)).length;
  const provisional = rateRank(wins, games, avg);
  const gated = (provisional === '好手' || provisional === '高手' || provisional === '大师') && hard < HARD_MIN;
  const rank: RankName = gated ? '熟手' : provisional;
  return { rank, style, rankLine: rankLine(games, wins, avg, rank, provisional, hard), tips, games };
}

/** 近 20 局手感变化。不作为主称号，主称号只看经验等级。 */
export function rankChangeLine(before: RankName, after: RankName): string {
  if (before === after) return `近期手感仍是${before}`;
  return `近期手感从${before}调成${after}`;
}

export function identityTitle(shortId: string, view: IdentityView): string {
  return `${shortId} · 近期手感参考 · ${view.style}`;
}
