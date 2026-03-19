/**
 * ============================================================
 *  语音系统 —— 自贡话 / 隆昌话方言语音
 *  模块A: 报牌语音（打什么牌说什么话）
 *  模块B: 随机聊天语音
 *
 *  使用预生成的 CosyVoice 四川话音频文件
 *  音频文件位于 public/voices/ 目录
 *  如果音频文件不存在，回退到 Web Speech API
 * ============================================================
 */

import { TileCode, codeToSuitValue, Suit } from './types';
import { Gender } from './NamePool';

// ============================================================
//  方言类型
// ============================================================

export type Dialect = 'zigong' | 'longchang';

// ============================================================
//  模块A: 报牌语音文本（自贡话/隆昌话特色叫法）
// ============================================================

/** 数字的方言叫法 */
const ZIGONG_NUMBERS: Record<number, string> = {
  1: '幺', 2: '二', 3: '三', 4: '四', 5: '五',
  6: '六', 7: '七', 8: '八', 9: '九',
};

const LONGCHANG_NUMBERS: Record<number, string> = {
  1: '幺', 2: '贰', 3: '三', 4: '四', 5: '五',
  6: '六', 7: '七', 8: '八', 9: '九',
};

/** 花色的方言叫法 */
const ZIGONG_SUITS: Record<Suit, string> = {
  [Suit.Tiao]: '条',
  [Suit.Tong]: '筒',
};

const LONGCHANG_SUITS: Record<Suit, string> = {
  [Suit.Tiao]: '条',
  [Suit.Tong]: '筒',
};

/** 特殊牌名（方言绰号） */
const ZIGONG_SPECIAL: Record<string, string> = {
  '11': '幺鸡',      // 一条 → 幺鸡
  '19': '九条',
  '21': '幺筒',
  '29': '九筒',
  '12': '二条',
  '17': '七条',
  '18': '八条',
};

const LONGCHANG_SPECIAL: Record<string, string> = {
  '11': '幺鸡儿',    // 一条 → 幺鸡儿（儿化音）
  '19': '九条',
  '21': '幺筒',
  '29': '九筒',
  '12': '二条',
  '17': '七条',
  '18': '八条',
};

/**
 * 获取报牌文本（方言版）
 */
export function getTileCallText(code: TileCode, dialect: Dialect): string {
  const key = String(code);
  const specials = dialect === 'zigong' ? ZIGONG_SPECIAL : LONGCHANG_SPECIAL;

  if (specials[key]) {
    return specials[key];
  }

  const { suit, value } = codeToSuitValue(code);
  const numbers = dialect === 'zigong' ? ZIGONG_NUMBERS : LONGCHANG_NUMBERS;
  const suits = dialect === 'zigong' ? ZIGONG_SUITS : LONGCHANG_SUITS;

  return `${numbers[value]}${suits[suit]}`;
}

// ============================================================
//  模块B: 随机聊天语音文本
// ============================================================

/** 自贡话聊天语句 —— 分男女 */
const ZIGONG_CHAT_MALE: string[] = [
  '哎呀，手气不错嘛！',
  '你龟儿子莫偷看我的牌哦！',
  '打个锤子嘛，又来了！',
  '要得要得，再搞一把！',
  '我今天运气要爆棚了！',
  '莫慌莫慌，我稳起的！',
  '啧啧啧，这牌硬是恼火！',
  '你们慢慢打，我先胡了哈！',
  '整起整起，雄起！',
  '安逸，太安逸了！',
  '龟儿子，我又点炮了！',
  '哦豁，完球了！',
  '来嘛来嘛，再来一盘！',
  '你这个打法硬是六！',
  '我这手牌简直没法看！',
  '算了算了，认到挨宰！',
  '清一色嘛，我看你是做梦！',
  '这把要翻盘了！',
  '你信不信我一把就清你？',
  '打牌不摆龙门阵要不得！',
  '慢慢来，我等起你！',
  '哎呀妈，这张牌来得巧！',
  '你莫乱丢哈，我等起碰！',
  '日白嘛，哪有这么好的牌！',
  '这盘棋稳如老狗！',
];

