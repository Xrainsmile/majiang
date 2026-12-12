# Phase 3 状态（iPad 2.5D 牌桌渲染、交互与素材集成）

已完成，控制器单测 5 项 + 全量回归 93 项通过，生产构建通过（主包 652KB / gzip 211KB）。

## 交付内容

| 模块 | 文件 | 说明 |
| --- | --- | --- |
| 牌面绘制 | `src/render/tileArt.ts` | 程序化绘制万/条/筒牌面、牌背、侧面厚度、灰化遮罩；纯 ctx，无外部素材 |
| 纹理图集 | `src/render/tiles.ts` | 按 Retina 倍数生成 Pixi 纹理图集 |
| 牌桌场景 | `src/render/table.ts` | 2.5D 布局（手牌/副露/弃牌河/中央信息盘）、实例级 diff + GSAP 补间、触控 |
| 控制器 | `src/ui/controller.ts` | 引擎事件 → 渲染/音效/语音/AI 调度；听牌剩张浮层数据 |
| 界面 | `src/ui/App.tsx`、`src/main.tsx`、`src/styles.css` | 主菜单、HUD、换三张/定缺面板、操作条、结算弹窗、横屏引导 |
| 音效语音 | `src/audio/sfx.ts`、`src/audio/voice.ts` | WebAudio 合成音效；系统离线 TTS 播报，不可用时静默降级 |
| 图标与清单 | `public/manifest.webmanifest`、`public/icons/*` | standalone 全屏、横屏锁定、图标 |
| 脚本 | `scripts/render_tiles.ts`、`scripts/make_icons.ts` | Node 端生成牌面预览图与 PWA 图标 |

## 交互口径

- 单击抬起选中牌，再次单击同一张或向上滑动即可打出。
- 摸进牌与手牌之间保留半张牌宽间隙；三花色模式缺门牌灰化标记。
- 碰/杠/胡/过 按钮在玩家可响应时弹出；长按任意牌高亮全场同牌。
- 听牌浮层只按公开牌（自己手牌 + 各家明露 + 弃牌河）计算剩余张数，不泄露牌山与他家暗牌。

## 素材说明（与原方案的差异）

原方案计划引入开源 SVG 牌面、Lottie 特效与 Freesound 音频。为满足「零外部素材、天然离线」与免版权风险：

- 牌面改为程序化绘制（已生成预览图肉眼核验：万字、条子、筒子、牌背、侧面均正确）。
- 音效改为 WebAudio 合成；语音改用系统内置 TTS（iPadOS 自带中文语音，可离线）。
- 动效用 GSAP 补间 + CSS 横幅，未引入 Lottie。

## 尚未验证的部分

- 真机（iPad Safari）触控、60fps、iOS 首次解锁音频、添加至主屏幕后的离线启动，均需在设备上验收。
- 本地浏览器预览时，浏览器自动审批拒绝了访问 `http://127.0.0.1:4173`（未获该来源授权），因此未做浏览器端截图验收；改用控制器单测 + Node 端牌面预览图完成验证。

## 下一阶段

Phase 4：IndexedDB 战绩与牌谱、复盘播放器 UI、Workbox 全量离线缓存、iPad 飞行模式真机验收。
