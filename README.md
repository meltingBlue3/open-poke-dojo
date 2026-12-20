# Open Poké Dojo

**Train. Battle. Improve.**

一个由玩家共建、为玩家服务的**非营利、开源**宝可梦集换式卡牌（PTCG）在线对战与练牌平台，致力于为训练家提供自由构筑、卡组测试、实战切磋与复盘交流的空间。_By Trainers, for Trainers._

> **Stage 7.1 已接通隔离演练版双边试牌。** 先[独立复验与检查两副卡表](docs/how-to/build-card-content.md#independent)，再[演练签名登记、批准、换版与撤回](docs/how-to/rehearse-card-releases.md)。[浏览器演练](docs/how-to/rehearse-card-releases.md#browser)覆盖从公开目录构筑到旧局复盘。可[比较候选并反查历史对局](docs/how-to/rehearse-card-releases.md#audit)。正式入口仍关闭。[开发路线图](docs/reference/roadmap.md)列出剩余工作。

## 快速开始

在仓库根目录使用 **Node.js 24** 和 **pnpm 10** 运行基础检查。

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm docs:check
```

本地练牌请分别运行 `pnpm --filter @open-poke-dojo/server dev` 和 `pnpm --filter @open-poke-dojo/web dev`。默认生产构建不包含验证卡池。验证版预览和正式启动的差别见[运行模式](docs/how-to/build-card-content.md#modes)。

未配置 `OPD_SOURCE_SQLITE` 时，基础测试会跳过私有源库套件。配置为已冻结的独立副本后，使用 `pnpm test:baseline` 核对真实基线。按[离线资料操作指南](docs/how-to/verify-card-import.md)运行只读导入、09 对账、批次取回与恢复。`--validation-only` 只生成隔离材料。

---

## 核心定位与特色

- **无段位、无氪金、全卡自由构筑**：移除天梯积分与段位内卷，装扮与全量卡池免费开放，专注卡组测试与技术提升。
- **四大对战模式**：
  - **在线匹配**：合并原排位与休闲入口，按标准 / 开放赛制自由切磋。
  - **双边试牌（左手打右手）**：自选 A / B 两副卡组（支持内战），单人操控双方打磨展开节奏。
  - **AI 练习**：指定对手构筑与难度，随时单人测试起手与对局路径。
  - **好友房**：通过 6 位房号约战、观战或一键分享卡组。
- **确定性服务端权威规则引擎**：纯 TypeScript 独立规则核心，支持任意等待点断线重连、服务端信息隔离与确定性对局回放。
- **双端同步极简卡面体验**：面向 Web（`1280×800`）与移动端（`390×844`）同步设计，零 Emoji、纯 SVG 矢量图标，让真实简体中文卡面本身传达信息。

---

## 系统架构一览

```mermaid
flowchart TB
    subgraph Client["客户端 · React + Vite + TypeScript"]
        Web["Web / 移动端响应式界面\nZustand · TanStack Query · Motion"]
    end

    subgraph Server["对战服务 · Node.js LTS + Fastify + Socket.IO"]
        App["模块化单体应用层\n房间串行队列 · 会话鉴权 · 匹配 · 持久化协调"]
        Engine["纯 TypeScript 确定性规则引擎\n开局 · 推进 · 读取 · 恢复 · 核对重演"]
        Content["已批准版本化卡牌内容包\n规则集 · 卡牌定义 · 组合约束"]
        App --> Engine
        Engine --> Content
    end

    subgraph Storage["持久化与离线数据"]
        PG[("托管 PostgreSQL\n状态快照 · 操作日志 · 账号 · 卡组")]
        Redis[("Redis（按需引入）\n跨节点房间广播与匹配队列")]
        Pipeline["离线卡牌数据清洗管线\n8 阶段批处理 · 只读接入源卡库"]
    end

    Web <-->|"HTTP API / Socket.IO\nCommand 与授权视图"| App
    App <--> PG
    App -.->|"多实例扩容时"| Redis
    Pipeline -->|"交付经核对的资料批次"| Authoring["规则编制与独立验收"]
    Authoring -->|"批准并发布内容包"| Content
```

详细架构分层、C4 视图与持久化提交顺序见 [系统架构说明](docs/explanation/architecture.md)。

---

## 文档导航

本项目采用 **Diátaxis 四象限 + 渐进式披露** 组织文档：每项事实仅维护一份单一事实来源（SSoT）。

### 入口与领域约定

| 文档                               | 受众        | 用途                                       |
| :--------------------------------- | :---------- | :----------------------------------------- |
| [CONTEXT.md](CONTEXT.md)           | 人类 & AI   | 项目统一领域词汇表（Ubiquitous Language）  |
| [AGENTS.md](AGENTS.md)             | AI 编码助手 | 仓库级不可推断红线、架构边界与文档路由指针 |
| [CHANGELOG.md](CHANGELOG.md)       | 全部        | 版本演进记录（Keep a Changelog）           |
| [CONTRIBUTING.md](CONTRIBUTING.md) | 贡献者      | 协作规范、文档同步要求与规则裁定依据原则   |
| [SECURITY.md](SECURITY.md)         | 全部        | 安全漏洞、反作弊与隐藏信息泄露私密披露渠道 |

### 原理解释（Explanation）

| 文档                                                                | 回答的核心问题                                                 |
| :------------------------------------------------------------------ | :------------------------------------------------------------- |
| [系统架构说明](docs/explanation/architecture.md)                    | 系统边界、C4 分层、持久化提交顺序与模块依赖方向                |
| [对战规则引擎设计](docs/explanation/battle-engine.md)               | 8 层卡牌身份、三套状态机、结算栈、A1–A7/D1–D6 窗口与 v1.2 修订 |
| [卡牌数据管线与内容包](docs/explanation/card-data-pipeline.md)      | 源卡库只读边界、8 阶段离线清洗、三份内容清单与已知脏数据治理   |
| [产品定位与双端 UI 设计](docs/explanation/product-and-ui-design.md) | 品牌理念、四大模式、5 项主导航信息架构与核心交互手势           |
| [测试与验证体系](docs/explanation/testing-and-verification.md)      | 7 层测试、四维断言、120 条场景、32 条不变量与信息隔离验证      |

### 参考手册（Reference）

| 文档                                                                 | 内容                                                        |
| :------------------------------------------------------------------- | :---------------------------------------------------------- |
| [技术栈与 Monorepo 规范](docs/reference/tech-stack-and-workspace.md) | 前后端技术选型、目录规划与数据存储归属表                    |
| [UI 设计系统规范](docs/reference/ui-design-system.md)                | 色彩 Token、10 属性色值、双端卡面尺寸、动效时长与全路由清单 |
| [开发路线图与里程碑](docs/reference/roadmap.md)                      | 阶段 0–6 实施顺序、18 张压测代表卡与深度规范迁入计划        |

### 操作指南（How-to）

| 文档                                                            | 解决的具体任务                                     |
| :-------------------------------------------------------------- | :------------------------------------------------- |
| [验证与恢复离线卡牌资料批次](docs/how-to/verify-card-import.md) | 使用独立来源凭据、核对七份材料、重试或回退已有交接 |
| [卡牌规则编制与验收指南](docs/how-to/author-card-rules.md)      | 将一张印刷卡从原始数据清洗、编制定义到通过四维验收 |
| [项目文档维护指南](docs/how-to/maintain-docs.md)                | 新增文档归类、编写 ADR、维护 SSoT 与执行文档质检   |

### 架构决策与深度规范（Layer 3）

- **架构决策记录（ADR）**：见 [docs/adr/](docs/adr/README.md)（共 8 篇，涵盖无排名定位、React DOM 选型、Socket.IO 信息投影、可序列化结算栈、实体与身份分离、PostgreSQL 快照策略、离线数据管线与零 Emoji 视觉体系）。
- **规则引擎与数据管线细粒度规范全集（`00–13`）**：已归档至 [docs/specs/battle-rules/spec.md](docs/specs/battle-rules/spec.md)（数据目录见 [docs/specs/battle-rules/README.md](docs/specs/battle-rules/README.md)），包含 00–05 源数据审计、06–08 v1.2 规则规范、09 覆盖矩阵（含 JSON/XLSX）、10 测试目录、11 接口契约、12 内容编制规范、13 数据清洗管线规范及三份官方裁定旁证。

---

## 开源协议与免责声明

- 本项目代码与文档以 [MIT License](LICENSE) 开源。
- **知识产权声明**：Open Poké Dojo 是非营利社区开源项目，与 The Pokémon Company、Nintendo、Creatures Inc. 或 GAME FREAK Inc. 无任何官方关联、背书或授权关系。所有宝可梦名称、卡牌文本与图像版权归原权利人所有。
