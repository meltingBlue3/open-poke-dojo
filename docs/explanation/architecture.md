---
owner: architecture
status: design-baseline
last_reviewed: 2026-12-21
---

# 系统架构说明

> 本文面向贡献者与架构评审者，按 C4 Model（L1–L3）与 arc42 核心视图阐述 Open Poké Dojo 的系统边界、模块职责、持久化提交链与扩容策略。具体技术选型与目录清单见 [技术栈与 Monorepo 规范](../reference/tech-stack-and-workspace.md)。

## 1. 架构目标与质量属性

Open Poké Dojo 是一款服务端权威的回合制集换式卡牌对战平台。结合回合制游戏“思考时间长、单局两人、低频状态变更、隐藏信息复杂、规则组合庞大”的负载特征，架构首要优化以下五项质量属性：

| 质量属性            | 核心约束                                                                 | 架构落点                                                    |
| :------------------ | :----------------------------------------------------------------------- | :---------------------------------------------------------- |
| **确定性与可复现**  | 同初始状态、版本清单、随机材料与操作序列必须产生完全一致结果             | 纯 TypeScript 独立规则引擎，禁止系统时间与非受控随机        |
| **权威性与防泄露**  | 客户端只能提交意图，不能篡改结算或推断对手隐藏信息                       | 服务端权威裁决 + 统一信息投影 + 临时引用轮换                |
| **可暂停与可恢复**  | 任意等待选择步骤（检索、弃牌、补位、密封猜拳）断线或服务重启均可无缝续办 | 显式可序列化结算栈 + PostgreSQL 事务先落盘后确认            |
| **高扩展性**        | 支撑从两套验证卡组平滑扩展至数千张卡文与特殊规则                         | `Engine` 不反向依赖具体 `Cards`/`Rules`，版本化不可变内容包 |
| **单人/团队可维护** | 初期避免微服务与过度基础设施负担，保留水平扩容路径                       | 模块化单体服务，后期按房间分片并引入 Redis 适配器           |

---

## 2. C4 视图

### 2.1 L1：系统上下文（System Context）

```mermaid
flowchart LR
    Trainer["训练家\n(Web / 移动端浏览器)"]
    Spectator["观众\n(只读观战 / 复盘回放)"]
    Author["规则作者与维护者\n(数据清洗 / 卡文编制 / 裁定审核)"]
    WishLab["外部源卡库\n(只读 cards.sqlite3 快照)"]
    CDN["对象存储与 CDN\n(高清实卡卡图资产)"]

    subgraph OPD["Open Poké Dojo 平台"]
        Platform["在线对战与练牌系统\n(客户端 + 对战服务 + 离线数据管线)"]
    end

    Trainer <-->|"构筑、在线匹配、双边试牌、AI 练习、好友约战"| Platform
    Spectator -->|"只读观战视图与历史复盘"| Platform
    Author -->|"离线清洗、规则编制与内容包发布"| Platform
    WishLab -->|"只读批量导出快照"| Platform
    Platform -->|"静态图片引用"| CDN
    Trainer -->|"加载卡面图片"| CDN
```

**边界原则**：

- 外部源卡库仅在**离线批处理阶段**以只读方式接入，线上对战服务绝不直接读取外部 SQLite 数据库（见 [ADR-0007](../adr/0007-decoupled-offline-card-data-pipeline.md)）。
- 平台不设天梯排位或商业化抽卡系统，所有用户共享全量已支持卡池与免费装扮（见 [ADR-0001](../adr/0001-non-ranked-open-dojo-and-solo-mirror.md)）。

### 2.2 L2：容器架构（Container View）

初期采用**模块化单体（Modular Monolith）**，将所有在线业务收口在单一 Node.js 进程架构内，把全部规则逻辑下沉至零 I/O 的共享包：

