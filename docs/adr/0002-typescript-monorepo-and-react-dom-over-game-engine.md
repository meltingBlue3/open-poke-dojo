---
status: accepted
date: 2026-12-15
---

# 0002 · 全栈 TypeScript 共享规则引擎与 React DOM 表现层

项目决定采用 **pnpm + Turborepo 全栈 TypeScript Monorepo**：后端使用 Node.js LTS，规则内核为纯 TypeScript 独立包，前端采用 **React + Vite + Tailwind CSS / CSS Modules + Motion（DOM 渲染卡牌）**。同一套规则引擎不经移植即可运行于 Node.js 在线裁决、浏览器本地练习/双边试牌以及 Vitest 自动化回归测试。

## 备选方案

- **后端使用 Go / Rust / Elixir**：具备更强 CPU 密集或海量连接优势，但回合制双人卡牌游戏瓶颈在于数千张复杂规则组合的开发与维护效率，而非高频物理帧计算；跨语言实现会迫使引擎双端重写或承担 WASM 胶水与调试成本。
- **前端使用 PixiJS / Phaser / Unity WebGL**：特效表现力强，但本项目包含大量卡组构筑、搜索筛选、图鉴抽屉、好友管理、战绩复盘与移动端响应式 Web 界面，游戏引擎实现表单与复杂排版成本过高且移动端加载重。
- **前端使用 Next.js**：本项目核心为登录后的交互式客户端应用，无大规模公开 SEO 页面需求，引入 SSR 框架属于不必要的复杂度。

## 影响与后果

- 复杂卡牌规则只需在 `packages/engine` 与 `packages/cards` 维护一份真相源，降低前后端合法操作预览漂移的风险。
- 未来若出现大规模 AI 自动模拟等 CPU 密集需求，可通过 Worker Threads 或独立计算服务卸载；若需华丽粒子/全屏特效，可在 DOM 棋盘上方按需叠加独立 PixiJS Canvas 层。
