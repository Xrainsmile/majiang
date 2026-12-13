import { clipByFile, clipById, liveClipByText, pickFanClip, tileClip, type VoiceClip } from './catalog';
import { assignSeatVoices, parseVoiceManifest, type VoiceChoice, type VoicePack } from './packs';
import type { SuitName } from '../engine/tiles';

interface SpeakOpts {
  /** 默认打断上一句。番型和结算横幅排队，不打断刚报的胡牌。 */
  readonly interrupt?: boolean;
  /** 出牌的那一家。结算横幅不传时用座位 0。 */
  readonly seat?: number;
}

/**
 * 报牌：优先播 public/voice 里的样本，没有文件时用系统中文语音。
 * ready 词条（结算、番型）在样本到位前不播，避免制作期间多出一句系统语音。
 */
export class Voice {
  volume = 1;
  /** 本局四家音色；某一家没有样本时为 null */
  seatNames: readonly (string | null)[] = [null, null, null, null];
  onPack: ((names: readonly (string | null)[]) => void) | null = null;
  private on = true;
  private generation = 0;
  private protectedWin: Promise<void> | null = null;
  private pending: Promise<void> = Promise.resolve();
  private source: AudioBufferSourceNode | null = null;
  private releaseTts: (() => void) | null = null;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly loaded: Promise<void>;
  private readonly choice: VoiceChoice;
  private readonly rand: () => number;
  private seatPacks: readonly (VoicePack | null)[] = [null, null, null, null];

  constructor(opts: { choice?: VoiceChoice; rand?: () => number } = {}) {
    this.choice = opts.choice ?? 'random';
    this.rand = opts.rand ?? Math.random;
    this.loaded = this.loadPack();
  }

  get enabled(): boolean {
    return this.on;
  }

  set enabled(v: boolean) {
    this.on = v;
    if (!v) this.halt();
  }

  /** 在用户手势里调用，解锁 iPad 音频 */
  unlock(): void {
    const ctx = this.ensureCtx();
    if (ctx?.state === 'suspended') void ctx.resume();
  }

  discard(suits: readonly SuitName[], kind: number, seat = 0): void {
    const clip = tileClip(suits, kind);
    if (clip) this.speak(clip.id, { seat });
  }

  call(text: string): void {
    const found = liveClipByText(text);
    if (found) this.speak(found.id);
    else this.speakTextNow(text);
  }

  /** 刮风/下雨：先说「杠」，停一拍，再播「刮风」或「下雨」 */
  announceKong(name: '刮风' | '下雨', seat = 0): void {
    this.speakTextNow('杠');
    const gen = this.generation;
    const id = name === '下雨' ? 'xiayu' : 'guafeng';
    this.pending = this.pending.then(async () => {
      if (gen !== this.generation || !this.on) return;
      await new Promise((resolve) => setTimeout(resolve, 400));
      if (gen !== this.generation || !this.on) return;
      this.speak(id, { interrupt: false, seat });
    });
  }

  cancel(): void {
    this.halt();
  }

  speak(id: string, opts: SpeakOpts = {}): void {
    const clip = clipById(id);
    if (!clip) return;
    if (opts.interrupt !== false && !this.protectedWin) {
      this.generation += 1;
      this.stopSource();
      this.releaseTts?.();
      this.cancelTts();
    }
    const seat = opts.seat ?? 0;
    const gen = this.generation;
    this.pending = this.pending.then(() => this.play(clip, gen, seat)).catch(() => undefined);
    // 一炮多响或 AI 紧接着出牌时，先让玩家的胡牌主报播完。
    if (seat === 0 && (id === 'hule' || id === 'zimo')) {
      const win = this.pending;
      this.protectedWin = win;
      void win.then(() => {
        if (this.protectedWin === win) this.protectedWin = null;
      });
    }
  }

  /** 胡牌主报之后补一条番型；样本未到位则跳过 */
  speakFan(items: readonly { name: string; fan: number }[], skipText?: string, seat = 0): void {
    const clip = pickFanClip(items, skipText);
    if (!clip) return;
    this.speak(clip.id, { interrupt: false, seat });
  }

  private halt(): void {
    this.protectedWin = null;
    this.generation += 1;
    this.stopSource();
    this.releaseTts?.();
    this.cancelTts();
  }

