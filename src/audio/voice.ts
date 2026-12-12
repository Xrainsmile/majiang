import { RANK_LABEL, SUIT_LABEL, suitOf, rankOf } from '../engine/tiles';
import type { SuitName } from '../engine/tiles';

/**
 * 离线语音播报：优先使用系统内置 TTS（iPadOS 自带中文语音，可离线）。
 * 不可用时静默降级，界面仍有文字横幅。
 */
export class Voice {
  volume = 1;
  private lastAt = 0;
  private on = true;
  /** 打断「杠 → 停顿 → 刮风/下雨」后半句 */
  private seq = 0;
  private followTimer: ReturnType<typeof setTimeout> | null = null;

  /** 静音开关：关闭时立即掐掉正在播报的语音 */
  get enabled(): boolean {
    return this.on;
  }

  set enabled(v: boolean) {
    this.on = v;
    if (!v) this.cancel();
  }

  /** 停掉正在播的和已经排上的后半句 */
  cancel(): void {
    this.dropFollow();
    if (typeof speechSynthesis === 'undefined') return;
    try {
      speechSynthesis.cancel();
    } catch {
      // 语音不可用时静默降级
    }
  }

  /** 让已排上的「刮风/下雨」后半句不再出口，不打断当前这一句之外的新播报 */
  private dropFollow(): void {
    this.seq += 1;
    if (this.followTimer !== null) {
      clearTimeout(this.followTimer);
      this.followTimer = null;
    }
  }

  /**
   * 刮风 / 下雨：先喊「杠」，说完再停一拍，然后报「刮风」或「下雨」。
   * iPad 上 utterance.onend 偶尔不回调，用超时兜底，避免后半句丢失。
   */
  announceKong(name: '刮风' | '下雨'): void {
    if (!this.enabled || typeof speechSynthesis === 'undefined') return;
    const token = ++this.seq;
    if (this.followTimer !== null) {
      clearTimeout(this.followTimer);
      this.followTimer = null;
    }
    this.utter('杠', true, () => {
      if (token !== this.seq || !this.enabled) return;
      this.followTimer = setTimeout(() => {
        this.followTimer = null;
        if (token !== this.seq || !this.enabled) return;
        this.utter(name, false);
      }, 400);
    });
  }

  private speak(text: string, priority = false): void {
    if (typeof speechSynthesis === 'undefined') return;
    if (!this.enabled) {
      // 静音时立即掐掉正在播报的内容
      try {
        speechSynthesis.cancel();
      } catch {
        // 语音不可用时静默降级
      }
      return;
    }
    const now = Date.now();
    // 非优先播报做轻节流，避免快速模式连续出牌时语音堆积
    if (!priority && now - this.lastAt < 200) return;
    this.lastAt = now;
    try {
      if (priority) speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'zh-CN';
      u.rate = 1.18;
      u.volume = this.volume;
      speechSynthesis.speak(u);
    } catch {
      // 语音不可用时静默降级
    }
  }

  call(text: string): void {
    this.dropFollow();
    this.speak(text, true);
  }

  /** 单句播报。cancel=true 时掐掉上一句；onEnd 在说完或超时后触发一次 */
  private utter(text: string, cancel: boolean, onEnd?: () => void): void {
    if (typeof speechSynthesis === 'undefined' || !this.enabled) return;
    this.lastAt = Date.now();
    try {
      if (cancel) speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'zh-CN';
      u.rate = 1.18;
      u.volume = this.volume;
      if (onEnd) {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          onEnd();
        };
        u.onend = finish;
        setTimeout(finish, 900);
      }
      speechSynthesis.speak(u);
    } catch {
      // 语音不可用时静默降级
    }
  }

  tileName(suits: readonly SuitName[], kind: number): string {
    return `${RANK_LABEL[rankOf(kind)]}${SUIT_LABEL[suits[suitOf(kind)]]}`;
  }

  discard(suits: readonly SuitName[], kind: number): void {
    this.speak(this.tileName(suits, kind));
  }
}
