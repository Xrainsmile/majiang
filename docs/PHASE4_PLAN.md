# Phase 4 实施计划（战绩账本 + 局后复盘 UI + PWA 全量离线缓存）

## 目标
补齐阶段 4 全部剩余需求，使「四川麻将 · 单机离线」在 iPad 端达到 100% 功能完整与离线可用，无需引入外部 npm 依赖。

## 任务清单

### 1. IndexedDB 本地账本、战绩与牌谱 (`src/storage/db.ts`)
- 数据库名 `sichuan-mahjong-db` (version 1)：
  - `matches` store (`keyPath: 'id'`, index `by_time` on `timestamp`)：保存每局完整牌谱与结算（`id`, `timestamp`, `modeId`, `modeName`, `level`, `seed`, `dealer`, `swapDirection`, `delta`, `won`, `zimo`, `fan`, `fanItems`, `balances`, `actionLog`, `stepsCount`），保留最近 200 局。
  - `meta` store (`keyPath: 'key'`)：保存 `profile`（`beans`, `games`, `wins`）。
- 优雅降级：Node 单测环境或 Safari 隐私模式 `indexedDB` 不可用时，无缝降级为内存 + `localStorage` 存储，对外异步接口一致。
- 导出：
  - `MatchRecord`, `ModeStats`, `OverallStats`
  - `recordFromGame(game: Game, level: AILevel): MatchRecord`
  - `replayMatch(record: MatchRecord): Game`（按 `modeId` 匹配 `SICHUAN_108`/`SICHUAN_72`，用 `seed`/`dealer`/`swapDirection` 重放 `actionLog` 还原牌局）
  - `saveMatch`, `listMatches`, `getStats`, `clearMatches`, `loadProfileAsync`, `saveProfileAsync`

### 2. 复盘分析增强 (`src/ai/review.ts`)
- 保持向后兼容，`ReviewItem` 增加可选元数据字段：`stepIndex?: number`（第几手出牌，1 起计）与 `hand?: readonly number[]`（当时排序后的手牌实例），方便复盘 UI 展示手牌与手数。

### 3. 局后复盘 UI (`src/ui/ReviewModal.tsx`) 与 战绩牌谱 UI (`src/ui/StatsModal.tsx`)
- `ReviewModal`：
  - 接收 `game?: Game` 或 `record?: MatchRecord`（后者调用 `replayMatch` 还原）及 `onClose`。
  - 使用 `setTimeout` 异步启动 `stepsFromReplay(g, 0)` + `reviewGame(steps, 5, { timeBudgetMs: 60, rollouts: 48, depth: 10, seed: g.seed })`，先渲染「大师 AI 复盘分析中…」加载态，不卡死界面。
  - 展示本局摘要（模式、难度、盈亏、分析手数、失误数）及按 `loss` 降序排列的 Top 5 关键手卡片：第 N 手、你打出 vs 大师推荐、期望分差、完整 `note`、当时手牌标签列表。无失误时给出正向提示。
- `StatsModal`：
  - 展示累计虚拟豆（附「补豆 +10000」按钮）、总对局/总胡牌率/累计盈亏、分模式统计表（三花色 108 张 vs 两花色 72 张：局数、胡牌率、场均盈亏、自摸数、最高番）、最近 30 局历史牌谱列表，每条支持点击「复盘」直接打开 `ReviewModal`。

### 4. 控制器与界面集成 (`src/ui/controller.ts`, `src/ui/App.tsx`, `src/styles.css`)
- `GameController.settleProfile()`：除写入 `localStorage` 外，自动调用 `void saveMatch(recordFromGame(this.game, this.level))` 与 `void saveProfileAsync(this.profile)`。
- `ResultPanel`：增加「复盘本局」按钮（打开 `ReviewModal`），与「再来一局」「返回菜单」并列。
- `Menu`：增加「战绩与牌谱」按钮（打开 `StatsModal`），并显示 PWA 离线缓存就绪状态。
- `styles.css`：补充 `.modal-overlay`、`.review-card`、`.stats-grid`、`.history-list` 样式，保持墨绿+暖金风格与 iPad 触控尺寸（按钮 ≥ 44px）。

### 5. PWA 全量离线缓存 (`vite.config.ts`, `src/pwa/register.ts`, `src/main.tsx`)
- 在 `vite.config.ts` 中编写零依赖 Vite 插件 `offlineSwPlugin()`：
  - `generateBundle` 阶段自动收集全部构建产物（含主 JS/CSS、AI Web Worker JS）以及 `./`、`./index.html`、`./manifest.webmanifest`、`./icons/icon-192.png`、`./icons/icon-512.png`，生成带内容哈希版本的 `dist/sw.js`。
  - 实现 `install` 全量 precache + `skipWaiting()`、`activate` 清理旧缓存 + `clients.claim()`、`fetch` 同源 GET 缓存优先（离线导航回退 `./index.html`）。
- `src/pwa/register.ts`：在生产构建下注册 `./sw.js`，提供离线就绪回调供菜单显示。

### 6. 单测与构建验收 (`tests/storage.test.ts`, `tests/review_ui.test.ts`)
- `tests/storage.test.ts`：覆盖 `recordFromGame`、`saveMatch`、`listMatches`、`getStats`、`clearMatches`。
- `tests/review_ui.test.ts`：完整跑完一局 72 张对局 → 生成 `MatchRecord` → `replayMatch` → `stepsFromReplay` + `reviewGame` → 校验 `stepIndex`、`hand`、中文牌名无 `牌种N`。
- 校验 `npm run typecheck`、`npx vitest run --exclude tests/arena.test.ts`、`npm run build`，以及 `dist/sw.js` 包含全部构建资源与 worker。