const ZIGONG_CHAT_FEMALE: string[] = [
  '哎呀，手气好好哦！',
  '你不要偷看人家的牌嘛！',
  '讨厌，又输了！',
  '来嘛来嘛，再打一盘！',
  '今天运气超好的说！',
  '莫急莫急，我在想嘛！',
  '哎呀，这牌太难打了嘛！',
  '你们等一哈儿，马上就来！',
  '巴适巴适，太巴适了！',
  '好安逸哦，又赢了！',
  '哦豁，我又点炮了，气死了！',
  '哎呀妈呀，完了完了！',
  '再来一把嘛，不服气！',
  '你这个打法好厉害哦！',
  '我的牌简直惨不忍睹！',
  '算了嘛，这把认栽！',
  '你硬是要做清一色嗦？',
  '看我翻盘给你们看！',
  '你信不信我下把胡你？',
  '打牌就是要开开心心的嘛！',
  '慢点打嘛，我还没想好！',
  '哎呀，这张牌太妙了！',
  '你莫乱打嘛，我要碰的！',
  '切，哪有那么好的手气嘛！',
  '稳住稳住，我能赢！',
];

/** 隆昌话聊天语句 —— 分男女 */
const LONGCHANG_CHAT_MALE: string[] = [
  '嘿，手气硬是可以哦！',
  '你娃儿莫偷看我牌哈！',
  '打个铲铲，又来这套！',
  '要得嘛，再整一把！',
  '今天我运气好得很！',
  '莫急莫急，我稳起！',
  '这牌恼火得很嘛！',
  '你们慢慢耍，我先胡了哈！',
  '搞快点搞快点！',
  '安逸惨了！',
  '哦豁，又点炮了，背时！',
  '完犊子了，输惨了！',
  '来来来，再来一盘！',
  '你这个水平硬是要得！',
  '我这手牌烂得很！',
  '算了算了，愿赌服输！',
  '你还在做清一色嗦？不怕我杠你？',
  '看我这把给你翻起来！',
  '你娃儿信不信我要清你？',
  '打牌不吹牛没得味道！',
  '你慢慢想，我不急！',
  '这张牌来得太是时候了！',
  '你莫乱甩牌哈，我等起碰！',
  '吹嘛，你那手牌也好不到哪去！',
  '这盘赢定了，稳当当的！',
];

const LONGCHANG_CHAT_FEMALE: string[] = [
  '嘿，手气好好的哦！',
  '你不要偷看嘛，讨厌！',
  '哎呀，又输了，烦死了！',
  '来嘛来嘛，再打一把！',
  '今天运气好乖哦！',
  '等哈儿嘛，我在想！',
  '这牌太难打了啦！',
  '等我一哈儿，马上来！',
  '安逸哦，手气好好！',
  '耶，又赢了，好开心！',
  '哦豁，又点炮了，好气哦！',
  '哎呀妈，完球了！',
  '不服气，再来一盘！',
  '你打得好凶哦！',
  '我的牌太差了嘛！',
  '算了嘛，这把认输！',
  '你做清一色嗦？好厉害！',
  '看我翻盘不？',
  '下把我一定胡你！',
  '打牌就是图个开心嘛！',
  '慢点慢点，我还没想好嘛！',
  '这张牌来得太好了！',
  '你不要乱丢嘛，我要碰！',
  '切，你运气好而已嘛！',
  '稳住了稳住了，我能行！',
];

// ============================================================
//  特殊事件语音（碰、杠、胡等）
// ============================================================

const ZIGONG_ACTION_MALE: Record<string, string[]> = {
  peng: ['碰！', '碰起！', '嘿嘿，碰了！', '来，碰！'],
  gang: ['杠！', '杠起来！', '哈哈，杠了！', '开杠开杠！'],
  hu: ['胡了！', '哈哈，胡了！', '赢了赢了！', '自摸！巴适！', '终于胡了！'],
  hu_self: ['自摸！', '自摸了，安逸！', '哈哈哈，自摸！', '太爽了，自摸！'],
  dianpao: ['又点炮了！', '背时，点炮了！', '哦豁，喂了！', '算了，认到！'],
  liuju: ['流局了嗦？', '没胡到，恼火！', '又流了，切！'],
};

