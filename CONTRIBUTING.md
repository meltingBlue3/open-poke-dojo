# Contributing to Open Poké Dojo

感谢你对 **Open Poké Dojo** 的关注！这是一个由训练家共建、面向训练家服务的非营利开源 PTCG 对战与练牌平台。无论你擅长 TypeScript 引擎、React 交互、PTCG 规则裁定研究还是文档撰写，这里都有你可以参与的方向。

> Stage 0 工程底座和离线导入工具已完成[本地复验](docs/explanation/testing-and-verification.md)。动手前请先阅读 [开发路线图](docs/reference/roadmap.md) 确认当前阶段目标。

## 开始前的必读清单

1. 阅读 [CONTEXT.md](CONTEXT.md)，确保代码、讨论与文档使用一致的领域术语。
2. 浏览 [架构决策记录](docs/adr/README.md)，了解项目已锁定的关键权衡（特别是**无排名机制**、**全站零 Emoji**与**纯 TypeScript 权威规则核心**）。
3. 若使用 AI 编码助手协作，确认其已读取仓库根目录的 [AGENTS.md](AGENTS.md)。

## 你可以贡献什么

| 方向                       | 参考文档                                                                                                                   | 说明                                           |
| :------------------------- | :------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------- |
| **规则引擎核心**           | [对战规则引擎设计](docs/explanation/battle-engine.md)                                                                      | 状态机、结算栈、持续修正器、能量匹配与信息投影 |
| **卡牌数据清洗与规则编制** | [卡牌规则编制与验收指南](docs/how-to/author-card-rules.md)                                                                 | 离线数据清洗规则、单卡定义、组合审查与验收用例 |
| **官方裁定核对**           | [测试与验证体系](docs/explanation/testing-and-verification.md)                                                             | 为待核组合补充简体中文官方条款或跨区问答依据   |
| **前端与交互体验**         | [产品定位与双端 UI 设计](docs/explanation/product-and-ui-design.md)、[UI 设计系统规范](docs/reference/ui-design-system.md) | Web 与移动端响应式界面、拖拽/上滑手势与动效    |
| **文档改进**               | [项目文档维护指南](docs/how-to/maintain-docs.md)                                                                           | 修正表述、补充教程与操作指南、维护文档链接     |

## 核心贡献准则

### 1. 文档即代码（Docs-as-Code）

- 任何影响公共接口、规则行为、领域概念、UI 规范或工程命令的代码变更，**必须在同一个 PR 中同步更新受影响的文档**。
- 新增架构决策满足「难逆转 + 缺背景会困惑 + 真实权衡」三项标准时，在 `docs/adr/` 补充一篇简明 ADR。
- 面向用户的显著变更同步登记到 `CHANGELOG.md` 的 `[Unreleased]` 区块。

### 2. 规则裁定的证据纪律

- **简体中文官方资料优先**（《进阶玩家向规则指南》Ver 3.1.0、官方玩法与赛制规则、官方卡面文本）。
- 日本/繁中/英文官方问答可作为跨区旁证引用，必须明确标注来源地区与适用卡例范围，不得未经核定直接外推为普遍规则。
- 缺少足够官方依据且会改变结算结果的卡牌组合，须记录最小复现局面并隔离处理，不得靠猜测默认放行。

### 3. UI 与交互红线

- **零 Emoji**：所有 UI 元素与文案禁止包含 Emoji，统一使用纯 SVG 矢量图标。
- **双端一致**：任何页面或交互改动须同时验证 Web（`1280×800`）与移动端（`390×844`）布局，不遮挡真实卡面插画。
- **卡面优先**：不添加重复卡面原文的冗余说明文案，让布局与真实卡图本身传达信息。

### 4. 提交与 PR 规范

- 推荐使用 [Conventional Commits](https://www.conventionalcommits.org/)（如 `feat(engine): ...`、`fix(cards): ...`、`docs(adr): ...`）。
- 提交 PR 时请按 [PR 模板](.github/PULL_REQUEST_TEMPLATE.md) 逐项完成自检。
- 按 [CI 工作流](.github/workflows/ci.yml) 在仓库根目录依次运行 `pnpm build`、`pnpm typecheck`、`pnpm lint`、`pnpm format:check`、`pnpm test` 和 `pnpm docs:check`。
- 涉及卡牌导入时，按[测试与验证说明](docs/explanation/testing-and-verification.md)区分基础测试与真实快照验收。请在 PR 中记录提交、输入摘要、批次用途、通过和失败项，以及跳过或受阻的原因。
