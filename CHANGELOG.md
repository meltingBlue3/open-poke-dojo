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
- 新增 2 篇操作指南，覆盖卡牌规则编制验收与项目文档维护流程。
- 新增 8 篇架构决策记录（`docs/adr/0001`–`0008`），固化无排名定位、React DOM + 纯 TS 引擎、Socket.IO 信息投影、可序列化结算栈、实体与身份分离、PostgreSQL 快照策略、离线数据管线与零 Emoji 视觉规范。
- 归档完整 Layer 3 规则与数据规范全集（`docs/specs/battle-rules/`，`00–13` 共 40 份 Markdown 文档、9 份基线 JSON/历史归档与可筛选 `09-卡牌规则覆盖矩阵.xlsx`），包含定稿后的第 13 份卡牌数据管线与自动化清洗规范及 40 组验收样本（`P01–P40`）。
