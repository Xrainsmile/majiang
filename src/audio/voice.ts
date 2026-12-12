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

  /** 静音开关：关闭时立即掐掉正在播报的语音 */
  get enabled(): boolean {
    return this.on;
  }

  set enabled(v: boolean) {
    this.on = v;
    if (!v && typeof speechSynthesis !== 'undefined') {
      try {
        speechSynthesis.cancel();
      } catch {
        // 语音不可用时静默降级
      }
    }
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
    this.speak(text, true);
  }

  tileName(suits: readonly SuitName[], kind: number): string {
    return `${RANK_LABEL[rankOf(kind)]}${SUIT_LABEL[suits[suitOf(kind)]]}`;
  }

  discard(suits: readonly SuitName[], kind: number): void {
    this.speak(this.tileName(suits, kind));
  }
}
