# 四川麻将 iPad 单机版 修复与 2.5D 升级方案

> 分工：主控制定方案与验收标准；Codex CLI（`ttsw-codex-minimax-m4`，`reasoning_effort=max`）分两阶段执行编码；主控完成静态审计 + 单测/构建 + 真实浏览器截图回归验证。

---

## 阶段 A：规则引擎与内生 AI 缺陷修复

### A1. 引擎规则与账目 (`src/engine/game.ts`, `src/engine/fan.ts`)
1. **查花猪赔付范围** (`src/engine/game.ts` `settleHuangzhuang`)
   - 当前：`for (const p of this.players)` 会赔付已经胡牌退场的玩家。
   - 修复：改为 `for (const s of active)`，仅赔付仍在场的非花猪玩家（与查大叫、退税口径一致）。
2. **点炮胡牌后轮转顺序** (`src/engine/game.ts` `resolveClaims` & `resolveQiang`)
   - 修复：按主流四川血战到底口径，点炮胡（含一炮多响、抢杠胡）后由**最后一个胡牌者（按逆时针离放炮者最远者）的下家**摸牌，即 `this.advanceAfter(winners[winners.length - 1])`。
   - 清理 `resolveQiang` 中对 `melds` 搜索 `p.tile` 的无效死循环（`doBuGang` 从未提前把 `p.tile` 加入 `melds`）。
3. **天胡/地胡不封顶边界** (`src/engine/fan.ts` `evaluateWin`)
   - 当前：`maxFan === null` 时 `tianHu/diHu` 强制把 `fan` 覆写为 `5`，若实际牌型超过 5 番反而降番。
   - 修复：`const target = cap ?? 5;` 若 `cap !== null` 则按封顶计；若 `cap === null` 且原始 `fan > target`，保留原始高番并在 `items` 前追加天胡/地胡标记，不降番。
4. **换三张私有记忆进入快照** (`src/engine/game.ts`)
   - `GameSnapshot` 新增可选字段 `swapMemory: { readonly direction: number; readonly given: readonly number[]; readonly received: readonly number[] } | null`，仅包含视角座位自己的换出/换入牌，不泄露他家暗牌。

### A2. 视图、重采样与 AI 算法 (`src/ai/*`)
1. **抢杠胡重采样牌张守恒** (`src/ai/view.ts`, `src/ai/determinize.ts`)
   - 当 `snap.pending?.kind === 'qiang'` 时，补杠牌 `pending.tile` 已从手牌移除且未进副露/弃牌河。
   - `buildView` 将 `pending.tile` 计入 `visible`；`sampleDeterminization` 将 `pending.tile` 计入 `used`；`verifyDeterminization` 将 `pending.tile` 计入 `publicCount`。
2. **缺门未打完禁报假听牌** (`src/ai/ev.ts`)
   - `evaluateDiscard` 在 `cfg.dingque` 开启且 `me.dingque >= 0` 时，检查打出 `tile` 后的 `counts` 是否仍包含缺门花色；若仍含缺门，则 `waits = []`、`bestMultiplier = 0`，且仅引导先打缺门，避免假听牌与误加分。
3. **修复 `attackScore` 搭子符号写反** (`src/ai/levels.ts`)
   - 原代码 `score += neighborWeight(view.handCounts, ev.kind) * ...` 鼓励拆对子/刻子。
   - 修复为 `score -= neighborWeight(view.handCounts, ev.kind) * ...`，同向听下优先保留对子/搭子、打出孤张。
4. **修复 `leafOf` 剩余张恒为 0** (`src/ai/levels.ts`)
   - 原代码把四家手牌 + 弃牌 + 副露 + 牌山全部计入 `seen`，导致 `4 - seen[k] === 0`。
   - 修复为仅把「视角自身手牌 + 四家弃牌河 + 四家副露（及抢杠中牌）」计入 `seen`，使截断时的听牌剩张估值真实生效。
5. **改进碰/杠/过决策与评分尺度** (`src/ai/levels.ts`, `src/ai/fastPolicy.ts`)
   - 取消固定常数（`ming_gang 80 > pong 40 > pass 20`）的盲目碰杠：
     - **碰牌评估**：计算碰牌并打出最优一张后的向听数与进张；若不降向听且未在清一色/对对胡/金钩钓路线（或破坏暗七对 0~1 向听），降低碰分、偏向「过」。
     - **开杠评估**：明杠/暗杠/补杠检查是否拆掉听牌或破坏七对；在可安全刮风下雨且不劣化听牌时给合理正收益，且与出牌分值处于可比较量级。
     - `fastPolicy.ts` 同样避免无脑必碰必杠（仅在降向听或手牌对子多时碰，杠不拆已听）。
   - 清理 `levels.ts` 中未使用的 `worst`、`pruned`、`isSelfWin` 死代码。