const ZIGONG_ACTION_FEMALE: Record<string, string[]> = {
  peng: ['碰！', '碰了哦！', '嘻嘻，碰！', '来，碰一个！'],
  gang: ['杠！', '杠了哦！', '好开心，杠了！', '杠起杠起！'],
  hu: ['胡了！', '耶，胡了！', '赢了好开心！', '终于胡了！'],
  hu_self: ['自摸！', '嘻嘻，自摸了！', '耶耶耶，自摸！', '好棒，自摸！'],
  dianpao: ['哎呀，点炮了！', '气死了，又点炮！', '讨厌，喂了！', '算了嘛！'],
  liuju: ['流局了？好可惜！', '没胡到，好气哦！', '又流了，烦死了！'],
};

const LONGCHANG_ACTION_MALE: Record<string, string[]> = {
  peng: ['碰！', '碰起来！', '嘿，碰了！', '来来，碰！'],
  gang: ['杠！', '杠起！', '开杠了哈！', '杠杠杠！'],
  hu: ['胡了！', '哈哈，胡了！', '赢了嘛！', '这把稳！'],
  hu_self: ['自摸！', '自摸了，安逸得很！', '哈哈，自摸！', '爽，自摸！'],
  dianpao: ['点炮了，背时！', '又喂了，切！', '哦豁，栽了！', '认到算了！'],
  liuju: ['流局了嗦？', '恼火，没胡到！', '又流了，下把再来！'],
};

const LONGCHANG_ACTION_FEMALE: Record<string, string[]> = {
  peng: ['碰！', '碰了哟！', '嘻嘻碰！', '碰一个！'],
  gang: ['杠！', '杠了哟！', '耶，杠了！', '杠起来嘛！'],
  hu: ['胡了！', '耶耶，胡了！', '赢了好高兴！', '终于胡了嘛！'],
  hu_self: ['自摸！', '嘻嘻自摸了！', '自摸好开心！', '太棒了自摸！'],
  dianpao: ['哎呀点炮了！', '好气呀又点炮！', '讨厌喂了！', '算了算了嘛！'],
  liuju: ['流了嗦？可惜！', '没胡到好气哦！', '又流了烦人！'],
};

// ============================================================
//  语音配置管理
// ============================================================

export interface VoiceConfig {
  dialect: Dialect;
  gender: Gender;
  /** 语速 (0.5 ~ 2.0) */
  rate: number;
  /** 音调 (0 ~ 2.0)，女声偏高 */
  pitch: number;
}

/** 根据性别和方言创建语音配置 */
export function createVoiceConfig(gender: Gender, dialect: Dialect): VoiceConfig {
  if (gender === 'female') {
    return {
      dialect,
      gender,
      rate: 0.95 + Math.random() * 0.15,  // 0.95~1.10
      pitch: 1.3 + Math.random() * 0.3,    // 1.3~1.6 偏高
    };
  } else {
    return {
      dialect,
      gender,
      rate: 0.85 + Math.random() * 0.15,  // 0.85~1.00
      pitch: 0.7 + Math.random() * 0.3,    // 0.7~1.0 偏低
    };
  }
}

/**
 * 为4个玩家分配语音配置
 * 随机分配自贡话/隆昌话
 */
export function assignVoiceConfigs(genders: Gender[]): VoiceConfig[] {
  const dialects: Dialect[] = ['zigong', 'longchang'];
  return genders.map(gender => {
    const dialect = dialects[Math.floor(Math.random() * dialects.length)];
    return createVoiceConfig(gender, dialect);
  });
}

// ============================================================
//  音频播放引擎（预生成音频优先，Web Speech API 回退）
//  包含语音队列 & 互斥锁 —— 同一时间只有一个角色说话
// ============================================================

/** 全局音量 (0~1) */
let globalVolume = 0.8;

/** 是否静音 */
let isMuted = false;

/** 音频文件是否可用（首次检测后缓存） */
let audioAvailable: boolean | null = null;

/** 音频缓存池（避免重复创建 Audio 对象） */
const audioCache = new Map<string, HTMLAudioElement>();

/** 预加载检测数量 */
const PRELOAD_CHECK_FILE = 'voices/tile_zigong_female_11.mp3';

// ---- 语音互斥锁 & 优先级队列 ----

/** 语音优先级：数字越小优先级越高 */
export enum VoicePriority {
  Action = 1,     // 碰/杠/胡等操作 —— 最高（应该打断报牌）
  TileCall = 2,   // 出牌报牌名
  Chat = 3,       // 闲聊 —— 最低
}

