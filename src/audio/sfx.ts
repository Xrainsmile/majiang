/**
 * 程序化音效：全部用 WebAudio 合成，零素材文件，天然可离线缓存。
 * iOS 要求首次用户手势后才能出声，unlock() 需在点击事件里调用。
 */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  volume = 0.6;
  enabled = true;

  /** 在用户手势中调用，解锁 iOS 音频 */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.destination);
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.master) this.master.gain.value = this.volume;
  }

  private tone(freq: number, dur: number, type: OscillatorType, gain = 0.5, slideTo?: number, delay = 0): void {
    if (!this.enabled || !this.ctx || !this.master) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  private noise(dur: number, gain = 0.4, delay = 0, highpass = 1200): void {
    if (!this.enabled || !this.ctx || !this.master) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = highpass;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(hp);
    hp.connect(g);
    g.connect(this.master);
    src.start(t0);
  }

  /** 选牌：轻微木鱼声 */
  select(): void {
    this.tone(880, 0.05, 'triangle', 0.25);
  }

  /** 出牌落桌：清脆敲击 */
  discard(): void {
    this.noise(0.07, 0.5);
    this.tone(320, 0.08, 'square', 0.22, 180);
  }

  /** 摸牌：柔和摩擦声 */
  draw(): void {
    this.noise(0.05, 0.18, 0, 2400);
  }

  /** 碰：双敲 */
  pong(): void {
    this.noise(0.06, 0.5);
    this.tone(420, 0.07, 'square', 0.3, 260, 0.06);
  }

  /** 杠：重击 + 上扬 */
  gang(): void {
    this.noise(0.1, 0.6);
    this.tone(240, 0.18, 'sawtooth', 0.35, 620);
  }

  /** 胡牌：上行琶音 */
  hu(): void {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.4, undefined, i * 0.09));
  }

  /** 升级：比胡牌更短的轻快上行 */
  levelUp(): void {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.12, 'sine', 0.28, undefined, i * 0.07));
  }

  /** 结算：短促提示 */
  settle(): void {
    this.tone(660, 0.1, 'sine', 0.3);
    this.tone(990, 0.16, 'sine', 0.3, undefined, 0.1);
  }

  /** 非法操作 */
  deny(): void {
    this.tone(180, 0.12, 'square', 0.25, 120);
  }
}
