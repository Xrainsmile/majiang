/// <reference types="vite/client" />

type ReadyListener = (ready: boolean) => void;
type UpdateListener = () => void;

let offlineReady = false;
const listeners = new Set<ReadyListener>();

let updateAvailable = false;
const updateListeners = new Set<UpdateListener>();
let waitingWorker: ServiceWorker | null = null;
let registration: ServiceWorkerRegistration | null = null;
let reloading = false;

function markReady(): void {
  if (offlineReady) return;
  offlineReady = true;
  for (const cb of [...listeners]) cb(true);
}

function notifyUpdate(worker: ServiceWorker): void {
  waitingWorker = worker;
  if (updateAvailable) return;
  updateAvailable = true;
  for (const cb of [...updateListeners]) cb();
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

/** 已下载的新版本可以替换当前页面。注册时若已经有新版本，会立刻回调一次。 */
export function onUpdateAvailable(cb: UpdateListener): () => void {
  updateListeners.add(cb);
  if (updateAvailable) cb();
  return () => {
    updateListeners.delete(cb);
  };
}

/** 让正在等待的 Service Worker 接管，并在接管后刷新页面。记录和豆子在本机，刷新不会清掉。 */
export function applyUpdate(): void {
  if (reloading) return;
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const worker = waitingWorker;
  if (!worker) return;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    window.location.reload();
  });
  worker.postMessage('SKIP_WAITING');
}

function watchRegistration(reg: ServiceWorkerRegistration): void {
  registration = reg;
  const sw = navigator.serviceWorker;
  if (reg.waiting && sw.controller) notifyUpdate(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const installing = reg.installing;
    if (!installing) return;
    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed' && sw.controller) {
        notifyUpdate(reg.waiting ?? installing);
      }
    });
  });
}

/** 生产构建下注册离线 Service Worker（./sw.js）。新版本只在玩家点更新后才替换，打牌中途不静默换缓存。 */
export function registerOfflineSW(): void {
  if (!import.meta.env.PROD) return;
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  if (sw.controller) markReady();
  void sw.ready.then(markReady, () => {
    // 永不拒绝；注册失败时保持未就绪即可
  });
  void sw.register('./sw.js').then(watchRegistration, () => {
    // 注册失败（隐私模式、非安全上下文等）不影响游戏本体
  });
  if (typeof document === 'undefined') return;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    void registration?.update().catch(() => {
      // 离线或尚未注册时跳过
    });
  });
}