/** 当前是否有语音正在播放 */
let isSpeaking = false;

/** 当前播放语音的优先级 */
let currentPriority: VoicePriority = VoicePriority.Chat;

/** 语音播放结束的回调清理 */
let speakEndTimer: ReturnType<typeof setTimeout> | null = null;

/** 标记说话开始（带预估时长） */
function markSpeakStart(priority: VoicePriority, durationMs: number): void {
  isSpeaking = true;
  currentPriority = priority;
  // 清除旧的结束计时器
  if (speakEndTimer) clearTimeout(speakEndTimer);
  // 安全兜底：最长 durationMs 后自动解锁（防止 Audio 事件丢失）
  speakEndTimer = setTimeout(() => {
    isSpeaking = false;
  }, durationMs);
}

/** 标记说话结束 */
function markSpeakEnd(): void {
  isSpeaking = false;
  if (speakEndTimer) {
    clearTimeout(speakEndTimer);
    speakEndTimer = null;
  }
}

/**
 * 检查是否可以说话
 * - 如果没人在说 → 可以
 * - 如果有人在说但新请求优先级更高 → 可以（会打断当前）
 * - 否则 → 不可以
 */
export function canSpeak(priority: VoicePriority): boolean {
  if (!isSpeaking) return true;
  return priority < currentPriority; // 数字小 = 优先级高
}

/** 检查当前是否有人在说话 */
export function isAnySpeaking(): boolean {
  return isSpeaking;
}

/** 设置全局音量 */
export function setVolume(vol: number): void {
  globalVolume = Math.max(0, Math.min(1, vol));
}

/** 设置静音 */
export function setMuted(muted: boolean): void {
  isMuted = muted;
}

export function getMuted(): boolean {
  return isMuted;
}

export function getVolume(): number {
  return globalVolume;
}

/**
 * 检测音频文件是否可用
 */
async function checkAudioAvailable(): Promise<boolean> {
  if (audioAvailable !== null) return audioAvailable;

  try {
    const resp = await fetch(PRELOAD_CHECK_FILE, { method: 'HEAD' });
    audioAvailable = resp.ok;
  } catch {
    audioAvailable = false;
  }

  if (audioAvailable) {
    console.log('🔊 语音系统：已检测到预生成音频文件，使用 CosyVoice 四川话语音');
  } else {
    console.log('🔊 语音系统：未检测到音频文件，回退到 Web Speech API');
    console.log('   运行 python3 scripts/generate_voices.py 生成四川话语音');
  }

  return audioAvailable;
}

// 启动时立即检测
checkAudioAvailable();

/** 当前正在播放的 Audio 对象（用于打断） */
let currentAudio: HTMLAudioElement | null = null;

/**
 * 播放预生成音频文件（带互斥）
 * @returns 是否成功播放
 */
function playAudioFile(filename: string, priority: VoicePriority): boolean {
  if (isMuted || !audioAvailable) return false;

  const path = `voices/${filename}`;

  // 从缓存获取或创建新的 Audio 对象
  let audio = audioCache.get(path);
  if (!audio) {
    audio = new Audio(path);
    audioCache.set(path, audio);
  }

  // 如果有正在播放的音频且新请求优先级更高，先停掉
  if (currentAudio && isSpeaking && priority < currentPriority) {
    currentAudio.pause();
    currentAudio.currentTime = 0;
    markSpeakEnd();
  }

  audio.volume = globalVolume;
  audio.currentTime = 0;

  // 监听播放结束
  const onEnd = () => {
    markSpeakEnd();
    currentAudio = null;
    audio!.removeEventListener('ended', onEnd);
    audio!.removeEventListener('error', onEnd);
  };
  audio.addEventListener('ended', onEnd);
  audio.addEventListener('error', onEnd);

  currentAudio = audio;
  // 预估音频时长（大约 1~3 秒），用 3 秒做兜底
  markSpeakStart(priority, 3000);

  audio.play().catch(() => {
    markSpeakEnd();
    currentAudio = null;
  });

  return true;
}

// ---- Web Speech API 中文男声/女声智能选择 ----