  private ensureCtx(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof window === 'undefined') return null;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.destination);
    return this.ctx;
  }

  private async loadPack(): Promise<void> {
    if (typeof fetch === 'undefined') return;
    try {
      const res = await fetch(voiceUrl('voice/manifest.json'));
      if (!res.ok) return;
      const assigned = assignSeatVoices(parseVoiceManifest(await res.json()), this.choice, this.rand);
      this.seatPacks = assigned;
      this.seatNames = assigned.map((pack) => pack?.id === 'juya' ? '橘鸦' : pack?.id ?? null);
      this.onPack?.(this.seatNames);
      const unique = [...new Map(assigned.flatMap((pack) => (pack ? [[pack.id, pack] as const] : []))).values()];
      if (unique.length === 0) return;
      this.ensureCtx();
      const jobs = unique.flatMap((pack) => pack.files.map((file) => ({ voice: pack.id, file })));
      await Promise.all(
        Array.from({ length: 6 }, async () => {
          for (;;) {
            const job = jobs.shift();
            if (!job) return;
            const clip = clipByFile(job.file);
            if (!clip) continue;
            await this.fetchClip(job.voice, job.file, clip.id);
          }
        }),
      );
    } catch {
      // 清单缺失或离线失败时保持系统语音
    }
  }

  private async fetchClip(voice: string, file: string, id: string): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      const res = await fetch(voiceUrl(`voice/${encodeURIComponent(voice)}/${file}`));
      if (!res.ok) return;
      this.buffers.set(`${voice}/${id}`, await ctx.decodeAudioData(await res.arrayBuffer()));
    } catch {
      // 单条损坏不影响其余样本
    }
  }

  private async play(clip: VoiceClip, gen: number, seat: number): Promise<void> {
    await this.loaded;
    if (gen !== this.generation || !this.on) return;
    const pack = this.seatPacks[seat] ?? null;
    const buf = pack ? this.buffers.get(`${pack.id}/${clip.id}`) : undefined;
    if (buf && (await this.bufferReady()) && gen === this.generation && this.on) {
      await this.playBuffer(buf, gen);
      return;
    }
    if (clip.mode === 'ready') return;
    await this.speakText(clip.text, gen);
  }

  private async bufferReady(): Promise<boolean> {
    const ctx = this.ensureCtx();
    if (!ctx || !this.master) return false;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return false;
      }
    }
    return ctx.state === 'running';
  }

  private playBuffer(buf: AudioBuffer, gen: number): Promise<void> {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || gen !== this.generation) return Promise.resolve();
    return new Promise((resolve) => {
      let settled = false;
      const done = (): void => {
        if (settled) return;
        settled = true;
        if (this.source === src) this.source = null;
        resolve();
      };
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(master);
      src.onended = done;
      this.source = src;
      try {
        src.start();
      } catch {
        done();
      }
    });
  }

  private stopSource(): void {
    const src = this.source;
    this.source = null;
    if (!src) return;
    try {
      src.stop();
    } catch {
      // 尚未开始或已经结束
    }
  }

  private cancelTts(): void {
    if (typeof speechSynthesis === 'undefined') return;
    try {
      speechSynthesis.cancel();
    } catch {
      // 语音不可用时静默降级
    }
  }

  private speakTextNow(text: string): void {
    if (this.protectedWin) {
      const generation = this.generation;
      this.pending = this.pending.then(() => this.speakText(text, generation));
      return;
    }
    this.generation += 1;
    this.stopSource();
    this.releaseTts?.();
    this.cancelTts();
    const gen = this.generation;
    this.pending = this.pending.then(() => this.speakText(text, gen)).catch(() => undefined);
  }

  private speakText(text: string, gen: number): Promise<void> {
    if (typeof speechSynthesis === 'undefined' || !this.on || gen !== this.generation) return Promise.resolve();
    return new Promise((resolve) => {
      let settled = false;
      const finish = (): void => {
        if (settled) return;
        settled = true;
        if (this.releaseTts === finish) this.releaseTts = null;
        resolve();
      };
      this.releaseTts = finish;
      try {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'zh-CN';
        u.rate = 1.18;
        u.volume = this.volume;
        u.onend = finish;
        u.onerror = finish;
        const cap = window.setTimeout(finish, Math.min(4000, 700 + text.length * 350));
        const prev = finish;
        u.onend = () => {
          window.clearTimeout(cap);
          prev();
        };
        u.onerror = () => {
          window.clearTimeout(cap);
          prev();
        };
        speechSynthesis.speak(u);
      } catch {
        finish();
      }
    });
  }
}

function voiceUrl(rel: string): string {
  const base = import.meta.env.BASE_URL || './';
  return `${base}${rel}`;
}
