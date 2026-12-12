/// <reference types="vite/client" />

type ReadyListener = (ready: boolean) => void;

let offlineReady = false;
const listeners = new Set<ReadyListener>();

function markReady(): void {
  if (offlineReady) return;
  offlineReady = true;
  for (const cb of [...listeners]) cb(true);
}

/** 离线缓存（Service Worker）是否已就绪 */
export function isOfflineReady(): boolean {
  return offlineReady;
}

/** 订阅离线就绪状态；注册时立即回调一次当前状态。返回取消订阅函数 */
export function onOfflineReady(cb: ReadyListener): () => void {
  listeners.add(cb);
  cb(offlineReady);
  return () => {
    listeners.delete(cb);
  };
}

/** 生产构建下注册离线 Service Worker（./sw.js），就绪后通知订阅者 */
export function registerOfflineSW(): void {
  if (!import.meta.env.PROD) return;
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  if (sw.controller) markReady();
  void sw.ready.then(markReady, () => {
    // 永不拒绝；注册失败时保持未就绪即可
  });
  void sw.register('./sw.js').catch(() => {
    // 注册失败（隐私模式、非安全上下文等）不影响游戏本体
  });
}
