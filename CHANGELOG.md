# Changelog

All notable changes to **Open Poké Dojo** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- 建立项目初始文档体系（遵循 Diátaxis 四象限、SSoT、Docs-as-Code 与人机双受众渐进式披露原则）。
- 新增仓库治理与入口文档：`README.md`、`AGENTS.md`、`CONTEXT.md`、`CONTRIBUTING.md`、`SECURITY.md` 与 `.github/PULL_REQUEST_TEMPLATE.md`。
- 新增 5 篇原理解释文档，系统沉淀系统架构、对战规则引擎（v1.2）、离线卡牌数据管线与内容包、产品与双端 UI 设计以及 7 层测试验证体系。
- 新增 3 篇参考手册，记录技术栈与 Monorepo 规划、UI 设计系统 Token/尺寸/动效与阶段 0–6 开发路线图。
- 新增 3 篇操作指南，覆盖卡牌规则编制验收、[离线批次验证与恢复](docs/how-to/verify-card-import.md)和项目文档维护。
- 新增 8 篇架构决策记录（`docs/adr/0001`–`0008`），固化无排名定位、React DOM + 纯 TS 引擎、Socket.IO 信息投影、可序列化结算栈、实体与身份分离、PostgreSQL 快照策略、离线数据管线与零 Emoji 视觉规范。
- 归档完整 Layer 3 规则与数据规范全集（`docs/specs/battle-rules/`，`00–13` 共 40 份 Markdown 文档、9 份基线 JSON/历史归档与可筛选 `09-卡牌规则覆盖矩阵.xlsx`），包含定稿后的第 13 份卡牌数据管线与自动化清洗规范及 40 组验收样本（`P01–P40`）。
- 完成 Stage 0 工程初始化：建立 `pnpm + Turborepo + TypeScript + ESLint + Prettier + Vitest` Monorepo、`MIT LICENSE`、`packages/engine` 领域身份边界、`packages/cards` 不可变批次/内容包 Zod 契约、`.github/workflows/ci.yml` 及 `scripts/check-docs.mjs` + `markdownlint-cli2` 文档 CI 门禁。
- 新增 `tools/card-import` 离线工具，只读提取 WishLab SQLite 快照，生成清洗材料并支持 09 对账。

### Fixed

- 分离无源库基础测试与真实快照检查，新增 `pnpm test:baseline`。
- 修复来源范围核验、逐槽 09 对账、竞技场分句、道具授予、决定失效和跨卡依赖追踪，补齐原始材料与校正依据。
- 隔离诊断、验证与正式候选。增加本地持久化交接、版本核对、幂等重试、通知记录和带复核依据的回退。
- 更正 `b745103` 的阶段结论，并在[验证记录](docs/explanation/testing-and-verification.md)分别列出原验收缺口和修复后的本地实测范围。
