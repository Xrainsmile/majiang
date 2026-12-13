import { RANK_LABEL, SUIT_LABEL, rankOf, suitOf, type SuitName } from '../engine/tiles';

/**
 * 语音样本对照表。
 * 文件放到 public/voice/<音色>/ 下，每个子目录一套。开局从有 mp3 的目录里随机抽一套。
 * 路径与制作脚本的目录一致，例如 public/voice/juya/01_pai/wan_1.mp3。
 * live：现在就会播；没有文件时用系统语音说 text。
 * ready：只有对应 mp3 进包之后才播，制作期间不额外出声。
 * source=pack 的文件已在交付的音效包里。source=record 留给还没交付的新词。
 */
export type ClipMode = 'live' | 'ready';
export type ClipSource = 'pack' | 'record';

export interface VoiceClip {
  readonly id: string;
  readonly text: string;
  readonly file: string;
  readonly mode: ClipMode;
  readonly source: ClipSource;
}

function tile(suit: SuitName, rank: number): VoiceClip {
  const n = rank + 1;
  return {
    id: `${suit}_${n}`,
    text: `${RANK_LABEL[rank]}${SUIT_LABEL[suit]}`,
    file: `01_pai/${suit}_${n}.mp3`,
    mode: 'live',
    source: 'pack',
  };
}

function clip(id: string, text: string, file: string, mode: ClipMode, source: ClipSource): VoiceClip {
  return { id, text, file, mode, source };
}

const TILES: readonly VoiceClip[] = (['wan', 'tiao', 'tong'] as const).flatMap((suit) =>
  Array.from({ length: 9 }, (_, rank) => tile(suit, rank)),
);

/** 游戏现在会说的 5 句，加上 27 张牌名 */
const CALLS: readonly VoiceClip[] = [
  clip('peng', '碰', '02_dongzuo/peng.mp3', 'live', 'pack'),
  clip('guafeng', '刮风', '02_dongzuo/guafeng.mp3', 'live', 'pack'),
  clip('xiayu', '下雨', '02_dongzuo/xiayu.mp3', 'live', 'pack'),
  clip('zimo', '自摸', '03_hu/zimo.mp3', 'live', 'pack'),
  clip('hule', '胡了', '03_hu/hule.mp3', 'live', 'pack'),
];

/** 结算横幅。查大叫不能用制作脚本里的「查叫」顶替。 */
const SETTLEMENT: readonly VoiceClip[] = [
  clip('chahuazhu', '查花猪', '04_jiesuan/chahuazhu.mp3', 'ready', 'pack'),
  clip('tuishui', '退税', '04_jiesuan/tuishui.mp3', 'ready', 'pack'),
  clip('chadajiao', '查大叫', '04_jiesuan/chadajiao.mp3', 'ready', 'pack'),
];

/** 胡牌后补播的一条番型。引擎实际用词优先，和脚本不一致的另录。 */
const FANS: readonly VoiceClip[] = [
  clip('pinghu', '平胡', '03_hu/pinghu.mp3', 'ready', 'pack'),
  clip('qingyise', '清一色', '03_hu/qingyise.mp3', 'ready', 'pack'),
  clip('jingoudiao', '金钩钓', '03_hu/jingoudiao.mp3', 'ready', 'pack'),
  clip('jiangdui', '将对', '03_hu/jiangdui.mp3', 'ready', 'pack'),
  clip('gangshangkaihua', '杠上开花', '03_hu/gangshangkaihua.mp3', 'ready', 'pack'),
  clip('gangshangpao', '杠上炮', '03_hu/gangshangpao.mp3', 'ready', 'pack'),
  clip('qiangganghu', '抢杠胡', '03_hu/qiangganghu.mp3', 'ready', 'pack'),
  clip('haidilaoyue', '海底捞月', '03_hu/haidilaoyue.mp3', 'ready', 'pack'),
  clip('anqidui', '暗七对', '03_hu/anqidui.mp3', 'ready', 'pack'),
  clip('daiyaojiu', '带幺九', '03_hu/daiyaojiu.mp3', 'ready', 'pack'),
  clip('duiduihu', '对对胡', '03_hu/duiduihu.mp3', 'ready', 'pack'),
  clip('gen', '根', '03_hu/gen.mp3', 'ready', 'pack'),
  clip('tianhu', '天胡', '03_hu/tianhu.mp3', 'ready', 'pack'),
  clip('dihu', '地胡', '03_hu/dihu.mp3', 'ready', 'pack'),
];

export const VOICE_CLIPS: readonly VoiceClip[] = [...TILES, ...CALLS, ...SETTLEMENT, ...FANS];

const BY_ID = new Map(VOICE_CLIPS.map((c) => [c.id, c]));
const BY_FILE = new Map(VOICE_CLIPS.map((c) => [c.file, c]));

const FAN_ID: Readonly<Record<string, string>> = {
  平胡: 'pinghu',
  清一色: 'qingyise',
  金钩钓: 'jingoudiao',
  将对: 'jiangdui',
  杠上开花: 'gangshangkaihua',
  杠上炮: 'gangshangpao',
  抢杠胡: 'qiangganghu',
  海底捞月: 'haidilaoyue',
  暗七对: 'anqidui',
  带幺九: 'daiyaojiu',
  对对胡: 'duiduihu',
  根: 'gen',
  天胡: 'tianhu',
  地胡: 'dihu',
  自摸: 'zimo',
};

export function clipById(id: string): VoiceClip | undefined {
  return BY_ID.get(id);
}

export function clipByFile(file: string): VoiceClip | undefined {
  return BY_FILE.get(file);
}

/** 仅匹配现在就会播的句子，避免把「查叫」或结算词误接到系统语音 */
export function liveClipByText(text: string): VoiceClip | undefined {
  return VOICE_CLIPS.find((c) => c.mode === 'live' && c.text === text);
}

export function tileClip(suits: readonly SuitName[], kind: number): VoiceClip | undefined {
  const suit = suits[suitOf(kind)];
  if (!suit) return undefined;
  return BY_ID.get(`${suit}_${rankOf(kind) + 1}`);
}

/** 番型名 → 样本。`根×2` 归到「根」。脚本里的「七对 / 幺九 / 查叫」不接。 */
export function fanClipId(name: string): string | null {
  const base = name.replace(/×\d+$/u, '');
  return FAN_ID[base] ?? null;
}

/** 胡牌后补播一条：取得分最高、且不是刚报过的那句。并列时保留先出现的牌型。 */
export function pickFanClip(
  items: readonly { name: string; fan: number }[],
  skipText?: string,
): VoiceClip | null {
  let best: VoiceClip | null = null;
  let bestFan = -1;
  for (const item of items) {
    const id = fanClipId(item.name);
    const found = id ? BY_ID.get(id) : undefined;
    if (!found || found.text === skipText) continue;
    if (item.fan > bestFan) {
      best = found;
      bestFan = item.fan;
    }
  }
  return best;
}
