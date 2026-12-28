---
owner: maintainers
status: active
last_reviewed: 2026-12-28
---

# 项目文档维护指南

> **适用读者**：所有为 Open Poké Dojo 撰写、修改或评审文档的贡献者与 AI 助手。

本项目采用 **MVD（最小可用文档）+ SSoT（单一事实来源）+ Docs-as-Code + 人机双受众渐进式披露** 治理文档。目标是用尽可能少、但始终准确新鲜的文档，服务人类开发者与 AI 编码代理。

---

## 1. 新文档该放在哪里（Diátaxis 决策规则）

动笔前先回答两个问题：**读者此刻是在学习还是在干活？需要动手步骤还是原理/事实参考？**

| 读者意图                       | 目标目录                   | 写作要点                                 | 常见禁忌                                 |
| :----------------------------- | :------------------------- | :--------------------------------------- | :--------------------------------------- |
| 动手完成一个具体任务           | `docs/how-to/`             | 直奔明确任务步骤与验证标准               | 不要大段铺垫背景理论                     |
| 查阅现行真相源、参数或路线图   | `docs/reference/`          | 客观、表格化、仅保留当前有效真相源       | 不要把已完成的一次性波次账本留在活跃目录 |
| 留存已完成波次／里程碑验收账本 | `docs/archive/milestones/` | 保留历史印刷、SHA-256 摘要与暂缓证据原件 | 不要删改历史证据，也不要把活跃规范迁入   |
| 理解“为什么这样设计”与核心机制 | `docs/explanation/`        | 阐明上下文、边界、取舍与 Mermaid 架构图  | 不要混入操作手册命令                     |
| 从零手把手跑通端到端入门路径   | `docs/tutorials/`          | **代码初始化并可运行后再创建**           | 严禁在无运行环境时虚构假步骤             |
| 记录单一关键架构权衡           | `docs/adr/`                | 编号 `NNNN-slug.md`，简短说明决策与取舍  | 不要把常规实现细节写成 ADR               |

---

## 2. 三层渐进式披露与 SSoT 规则

1. **Layer 1（常驻入口）**：`README.md`（人类门面）、`AGENTS.md`（AI 代理红线与路由指针）、`CONTEXT.md`（领域术语表）。
   - `AGENTS.md` 保持精简（控制在 **150 行以内**），只写代码里无法直接推断的红线、边界与路由指针；禁止堆砌泛泛的编码常识或手抄目录树。
   - `CONTEXT.md` 只记录本项目特有的领域术语（定义“它是什么”+ `_Avoid_` 禁用同义词），不含框架或数据库实现细节。
2. **Layer 2（按需专题）**：`docs/explanation/`、`docs/reference/`、`docs/how-to/`。每项事实仅维护一处真相源，跨文档一律使用相对链接引用（**Link, don't paste**）。其中 `docs/reference/` 仅保留**当前有效真相源**（路线图、脚本能力索引、UI 设计系统、内容包格式、技术栈、赛制扩充策略与当前活跃缺口总账）。
3. **Layer 3（细粒度证据与历史归档）**：`docs/adr/`、`docs/specs/battle-rules/`、`docs/archive/milestones/`，以及代码化后的 Zod/OpenAPI/Drizzle Schema。
   - **波次与里程碑归档口径**：单次卡池准入、回补或波次验收完成后的账本（`*-m*.md`、`*-w*.md`）统一迁入 `docs/archive/milestones/`，不删减任何历史印刷、摘要与验证证据；迁入时同步修正双向相对链接。仅当前仍在推进收口的活跃缺口总账（如 `std-gap-audit-m718.md`，须在 [`scripts/check-docs.mjs`](../../scripts/check-docs.mjs) 显式登记）可暂留 `docs/reference/`，收口完成后一并归档并移除登记。

---

## 3. 何时新建或取代 ADR

只有当一项决策**同时满足全部三条标准**时，才在 `docs/adr/` 中新建一篇 ADR：

1. **难以逆转**：后期推翻需要付出显著返工成本；
2. **缺少背景会令人困惑**：半年后的读者或 AI 看到代码会反问“为什么不直接用另一种常见方案？”；
3. **真实权衡的结果**：存在切实可行的备选方案，经比较后有意取舍。

ADR 一旦生效即为不可变历史记录；后续推翻某项决策时，**不要覆盖删除旧 ADR**，而是新增一条编号递增的新 ADR，并在旧 ADR 顶部标注 `status: superseded by ADR-NNNN`。

---

## 4. Docs-as-Code 协作与防腐机制

- **同 PR 同步更新**：修改公共接口、规则行为、UI 规范或命令脚本的 PR，必须在同一 PR 中同步更新受影响文档，并勾选 `.github/PULL_REQUEST_TEMPLATE.md` 的文档自检项。
- **文本化图表优先**：架构图与状态机统一使用 **Mermaid** 编写（节点含括号或特殊字符时用双引号包裹标签），禁止提交无法 `git diff` 的静态 PNG 架构截图。
- **元数据保鲜**：专题文档在顶部维护 YAML Frontmatter（`owner`、`status`、`last_reviewed`）；对确认过时的内容优先**修正或直接删除**，避免僵尸文档误导贡献者与 AI。
- **禁止虚构运行状态**：尚未初始化的命令、脚本与未运行的测试必须在文档中明确标注“规划中 / 尚未执行”。

---

## 5. CI 文档质检门禁

通过 `pnpm docs:check`（[`scripts/check-docs.mjs`](../../scripts/check-docs.mjs) + `markdownlint-cli2`）执行以下自动化门禁：

1. **`markdownlint-cli2`**：检查 `*.md`、`.github/`、`docs/{adr,archive,explanation,how-to,reference}/` 的标题层级、表格格式与代码块语法一致性。
2. **站内相对链接与锚点校验**：扫描全部受跟踪 Markdown（忽略 `node_modules`、`.git`、`dist`、`artifacts` 与 `.scratch`）的相对路径与标题锚点，阻断死链；同时核验 `docs/specs/battle-rules/` 的 16/16 基线 SHA-256。
3. **现行参考与历史归档分离门禁**：拦截滞留在 `docs/reference/` 下且未显式豁免的已完成波次／里程碑账本（`*-m*.md`、`*-w*.md`），要求归档至 `docs/archive/milestones/`。
4. **Zero-Emoji 与术语边界检查**：校验非冻结文档与全部 TypeScript 源码不含 Emoji，且 `CONTEXT.md` 不含实现层框架术语、`AGENTS.md` 不超过 150 行。