```mermaid
flowchart TB
    subgraph Client["apps/web · React + Vite + TS"]
        UI["对战棋盘 / 构筑器 / 图鉴 / 好友 / 个人中心\nZustand + TanStack Query + Motion"]
        LocalEngine["本地引擎运行（按需）\n双边试牌 / 离线试抽 / 录像播放"]
        UI --> LocalEngine
    end

    subgraph Server["apps/server · Node.js LTS + Fastify + Socket.IO"]
        HTTP["HTTP REST API\n认证 / 卡组 / 好友 / 战绩 / 装扮"]
        RT["Socket.IO 实时网关\n连接会话 / 心跳 / 房间路由"]
        Coord["对战协调层（Match Coordinator）\n单局串行队列 / 写入权 / 计时器 / 幂等去重"]
        Match["匹配与房间管理\n在线匹配 / 好友房 / AI 托管 / 观战"]
        EnginePkg["packages/engine\n纯 TypeScript 确定性规则引擎"]
        ContentPkg["packages/rules + packages/cards\n版本核验与本局装配"]

        HTTP --> Match
        RT --> Coord
        Match --> Coord
        Coord --> EnginePkg
        Coord --> ContentPkg
        ContentPkg -->|"注入本局材料"| EnginePkg
    end

    subgraph Data["持久化与离线管线"]
        PG[("托管 PostgreSQL\nDrizzle ORM")]
        Redis[("Redis（后期多节点引入）\nSocket.IO 适配器 / 匹配队列 / 在线状态")]
        Tools["tools/card-import\n离线清洗与资料交接"]
        Builder["tools/card-content\n候选冻结、离线证据与双边检查"]
        Audit["tools/rule-audit\n独立预期、实测与复验"]
    end

    UI <-->|"HTTPS / JSON (Zod)"| HTTP
    UI <-->|"WebSocket / Socket.IO"| RT
    HTTP <--> PG
    Coord <-->|"单事务提交快照 + 日志"| PG
    RT -.->|"多实例扩容时"| Redis
    Tools -->|"按确认回执取证"| Builder
    Builder -->|"冻结候选与验证计划"| Audit
    Audit -->|"按原输入运行与重演"| EnginePkg
    Builder -.->|"隔离发布适配器"| PG
    PG -->|"原版执行材料及批准"| Coord
```