/** 缓存的中文语音列表 */
let cachedVoices: SpeechSynthesisVoice[] | null = null;

/**
 * 获取中文语音列表并缓存
 */
function getChineseVoices(): SpeechSynthesisVoice[] {
  if (cachedVoices) return cachedVoices;
  if (!window.speechSynthesis) return [];
  const all = window.speechSynthesis.getVoices();
  cachedVoices = all.filter(v => v.lang.startsWith('zh') || v.lang.includes('CN'));
  return cachedVoices;
}

// 预加载语音列表（某些浏览器需要异步加载）
if (typeof window !== 'undefined' && window.speechSynthesis) {
  window.speechSynthesis.onvoiceschanged = () => { cachedVoices = null; };
}

/**
 * 选择适合性别的中文语音
 * macOS / Windows / Chrome 都有不同的中文声音名称
 */
function pickVoiceForGender(gender: Gender): SpeechSynthesisVoice | null {
  const zhVoices = getChineseVoices();
  if (zhVoices.length === 0) return null;

  // 已知的男声关键词（按优先级）
  const maleHints = ['yunxi', 'yunjian', 'male', '男', 'Ting-Ting', 'Sinji'];
  // 已知的女声关键词（按优先级）
  const femaleHints = ['xiaoyi', 'xiaoxiao', 'female', '女', 'Mei-Jia', 'Hanhan'];

  const hints = gender === 'male' ? maleHints : femaleHints;

  // 优先匹配关键词
  for (const hint of hints) {
    const found = zhVoices.find(v =>
      v.name.toLowerCase().includes(hint.toLowerCase())
    );
    if (found) return found;
  }

  // 如果有多个中文语音，根据性别选不同索引（简单启发式）
  if (zhVoices.length > 1) {
    // 通常第一个是女声，第二个可能是男声
    return gender === 'male' ? zhVoices[Math.min(1, zhVoices.length - 1)] : zhVoices[0];
  }

  return zhVoices[0] || null;
}

/**
 * 回退到 Web Speech API（带性别区分音色）
 */
function speakFallback(text: string, config: VoiceConfig, priority: VoicePriority): void {
  if (isMuted || !window.speechSynthesis) return;

  // 如果有正在播放的合成语音且新请求优先级更高，先取消
  if (isSpeaking && priority < currentPriority) {
    window.speechSynthesis.cancel();
    markSpeakEnd();
  }

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'zh-CN';
  utterance.rate = config.rate;
  utterance.pitch = config.pitch;
  utterance.volume = globalVolume;

  // 根据性别选择合适的语音
  const voice = pickVoiceForGender(config.gender);
  if (voice) {
    utterance.voice = voice;
  }

  // 播放结束回调
  utterance.onend = () => markSpeakEnd();
  utterance.onerror = () => markSpeakEnd();

  // 预估时长：每个中文字约 300ms
  const estimatedDuration = Math.max(1500, text.length * 300);
  markSpeakStart(priority, estimatedDuration);

  window.speechSynthesis.speak(utterance);
}

// ============================================================
//  公开 API —— 报牌语音
// ============================================================

/**
 * 播放报牌语音（最高优先级，可打断其他语音）
 * @param code 牌编码
 * @param config 语音配置
 */
export function speakTileCall(code: TileCode, config: VoiceConfig): void {
  if (isMuted) return;

  const priority = VoicePriority.TileCall;

  // 报牌是最高优先级，始终可以播放（会打断闲聊/操作语音）
  // 尝试播放预生成音频
  const filename = `tile_${config.dialect}_${config.gender}_${code}.mp3`;
  if (audioAvailable && playAudioFile(filename, priority)) {
    return;
  }

  // 回退到 Web Speech API
  const text = getTileCallText(code, config.dialect);
  speakFallback(text, config, priority);
}

// ============================================================
//  公开 API —— 随机聊天
// ============================================================

/**
 * 获取聊天文本池
 */
function getChatPool(config: VoiceConfig): string[] {
  if (config.dialect === 'zigong') {
    return config.gender === 'male' ? ZIGONG_CHAT_MALE : ZIGONG_CHAT_FEMALE;
  } else {
    return config.gender === 'male' ? LONGCHANG_CHAT_MALE : LONGCHANG_CHAT_FEMALE;
  }
}

