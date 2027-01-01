# Changelog

All notable changes to **Open Poké Dojo** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## 2026-12-24 · 剑盾早期历史练习

- 新增砰头小丑和 ADPZ 原表的自动对练，使用独立的 2023-11-09 A/B/C/D 环境。九套既有预组、规则绑定与可用印刷不变。

## 2026-12-24 · TAG TEAM 历史练习

- 恶超梦、黑马支持原卡表导入及历史练习；同一包保留既有三个赛制、七套预组。两份原卡表含后期复刻，请勿据此认定实体赛资格。

## 历史练习：碧海暗影

- 新内容包 `cn-multi-7.3-b` 接入洛奇亚 VSTAR 和汇流梦幻 VMAX，原有五套预组保持不变。使用独立历史规则；参见[卡组与印刷说明](docs/how-to/build-card-content.md#historic-df)。

## [Unreleased]

### Added

- 大厅与对局换用原创立体声原声配乐，切换时平滑交叉淡化，返回大厅时续播。看大卡时音乐自动放轻。背景音乐默认关闭，仍可在「我的 → 设置 → 音效与音量」分别开关音乐与对局音效。
- 新增回合、进化、昏厥、领取奖赏卡及胜负提示。附能更清亮，命中随伤害轻重变化，连抽分声错开，领取奖赏卡时逐张升调。详见[音效与背景音乐](docs/reference/ui-design-system.md#61-音效与背景音乐)。
- Stage 7.1 [内容包构建](docs/how-to/build-card-content.md)改用 Git 评审的版本化 JSON，验证卡池与内容包共用主应用。保留清洗对账、双边准入和独立开局快照。
- 本地开发和测试使用空库重建。旧版发布与演练迁移由 `0001_content_packages.sql` 取代。详见[开局与恢复](docs/explanation/stage-7-1-content-packages.md)。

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

- 大厅与图鉴支持按环境编号、日期和名称查找赛制；公开目录可重新验证并在发布换版时提醒刷新，详见[缓存与选择](docs/explanation/stage-7-1-content-packages.md#公开目录的缓存与选择)。

- 内容包切换为[统一多赛制 v2 格式](docs/reference/content-package-format.md)。同一印刷按所选赛制展示并执行相应修订；新对局冻结已解析的规则与卡面。

- 验证卡池、预置卡组和旧分享码迁至 `@open-poke-dojo/cards/verification`。模拟器必须传入内容，机器人从当局印刷读取公开属性。正式 Web 构建不载入样本，服务端默认拒绝无批准内容的启动。开发和测试保留验证模式。

### Fixed

- 修复断线时可能显示上一局胜方、观战者收不到结算和结束后无法开始下一局的问题。减少多标签页和网络重试时的重复读取。

- 新对局中，单方取完奖赏卡且胜负已定时，对手无需再选择宝可梦上场。双边试牌可随最后一次操作直接收到终局结果，并缩短了结算动画。
- 分离无源库基础测试与真实快照检查，新增 `pnpm test:baseline`。
- 修复来源范围核验、逐槽 09 对账、竞技场分句、道具授予、决定失效和跨卡依赖追踪，补齐原始材料与校正依据。
- 隔离诊断、验证与正式候选。增加本地持久化交接、版本核对、幂等重试、通知记录和带复核依据的回退。
- 更正 `b745103` 的阶段结论，并在[验证记录](docs/explanation/testing-and-verification.md)分别列出原验收缺口和修复后的本地实测范围。