图中正式内容链路为[Stage 7.1 设计](stage-7-1-content-packages.md)。[离线验证器](../reference/content-package-format.md#offline-evidence)调用纯规则包完成[双边检查](../reference/content-package-runtime.md#offline-admission)，不依赖对战数据库。[验证模式](../how-to/build-card-content.md#modes)继续使用历史样本。[隔离发布](../how-to/rehearse-card-releases.md)由独立适配器写入 PostgreSQL。[隔离协调器](../reference/content-package-runtime.md#batch-four)只读获准版本，在独立事务内提交对局、绑定和事件。[演练版客户端](../reference/content-package-runtime.md#batch-five)按本局原目录读取公开卡面，使用单一视角的更新通知。[历史复核](../reference/content-package-runtime.md#batch-six)由单独的只读角色查库，使用归档原件反查原槽。生产授权与正式入口仍未开放。开局与旧局读取的存储选择见 [ADR 0009 提案](../adr/0009-pin-approved-content-at-match-creation.md)。

**前后端共享引擎的收益**：同一份 `packages/engine` 可同时运行于 Node.js 在线权威裁决、浏览器本地练习/双边试牌/录像播放以及 Vitest 离线批量测试（见 [ADR-0002](../adr/0002-typescript-monorepo-and-react-dom-over-game-engine.md)）。在线对战中，客户端仅作合法操作提示预览，最终合法性与结果裁决永远由服务端完成。

### 2.3 L3：规则核心与模块依赖方向

```mermaid
flowchart TB
    Web["apps/web"]
    Server["apps/server"]
    Protocol["packages/protocol\n通信契约 / Zod 校验"]
    Assembly["对局内容装配\n(开局绑定不可变版本清单)"]
    Cards["packages/cards\n卡牌定义 / 效果模板 / 支持状态清单"]
    Rules["packages/rules\n基础规则集 / 赛制 / 特殊机制 / 裁定"]
    Engine["packages/engine\n纯规则内核（8 大内部模块）"]

    Web --> Protocol
    Server --> Protocol
    Server --> Assembly
    Web -.->|"本地模式"| Assembly
    Assembly --> Cards
    Assembly --> Rules
    Cards --> Engine
    Rules --> Engine
```

**两条不可违背的依赖红线**：

1. **`packages/engine` 严禁反向依赖 `packages/cards`、`packages/rules` 或任何 I/O 框架**（React、Fastify、Socket.IO、PostgreSQL）。引擎定义通用规则能力与内容接口；规则集与具体卡牌在开局装配时注入。
2. **只有规则引擎能计算规则状态变化，只有对战协调层能确认持久化提交**。表现层、传输层与具体卡文均不能越权修改状态、切换回合或直接向客户端广播消息。

---

## 3. 单局运行时与五项一致性保障

每场在线对局必须同时满足以下五项保障机制：

| 机制                                      | 职责                                                                   | 防范的故障                                           |
| :---------------------------------------- | :--------------------------------------------------------------------- | :--------------------------------------------------- |
| **服务端权威（Server Authority）**        | 客户端仅发送 `Command` 意图；随机结果、伤害与可见性全由服务端决定      | 篡改伤害、透视手牌/牌库、伪造硬币结果                |
| **单局串行队列（Per-Room Serial Queue）** | 同一对局同一时刻只允许处理一条输入或系统续办                           | 并发操作竞态修改同一局状态                           |
| **操作幂等（`commandId`）**               | 持久化记录已受理的 `commandId`；同号重试仅返回原受理凭据与当前授权视图 | Socket.IO 断线重传导致的重复出牌或重复扣费           |
| **乐观状态版本与题组代次**                | 区分内部提交号、题目有效代次与个人视图序号                             | 基于过期局面执行操作，或借版本号跳变窥探对手密封作答 |
| **先持久化后确认（Persist-Before-Ack）**  | 候选状态经 PostgreSQL 单事务提交成功后，才更新内存权威状态并广播视图   | 向客户端确认成功后进程崩溃导致操作蒸发               |

### 3.1 一次有效操作的完整提交时序

```mermaid
sequenceDiagram
    participant C as 客户端 (Player A)
    participant S as 对战协调 (apps/server)
    participant E as 规则引擎 (packages/engine)
    participant DB as PostgreSQL

    C->>S: 提交 Command (commandId, expectedVersion, payload)
    S->>S: 鉴权、房间归属校验、入单局串行队列
    S->>S: 检查 commandId 幂等缓存（命中则仅返回原凭据与当前授权视图）
    S->>E: 推进(权威状态 v105, 绑定版本清单, Command)
    E-->>S: 返回候选提案 v106（新状态 + 规则事实 + 随机区间 + 授权变化 + 不变量校验）
    S->>DB: 开启事务：条件更新最新快照(where version=105) + 追加操作日志 + 规则事件 + commandId
    alt 事务提交成功
        DB-->>S: Commit OK
        S->>S: 确认 v106 为最新可信提交
        S->>E: 读取(v106, Player A) / 读取(v106, Player B) / 读取(v106, Spectator)
        E-->>S: 各自独立的授权视图
        S-->>C: 确认受理并推送 Player A 视图
        S-->>S: 异步推送 Player B 与观众各自视图
    else 事务失败或版本冲突
        DB-->>S: Rollback
        S-->>C: 保留 v105 不变，返回可恢复错误或刷新指令
    end
```

### 3.2 版本号分离与密封选择

常规操作通过 `expectedVersion` 防止旧页面提交过期意图；但在**双方同时密封选择**（例如开局布阵、双方同时猜拳）场景下，第一方提交答案后，数据库提交号会推进，但第二方尚未作答。若仅用单一全局版本号校验，第二方的合法提交会被错误拒绝，且版本号跳变会暴露对方是否已作答。

因此架构将四类序号明确分离：

1. **内部提交位置（Commit Version）**：服务端持久化条件更新与顺序恢复依据，不直接用于推算对手私有行为。
2. **题目有效代次（Prompt Generation）**：绑定唯一开放题组；第一方密封提交后，该代次对第二方保持有效，直到双方齐答或换轮（如猜拳平手进入新一轮）。
3. **个人视图序号（Observer View Sequence）**：各观察者独立递增，仅随该观察者有权感知的变化推进。
4. **操作编号（`commandId`）**：客户端生成的幂等键，仅防止重复受理；重试命中旧请求时，**只返回该观察者当前仍获准查看的内容**（防止借旧请求重新读取已失效的牌库检索权限）。

---

## 4. 信息隔离与可见性投影

所有离开引擎发往客户端、观众或公开回放的数据，必须经过统一的**视图投影模块（Visibility Projection）**（见 [ADR-0003](../adr/0003-socketio-and-server-projected-views-over-colyseus.md)）：

| 视图类型                  | 目标受众         | 可见范围                                                                         |
| :------------------------ | :--------------- | :------------------------------------------------------------------------------- |
| **Player View**           | 玩家 A / B       | 公开战场、己方手牌、已获授权的临时查看区（如检索中的牌库）、己方合法操作与待答题 |
| **Spectator View**        | 观战者           | 公开战场、双方手牌/牌库/奖赏数量、公开事件与表现动画；不含任何私有手牌与检索内容 |
| **Replay View**           | 复盘查看者       | 按权限查看历史对局（默认公开视角或授权的单方视角），支持跳转回合与伤害明细查看   |
| **Debug / Verifier View** | 本地测试与验证器 | 完整权威状态、伤害明细、随机游标与结算栈；**严禁通过线上普通协议暴露**           |
| **AI Observation**        | AI 练习托管      | 严格等价于对应席位的合法 Player View，禁止 AI 偷看对手手牌或牌库                 |

**隐藏实例 ID 防追踪原则**：服务端不得直接将稳定的内部 `Card Instance ID` 暴露给无权追踪隐藏区的观察者。当对手展示一张牌并洗回牌库后，必须轮换面向其他观察者的临时引用，避免客户端通过不变 ID 持续追踪该卡去向。同时，错误消息、等待提示、可选数量和日志均需过滤，使“牌库无目标”与“牌库有目标但主动零选”在对手侧完全不可区分。

---

## 5. 计时、断线恢复与水平扩容边界

### 5.1 计时系统解耦

回合与选择倒计时由 `apps/server` 的对战协调层调度。超时发生时，协调层向引擎注入一条明确的**系统输入**（如选择超时、总计时耗尽、裁判中止），写入操作日志并正常持久化。规则引擎内部严禁读取系统时钟，确保任意时间重演历史对局都得到一致结果。

### 5.2 断线重连与服务重启

- **玩家断线重连**：不触发引擎恢复流程，仅在鉴权后从已确认权威状态调用 `读取` 获取最新授权视图与当前待答题。
- **服务进程重启**：协调层从 PostgreSQL 载入最新完整状态快照（或检查点快照 + 已受理操作后缀），调用引擎 `恢复` 完成版本清单、结构不变量与随机游标核验；确认拥有当前写入资格后，若下一责任为 `自动继续`，再调用 `推进` 续办。
- **三类日志分离**：
  - **操作日志（Command Log）**：玩家意图、选择与系统输入，用于确定性重演。
  - **规则事件日志（Rule Event Log）**：引擎产出的权威事实与伤害明细，用于调试、触发溯源与裁定分析。
  - **表现事件日志（Presentation Event Log）**：按视角过滤后的动画与展示事件，用于客户端播放和历史录像（即使未来旧引擎退役仍可回放）。

### 5.3 从单节点到多节点的演进路径

- **第一阶段（单节点模块化单体）**：单常驻容器承载 Fastify + Socket.IO + 房间内存态，匹配队列与在线状态置入内存，状态权威落盘托管 PostgreSQL。
- **扩容阶段（按需引入 Redis）**：当单机并发房间触顶或需无停机滚动发布时，引入 Redis 承担 Socket.IO 跨节点适配器、共享匹配队列与房间归属租约，并配合 PostgreSQL 条件更新（乐观锁）阻止脑裂节点双写同一对局。若保留 HTTP 长轮询回退，负载均衡层需启用会话粘性（Sticky Sessions）。
