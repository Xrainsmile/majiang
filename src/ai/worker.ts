/// <reference lib="webworker" />
import type { AIRequest, AIResponse } from './protocol';
import { buildView } from './view';
import { decide } from './levels';

/**
 * AI Worker 入口：只接收合法视图快照（不含他家暗牌与牌山序列）。
 * 在 Worker 内完成决策后回传动作与候选评分。
 */
const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = (ev: MessageEvent<AIRequest>) => {
  const req = ev.data;
  const t0 = Date.now();
  try {
    const view = buildView(req.snapshot, req.seat);
    const level = req.type === 'replay' ? 'master' : req.level;
    const decision = decide(view, level, req.options ?? {});
    const res: AIResponse = {
      id: req.id,
      ok: true,
      action: decision.action,
      candidates: decision.candidates,
      elapsedMs: Date.now() - t0,
    };
    ctx.postMessage(res);
  } catch (err) {
    const res: AIResponse = {
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    ctx.postMessage(res);
  }
};
