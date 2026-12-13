/** 一套已放进 public/voice/<id>/ 的语音包 */
export interface VoicePack {
  readonly id: string;
  readonly files: readonly string[];
}

/** 自己固定橘鸦，对手默认随机 5 选 3。 */
export type VoiceChoice = 'default' | 'random';

export const DEFAULT_VOICE_ID = 'juya';
export const SEAT_COUNT = 4;

/** 现网随机池。四爷已下线，jacky 不在交付清单里。 */
export const RANDOM_VOICE_IDS = ['军儿', '王老菊', '阿菲', '猫哥', '漠生铁铁'] as const;

const CHOICE_KEY = 'sichuan-mahjong:voice-choice:v1';

function asFiles(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.endsWith('.mp3'));
}

/** 读取清单。兼容旧的单套 `{ voice, files }` 和新的 `{ voices: [...] }`。 */
export function parseVoiceManifest(data: unknown): VoicePack[] {
  if (!data || typeof data !== 'object') return [];
  const record = data as { voice?: unknown; files?: unknown; voices?: unknown };
  if (Array.isArray(record.voices)) {
    const packs: VoicePack[] = [];
    for (const item of record.voices) {
      if (!item || typeof item !== 'object') continue;
      const row = item as { id?: unknown; files?: unknown };
      if (typeof row.id !== 'string' || row.id.length === 0) continue;
      packs.push({ id: row.id, files: asFiles(row.files) });
    }
    return packs;
  }
  if (typeof record.voice === 'string' && record.voice.length > 0) {
    return [{ id: record.voice, files: asFiles(record.files) }];
  }
  return [];
}

/**
 * 开局给四家分配音色。
 * 固定音色（沿用旧存储值 default）：四家都是橘鸦。
 * 随机：自己用橘鸦，三家对手不重复。
 */
export function assignSeatVoices(
  packs: readonly VoicePack[],
  choice: VoiceChoice,
  rand: () => number = Math.random,
): readonly (VoicePack | null)[] {
  const ready = new Map(packs.filter((pack) => pack.files.length > 0).map((pack) => [pack.id, pack]));
  if (choice === 'default') {
    const pack = ready.get(DEFAULT_VOICE_ID) ?? null;
    return Array.from({ length: SEAT_COUNT }, () => pack);
  }
  const pool = RANDOM_VOICE_IDS.flatMap((id) => {
    const pack = ready.get(id);
    return pack ? [pack] : [];
  });
  const chosen = [ready.get(DEFAULT_VOICE_ID) ?? null, ...shuffle(pool, rand).slice(0, SEAT_COUNT - 1)];
  while (chosen.length < SEAT_COUNT) chosen.push(null);
  return chosen;
}

function shuffle<T>(items: readonly T[], rand: () => number): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.min(i, Math.floor(rand() * (i + 1)));
    const current = out[i] as T;
    out[i] = out[j] as T;
    out[j] = current;
  }
  return out;
}

export function loadVoiceChoice(): VoiceChoice {
  try {
    if (typeof localStorage === 'undefined') return 'random';
    return localStorage.getItem(CHOICE_KEY) === 'default' ? 'default' : 'random';
  } catch {
    return 'random';
  }
}

export function saveVoiceChoice(choice: VoiceChoice): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(CHOICE_KEY, choice);
  } catch {
    // 隐私模式下只保留本次内存选择
  }
}
