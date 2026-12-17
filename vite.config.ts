import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

const CACHE_PREFIX = 'sichuan-mahjong-';

/** 只声明用到的钩子：避免顶层 vite 与 vitest 内置 vite 的类型互相不兼容 */
interface OfflineSwPlugin {
  readonly name: string;
  configResolved(config: { readonly command?: string; readonly root: string; readonly build: { readonly outDir?: string } }): void;
  closeBundle(): void;
}

/** 递归列出 outDir 下的全部文件（相对路径，POSIX 分隔符） */
function collectFiles(dir: string, base: string = dir): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectFiles(full, base));
    else if (entry.isFile()) out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out;
}

function swSource(cacheName: string, urls: readonly string[]): string {
  return `/* 由 offlineSwPlugin 在 vite build 结束时生成，请勿手改 */
const CACHE_PREFIX = ${JSON.stringify(CACHE_PREFIX)};
const CACHE = ${JSON.stringify(cacheName)};
const PRECACHE_URLS = ${JSON.stringify(urls, null, 2)};

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE_URLS)));
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE && key.startsWith(CACHE_PREFIX)).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).catch(() => {
        // 离线导航（地址栏直接打开、刷新）回退到已缓存的入口页
        if (request.mode === 'navigate') {
          return caches.match('./index.html').then((page) => page ?? Response.error());
        }
        return Response.error();
      });
    }),
  );
});
`;
}

/** 零依赖离线缓存插件：构建结束后按全部产物生成带版本哈希的 dist/sw.js */
function offlineSwPlugin(): OfflineSwPlugin {
  let command: string | undefined;
  let outDir = 'dist';
  return {
    name: 'offline-sw',
    configResolved(config) {
      command = config.command;
      outDir = config.build.outDir || path.resolve(config.root, 'dist');
    },
    closeBundle() {
      if (command !== 'build' || process.env.VITEST) return;
      if (!fs.existsSync(outDir)) return;
      const files = collectFiles(outDir)
        .filter((rel) => rel !== 'sw.js')
        .sort();
      const urls = ['./', ...files.map((rel) => `./${rel}`)];
      const hash = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 10);
      fs.writeFileSync(path.join(outDir, 'sw.js'), swSource(`${CACHE_PREFIX}${hash}`, urls), 'utf8');
    },
  };
}

/** 菜单角落给家人核对的版本：本地日期 + 6 位哈希，例如 2026.12.13-a1b2c3 */
function appVersion(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const date = `${now.getFullYear()}.${month}.${day}`;
  let hash = '';
  try {
    hash = execSync('git rev-parse --short=6 HEAD', {
      cwd: process.cwd(),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    hash = '';
  }
  if (!/^[0-9a-f]{6,}$/i.test(hash)) {
    const pkg = fs.readFileSync(path.join(process.cwd(), 'package.json'));
    hash = createHash('sha256').update(pkg).digest('hex');
  }
  return `${date}-${hash.slice(0, 6)}`;
}

const APP_VERSION = appVersion();

export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
  },
  build: {
    target: 'es2022',
  },
  plugins: [offlineSwPlugin()],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 120_000,
  },
});
