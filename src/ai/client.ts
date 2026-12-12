import type { AIRequest, AIResponse } from './protocol';
import type { GameSnapshot } from '../engine/game';
import type { AICandidate, AILevel, AIOptions } from './levels';
import type { Action } from '../engine/game';

export interface AIDecisionResult {
  readonly action: Action;
  readonly candidates: readonly AICandidate[];
  readonly elapsedMs: number;
}

/**
 * AI 调度器（主线程侧）：把合法视图快照发给 Worker，拿回决策。
 * 同一时间只允许一个在途请求（牌局是严格串行的），避免堆积。
 */
export class AIClient {
  private readonly worker: Worker;
  private nextId = 1;
  private inFlight: { id: number; resolve: (r: AIDecisionResult) => void; reject: (e: Error) => void } | null =
    null;

  /** 传入已创建好的 Worker（由调用方用 Vite 可识别的写法创建） */
  constructor(worker: Worker) {
    this.worker = worker;
    this.worker.onmessage = (ev: MessageEvent<AIResponse>) => this.onMessage(ev.data);
    this.worker.onerror = (ev) => {
      if (this.inFlight) {
        this.inFlight.reject(new Error(ev.message || 'AI Worker 出错'));
        this.inFlight = null;
      }
    };
  }

  private onMessage(res: AIResponse): void {
    const pending = this.inFlight;
    if (!pending || pending.id !== res.id) return;
    this.inFlight = null;
    if (!res.ok || !res.action) {
      pending.reject(new Error(res.error ?? 'AI 未返回动作'));
      return;
    }
    pending.resolve({
      action: res.action,
      candidates: res.candidates ?? [],
      elapsedMs: res.elapsedMs ?? 0,
    });
  }

  private request(req: AIRequest): Promise<AIDecisionResult> {
    if (this.inFlight) return Promise.reject(new Error('已有在途 AI 请求'));
    return new Promise<AIDecisionResult>((resolve, reject) => {
      this.inFlight = { id: req.id, resolve, reject };
      this.worker.postMessage(req);
    });
  }

  /** 请求 AI 决策 */
  decide(snapshot: GameSnapshot, seat: number, level: AILevel, options?: AIOptions): Promise<AIDecisionResult> {
    return this.request({ id: this.nextId++, type: 'decide', snapshot, seat, level, options });
  }

  /** 请求复盘评估（固定使用大师档） */
  review(snapshot: GameSnapshot, seat: number, options?: AIOptions): Promise<AIDecisionResult> {
    return this.request({ id: this.nextId++, type: 'replay', snapshot, seat, options });
  }

  /** 取消在途请求（用户打断时用） */
  cancel(): void {
    if (this.inFlight) {
      this.inFlight.reject(new Error('AI 请求已取消'));
      this.inFlight = null;
    }
  }

  dispose(): void {
    this.cancel();
    this.worker.terminate();
  }
}