/**
 * 播放随机聊天（最低优先级，如果有人在说话则不播放）
 * @param config 语音配置
 * @returns 聊天文字（用于气泡显示），如果被跳过则返回空字符串
 */
export function speakRandomChat(config: VoiceConfig): string {
  const priority = VoicePriority.Chat;

  // 闲聊优先级最低：如果有人在说话，直接跳过
  if (!canSpeak(priority)) return '';

  const pool = getChatPool(config);
  const index = Math.floor(Math.random() * pool.length);
  const text = pool[index];

  if (!isMuted) {
    // 尝试播放预生成音频
    const key = `${config.dialect}_${config.gender}`;
    const filename = `chat_${key}_${index}.mp3`;
    if (audioAvailable && playAudioFile(filename, priority)) {
      // 成功播放预生成音频
    } else {
      // 回退
      speakFallback(text, config, priority);
    }
  }

  return text;
}

// ============================================================
//  公开 API —— 操作语音（碰/杠/胡等）
// ============================================================

/**
 * 获取操作语音文本池
 */
function getActionPool(config: VoiceConfig): Record<string, string[]> {
  if (config.dialect === 'zigong') {
    return config.gender === 'male' ? ZIGONG_ACTION_MALE : ZIGONG_ACTION_FEMALE;
  } else {
    return config.gender === 'male' ? LONGCHANG_ACTION_MALE : LONGCHANG_ACTION_FEMALE;
  }
}

/**
 * 播放操作语音（碰/杠/胡等，中等优先级）
 * 可打断闲聊，但不会打断报牌
 * @param action 操作类型字符串
 * @param config 语音配置
 * @returns 语音文字，如果被跳过则返回空字符串
 */
export function speakAction(action: string, config: VoiceConfig): string {
  const priority = VoicePriority.Action;

  // 如果有更高优先级的语音在播放（报牌），则跳过
  if (!canSpeak(priority)) return '';

  const actionPool = getActionPool(config);
  const pool = actionPool[action];
  if (!pool || pool.length === 0) return '';

  const index = Math.floor(Math.random() * pool.length);
  const text = pool[index];

  if (!isMuted) {
    // 尝试播放预生成音频
    const key = `${config.dialect}_${config.gender}`;
    const filename = `action_${key}_${action}_${index}.mp3`;
    if (audioAvailable && playAudioFile(filename, priority)) {
      // 成功播放预生成音频
    } else {
      // 回退
      speakFallback(text, config, priority);
    }
  }

  return text;
}

// ============================================================
//  概率控制
// ============================================================

/**
 * 判断是否应该触发随机聊天（概率控制）
 * 每次出牌后有 6% 概率触发闲聊（降低频率，避免打扰游戏节奏）
 * 同时检查：如果有人正在说话，直接不触发
 */
export function shouldChat(): boolean {
  if (isSpeaking) return false;
  return Math.random() < 0.06;
}

// ============================================================
//  预加载热门音频（提升首次播放速度）
// ============================================================

/**
 * 预加载指定玩家的常用音频
 * 在游戏开始时调用，避免首次播放延迟
 */
export function preloadVoices(configs: VoiceConfig[]): void {
  if (!audioAvailable) return;

  // 预加载所有牌名音频（最常用）
  const tileCodes = [11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 24, 25, 26, 27, 28, 29];

  for (const config of configs) {
    for (const code of tileCodes) {
      const filename = `tile_${config.dialect}_${config.gender}_${code}.mp3`;
      const path = `voices/${filename}`;
      if (!audioCache.has(path)) {
        const audio = new Audio();
        audio.preload = 'auto';
        audio.src = path;
        audioCache.set(path, audio);
      }
    }

    // 预加载碰、杠、胡音频
    const key = `${config.dialect}_${config.gender}`;
    for (const action of ['peng', 'gang', 'hu', 'hu_self']) {
      for (let i = 0; i < 4; i++) {
        const filename = `action_${key}_${action}_${i}.mp3`;
        const path = `voices/${filename}`;
        if (!audioCache.has(path)) {
          const audio = new Audio();
          audio.preload = 'auto';
          audio.src = path;
          audioCache.set(path, audio);
        }
      }
    }
  }

  console.log(`🔊 预加载完成: ${audioCache.size} 个音频文件`);
}