6. **复盘中文牌名** (`src/ai/review.ts`)
   - 用 `tileLabel(view.snap.cfg.suits, w.kind)` 替换 `牌种${w.kind}`。

### A3. 阶段 A 测试补强 (`tests/*`)
- `tests/game.test.ts`：新增测试覆盖「查花猪不赔已胡家」「点炮后由胡牌者下家摸牌」「不封顶天胡不降番」。
- `tests/ai_view.test.ts`：新增测试覆盖 `pending.kind === 'qiang'` 时的 `buildView` / `sampleDeterminization` / `verifyDeterminization` 牌张守恒。
- `tests/ai_levels.test.ts`：真正改写他家暗牌与牌山顺序验证不透视；新增缺门未清不报假听牌、`attackScore` 倾向保留对子/搭子的单测。
- `tests/arena.test.ts`：跑自博弈验证 `master > medium > easy` 且零和守恒，如因策略增强导致均值上移，按新实测结果校准基线。

---

## 阶段 B：渲染 P0 修复、2.5D 视觉升级、选择 UI 与可玩性闭环

### B1. 彻底修复 P0 渲染 Bug (`src/render/layout.ts`, `src/render/table.ts`, `src/render/tiles.ts`)
1. **统一布局单一真源**：`table.ts` 删除重复的 `frames/slotForHand/slotForRiver/slotForMeld`，全部改用 `layout.ts`。
2. **修复 `slotForHand` 漏加 `+ index`** (`src/render/layout.ts`)：
   - 修正 `const pos = -((total - 1) / 2) + index + offset;`。
   - 摸牌间隙不再硬编码 `count > 13`，改由参数 `hasDrawn: boolean`（`count % 3 === 2` 且当前为摸牌/起手 14 张回合，碰后不留间隙）控制，确保碰/杠后（11/8/5 张）仍正确留出半张牌宽间隙。
   - 同时核对 `layout.ts` 四家手牌、弃牌河、副露在 1024×768、1180×820（iPad Air）、1366×1024（iPad Pro）、1280×720 常见分辨率下零重叠、零越界（新增 `tests/layout.test.ts` 自动化断言外接框不越界、手牌不重叠、各分区不互压）。
3. **修复 PixiJS v8 逻辑尺寸误除 `resolution`** (`src/render/table.ts`)：
   - 画布逻辑宽高统一改用 `this.app.screen.width` 与 `this.app.screen.height`，绝不再除以 `this.app.renderer.resolution`。
   - 改为监听 `this.app.renderer.on('resize', this.onResize)`（并在 `destroy()` 移除），消除与 `resizeTo: host` 的时序竞态。
4. **修复高清纹理逻辑尺寸放大 2 倍** (`src/render/tiles.ts`)：
   - 使用 PixiJS v8 的 `new CanvasSource({ resource: canvas, resolution })` + `new Texture({ source })` 构建全部牌面/牌背/侧面/遮罩纹理，保证物理像素高清（2x/3x）同时逻辑尺寸严格为 `TILE_W × TILE_H`。

### B2. 牌面纠错与 2.5D 牌桌美术升级 (`src/render/tileArt.ts`, `src/render/tiles.ts`, `src/render/table.ts`)
1. **修正牌面绘制错误** (`src/render/tileArt.ts`)：
   - **八筒**：修正为精确 **8 个同心圆饼**（2 列 × 4 行对称排列），不再画成 9 个。
   - **七筒**：经典 3 斜排（绿）+ 下 4 饼（蓝/红）；**六筒**：上 2 绿 + 下 4 红。
   - **一条**：重绘精致矢量小鸟（身体渐变、翅膀、尾羽、鸟喙、眼睛、脚爪轮廓）。
   - **二条~九条**：重新计算竹节尺寸与行距，确保 **7/8/9 条完全不重叠**、三行间距清晰；7 条上 1 红 + 中 3 绿 + 下 3 绿；8 条对称 M 型/3+2+3；9 条三列三行（左绿中红右绿）。
   - **万字**：优化字体排版与笔触留白，加微细装饰边，提升辨识度。
