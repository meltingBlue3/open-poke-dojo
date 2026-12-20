# Changelog

All notable changes to **Open Poké Dojo** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Stage 7.1 第四批新增[隔离开局绑定和恢复演练](docs/how-to/rehearse-card-releases.md#bound)。同号请求复用已持久化的初始材料，换版后按原绑定重建对局。旧版损坏时暂停受影响的活动对局。正式入口仍关闭。

- Stage 7.1 第三批新增[内容包发布演练](docs/how-to/rehearse-card-releases.md)。按库和范围验签，支持原子换版、停止、撤回和按原激活记录读取。数据库升级增加基线核对和迁移摘要。演练不会开放正式对战。

- Stage 7.1 第二批支持[独立验证、跨进程证据复验和双边准入](docs/how-to/build-card-content.md#independent)。新增支付实体、短暂投影差异、授权修订和三方取得条件反例。正式入口保持关闭。

- Stage 7.1 新增[离线内容包工具](docs/how-to/build-card-content.md)，支持按指定回执核查来源、冻结候选、校验规范字节和验证记录。三张隔离样本可执行私有检索与六回合单局。

- 建立项目初始文档体系（遵循 Diátaxis 四象限、SSoT、Docs-as-Code 与人机双受众渐进式披露原则）。
- 新增仓库治理与入口文档：`README.md`、`AGENTS.md`、`CONTEXT.md`、`CONTRIBUTING.md`、`SECURITY.md` 与 `.github/PULL_REQUEST_TEMPLATE.md`。
- 新增 5 篇原理解释文档，系统沉淀系统架构、对战规则引擎（v1.2）、离线卡牌数据管线与内容包、产品与双端 UI 设计以及 7 层测试验证体系。
- 新增 3 篇参考手册，记录技术栈与 Monorepo 规划、UI 设计系统 Token/尺寸/动效与阶段 0–6 开发路线图。
- 新增 3 篇操作指南，覆盖卡牌规则编制验收、[离线批次验证与恢复](docs/how-to/verify-card-import.md)和项目文档维护。
- 新增 8 篇架构决策记录（`docs/adr/0001`–`0008`），固化无排名定位、React DOM + 纯 TS 引擎、Socket.IO 信息投影、可序列化结算栈、实体与身份分离、PostgreSQL 快照策略、离线数据管线与零 Emoji 视觉规范。
- 归档完整 Layer 3 规则与数据规范全集（`docs/specs/battle-rules/`，`00–13` 共 40 份 Markdown 文档、9 份基线 JSON/历史归档与可筛选 `09-卡牌规则覆盖矩阵.xlsx`），包含定稿后的第 13 份卡牌数据管线与自动化清洗规范及 40 组验收样本（`P01–P40`）。
- 完成 Stage 0 工程初始化：建立 `pnpm + Turborepo + TypeScript + ESLint + Prettier + Vitest` Monorepo、`MIT LICENSE`、`packages/engine` 领域身份边界、`packages/cards` 不可变批次/内容包 Zod 契约、`.github/workflows/ci.yml` 及 `scripts/check-docs.mjs` + `markdownlint-cli2` 文档 CI 门禁。
- 新增 `tools/card-import` 离线工具，只读提取 WishLab SQLite 快照，生成清洗材料并支持 09 对账。

### Changed

- 验证卡池、预置卡组和旧分享码迁至 `@open-poke-dojo/cards/verification`。模拟器必须传入内容，机器人从当局印刷读取公开属性。正式 Web 构建不载入样本，服务端默认拒绝无批准内容的启动。开发和测试保留验证模式。

### Fixed

- 分离无源库基础测试与真实快照检查，新增 `pnpm test:baseline`。
- 修复来源范围核验、逐槽 09 对账、竞技场分句、道具授予、决定失效和跨卡依赖追踪，补齐原始材料与校正依据。
- 隔离诊断、验证与正式候选。增加本地持久化交接、版本核对、幂等重试、通知记录和带复核依据的回退。
- 更正 `b745103` 的阶段结论，并在[验证记录](docs/explanation/testing-and-verification.md)分别列出原验收缺口和修复后的本地实测范围。