2. **真正的 2.5D 立体牌块与牌桌质感** (`src/render/tiles.ts`, `src/render/table.ts`)：
   - 为每张麻将牌构建清晰的 2.5D 层次：
     - 柔和落地阴影（drop shadow，微偏移，选中抬起时阴影下移变淡）。
     - 双层立体底座（象牙白中层 + 翡翠绿背层，位于牌面底部外露 `TILE_THICKNESS` 高度，而非藏在中心背后）。
     - 象牙白圆角顶面 + 顶部微高光 + 内边框。
     - 选中/换三张高亮时：牌面向上平滑抬起 16px + 亮金色边框发光。
   - **区别立牌与躺牌**：底部玩家手牌大号清晰；上/左/右三家手牌用精致 2.5D 翡翠绿立牌背（上缘带白色牌肩），尺寸紧凑不挤占中央；弃牌河与副露按俯视比例平铺，**最后打出的牌**叠加跳动金色指示箭头与高亮外框。
   - **牌桌细节**：深翡翠径向渐变绒面 + 双层胡桃木外框 + 内圈暗金丝线；中央罗盘信息盘展示「余牌数」「当前行动方位高亮发光」「风位标识」。

### B3. 玩法与选择 UI 重构（解决无法启动与交互痛点）(`src/ui/controller.ts`, `src/ui/App.tsx`, `src/styles.css`)
1. **换三张（彻底可点、可见、易启动）**：
   - `TableState` 新增 `swapSelected: readonly number[]` 与 `lastDiscardTile: number | null`、`hasDrawnSeat0: boolean`。
   - 换三张阶段点击手牌：
     - 选中的牌在牌桌上立即抬起并亮金框。
     - 若点击了与已选牌不同花色的牌，自动清空旧花色并选中当前牌（无缝切换花色，不再报错卡住），同时只允许同花色凑满 3 张。
   - 换三张浮动操作条位于**牌桌中上方**（绝对不遮挡底部手牌！），提供：
     - 实时显示已选牌名（如 `一万 · 四万 · 九万 (3/3)`）。
     - **「智能选牌」**一键按钮（自动按 AI 逻辑选中最优 3 张同花色）。
     - **「确认换牌」**主按钮（满 3 张高亮可点）。
2. **定缺 UI 升级**：
   - 浮条置于中上方不挡手牌，3 个花色按钮显示当前手牌各门张数（如 `缺万 (3张)`），自动给张数最少的一门加「推荐」角标。
3. **四家座位铭牌（HUD 叠加）**：
   - 在上、左、右、下四个边缘清晰展示：座位名、本局实时筹码变动、`庄` 标、`缺万/条/筒` 彩色角标、`已胡` 标、当前行动金色呼吸边框。
4. **多杠精确选择 & 听牌浮层修复**：
   - 当存在多个可杠牌种（如同时可暗杠三万和补杠五条）时，操作条分别渲染具体按钮（`暗杠 三万` / `补杠 五条`），`controller.act` 接收完整动作或 `(type, kind)` 精确执行。
   - 听牌浮层：选中手牌时显示「打出 [牌名] 后可胡：牌名 + 剩 N 张 + 番型」，未选牌但已听牌时仅在只有唯一听牌状态或按「可打出听牌张」分组汇总且严格按 `kind` 去重，杜绝 React 重复 key 和信息混乱。
   - 弃牌河与副露牌支持按住高亮全场同牌（`canInspect` 保持 `eventMode = 'static'`，仅触发高亮，不触发出牌）。
5. **控制器与流程完善**：
   - 支持**「再来一局」**按钮（连续对局自动轮庄、累计虚拟豆与战绩保存在 `localStorage`，输光可一键补豆）。
   - `GameScreen` 正确使用 `props.seed`（不再丢弃）；`controller.dispose()` 清理 `bannerTimer`；静音时调用 `speechSynthesis.cancel()`；移除 `package.json` 中未使用的 `howler` 与 `@types/howler`。

---

## 回归验收标准（由主控执行）
1. `npm run typecheck`、`npm test`（含新增的布局/引擎/AI 单测）、`npm run build` 全部通过。
2. 重新生成 `preview/tiles.png` 并肉眼核验：八筒恰好 8 个圆、7~9 条零重叠、一条精致、2.5D 立体侧面清晰。
3. 启动本地预览服务并在真实浏览器中打开，按 iPad 横屏尺寸（1180×820）实际交互并截图核验：
   - 菜单页 → 三花色血战到底 → 牌桌满屏铺开、四家手牌整齐展开、换三张可手动点选或一键智能选牌并确认 → 定缺 → 正常出牌与 AI 接续 → 切两花色模式同样可玩。
