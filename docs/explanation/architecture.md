---
owner: architecture
status: design-baseline
last_reviewed: 2026-12-28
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
        LocalEngine["公开卡面与观察者视图\n构筑提示 / 试抽 / 复盘"]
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
        Builder["tools/card-content\n版本化 JSON 编译"]
        Audit["tools/rule-audit\n定义、构筑与配对检查"]
    end

    UI <-->|"HTTPS / JSON (Zod)"| HTTP
    UI <-->|"WebSocket / Socket.IO"| RT
    HTTP <--> PG
    Coord <-->|"单事务提交快照 + 日志"| PG
    RT -.->|"多实例扩容时"| Redis
    Tools -->|"按确认回执取证"| Builder
    Builder -->|"检查构建结果"| Audit
    Audit -->|"试开局"| EnginePkg
    Builder -.->|"Git 中的版本化 JSON"| ContentPkg
    PG -->|"冻结开局与操作日志"| Coord
```

[内容包与旧局恢复](stage-7-1-content-packages.md)说明两种内容来源如何共用一个协调器。双边试牌、AI 练习、好友房和在线匹配都经同一套后端接口。

双边试牌的终局指令提交成功后，HTTP 响应在确认信息之外附带 `finalView`。服务端从已提交的房间生成本次操作席位的棋盘、可见卡面和结算摘要。客户端先应用棋盘再显示结果，无须为这一步重新读取并验证整局日志。普通指令与旧服务端响应仍可按需读取棋盘，重连和复盘沿用完整校验。

纯 TypeScript 引擎供服务端裁决和离线模拟。浏览器只需要公开目录、观察者视图和合法操作，可用公开事实进行构筑提示和试抽。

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

| 机制                                      | 职责                                                                        | 防范的故障                                           |
| :---------------------------------------- | :-------------------------------------------------------------------------- | :--------------------------------------------------- |
| **服务端权威（Server Authority）**        | 客户端仅发送 `Command` 意图；随机结果、伤害与可见性全由服务端决定           | 篡改伤害、透视手牌/牌库、伪造硬币结果                |
| **单局串行队列（Per-Room Serial Queue）** | 同一对局同一时刻只允许处理一条输入或系统续办                                | 并发操作竞态修改同一局状态                           |
| **操作幂等（`commandId`）**               | 按对局、席位和 `commandId` 去重，同号同意图重试仅返回重试状态与当前授权视图 | Socket.IO 断线重传导致的重复出牌或重复扣费           |
| **乐观状态版本与题组代次**                | 区分内部提交号、题目有效代次与个人视图序号                                  | 基于过期局面执行操作，或借版本号跳变窥探对手密封作答 |
| **先持久化后确认（Persist-Before-Ack）**  | 候选状态经 PostgreSQL 单事务提交成功后，才更新内存权威状态并广播视图        | 向客户端确认成功后进程崩溃导致操作蒸发               |

### 3.1 一次有效操作的完整提交时序

```mermaid
sequenceDiagram
    participant C as 客户端 (Player A)
    participant S as 对战协调 (apps/server)
    participant E as 规则引擎 (packages/engine)
    participant DB as PostgreSQL

    C->>S: 提交 commandId、payload 与 actionToken 或 expectedPromptGeneration
    S->>S: 验证身份和席位，进入单局串行队列
    S->>DB: 查询已受理命令，检查重试与意图冲突
    S->>E: 推进冻结上下文和热状态 v105，传入本步输入与房间缓存
    E-->>S: 返回通过热校验的候选增量 v106，含四个视角
    S->>DB: 按写入权与版本 105 更新快照，同一事务追加输入、回执和事件
    alt 事务提交成功
        DB-->>S: Commit OK
        S->>S: 接纳 v106，分别追加各视角的可见事件
        S-->>C: 确认受理，仅推送 Player A 有权查看的内容
        S->>S: 使用已提交缓存向另一席位和观众分发各自视图
    else 事务失败或版本冲突
        DB-->>S: Rollback
        S->>S: 丢弃候选增量，撤下过期房间
        S-->>C: 返回错误或刷新指令
    end
```

### 3.2 版本号分离与密封选择

普通行动携带协调器签发的 `actionToken`。服务端核对对局、席位与视图序号后才解析内部提交号。回答题目携带 `expectedPromptGeneration`。密封布阵或猜拳时，一方提交会推进数据库版本，另一方的题目仍有效，且看不到这次私有变化。

1. **内部提交位置（Commit Version）**：服务端持久化条件更新与顺序恢复依据，不直接用于推算对手私有行为。
2. **题目有效代次（Prompt Generation）**：绑定唯一开放题组；第一方密封提交后，该代次对第二方保持有效，直到双方齐答或换轮（如猜拳平手进入新一轮）。
3. **个人视图序号（Observer View Sequence）**：各观察者独立递增，仅随该观察者有权感知的变化推进。
4. **操作编号（`commandId`）**：客户端生成的幂等键，仅防止重复受理；重试命中旧请求时，**只返回该观察者当前仍获准查看的内容**（防止借旧请求重新读取已失效的牌库检索权限）。

### 3.3 冻结开局、热状态与增量日志

[ADR-0012](../adr/0012-hot-state-and-verified-recovery.md) 规定了写入与恢复的取舍。下表区分[引擎状态](../../packages/engine/src/state/model.ts)、数据库和[房间缓存](../../apps/server/src/rooms/engine-session.ts)的职责。

| 生命周期     | 持有的材料                                                                                               | 存储与访问                                                                                                                                                |
| ------------ | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 每局一次     | `EngineContext` 含可达印刷与定义、规则、两席卡表、初始随机源、120 个实体的登记册、版本清单和不可变行为集 | `opening_snapshot` 保存私有开局配置、卡面、计时配置和校验材料，`version_manifest` 单列。恢复时重建登记册并显式注入行为集                                  |
| 每次提交覆盖 | `MatchHotState` 含当前场面、结算栈、待答题组、随机游标与生成器续算状态、计数器、事件位置和历史摘要       | `matches.state_snapshot` 只保存这份热状态。宿主计时、写入权和提交号另列                                                                                   |
| 每步追加     | `TransitionDelta` 提供新热状态、本步规则事件、随机记录、投币与猜拳信息、回执及四个视角的投影             | `match_commands` 保存输入和含随机记录的回执，`match_rule_events` 保存规则事实，`match_presentation_events` 只保存公开表现事件。开局随机过程从冻结材料复现 |
| 房间存活期间 | 按席位和命令号查找回执，按 A、B、观众、公开回放分别累计可见事件、对应回合、重抽和猜拳结果                | 成功提交后才合并增量。封装响应与广播复用投影。查看卡牌等私有事件只进入获准席位的缓存                                                                      |

`openMatch(config, behaviors)` 创建冻结上下文和首个候选局面。`advanceMatch(context, state, input, cache)` 只接收当前热状态、输入和只读使用的视图及回执缓存。四个视角各投影一次。规则执行无需从历史日志向后搜索，公开回放也不能作为玩家私有历史的恢复来源。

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

协调器管理计时。总计时耗尽或玩家认输时，宿主在最后一个规则提交之后单独提交终局输入、计时与结果。引擎不读取系统时钟。密封题组共用打开时的显示计时，避免通过计时变化推断另一方的选择。

### 5.2 断线重连与服务重启

热房间重连时，协调器鉴权后从已提交缓存返回最新个人视图与待答题。

冷启动时，[协调器](../../apps/server/src/rooms/coordinator.ts)的 `recoverAllActive` 先按仓储限定的活跃对局 ID 批量读取版本清单。[`isCompatibleVersionManifest`](../../apps/server/src/rooms/recovery.ts) 核对状态 Schema、引擎、规则集和协议版本。任一不匹配就跳过该局，只记录一条含状态 Schema 版本的脱敏警告。该局不入队、不申领写入权，数据库记录保留给兼容版本继续恢复。其他对局照常处理。

M7.21 新增分席招式执行记录和弃顶复制的待决状态，故[引擎版本](../../packages/engine/src/domain/identity.ts)升至 `0.6.0`。即使同为 v5 快照，`0.5.0` 和 `0.4.0-stage4` 的对局也由兼容旧实现继续处理。部署时应先让旧实例完成存量对局或保留旧实例用于恢复。

通过预检的对局与显式调用 `recoverMatch(id)` 的单局均沿用[完整恢复核验](../../apps/server/src/rooms/recovery.ts)。显式恢复不经过启动预检，取得写入权后遇到不支持的快照仍暂停并记录 `invalid_snapshot`。

1. 核对独立开局材料、版本清单与计时范围，按原配置和相同的规则实现重新开局。
2. 逐条推进已受理的输入，重建四个视角、随机记录和命令索引。核对回执、规则事件的提交位置与顺序、公开表现事件和完整审计不变量。
3. 单独核对宿主终局、计时与胜负，比较最新热状态、结算摘要和公开卡面。材料不兼容或不一致时拒绝读取，有写入权的协调器暂停进行中的对局并保留证据。
4. 复核写入权和提交号后接管，按下一责任决定是否自动续办。恢复耗时随历史长度增加。

### 5.3 从单节点到多节点的演进路径

- 好友房入座在卡组校验结束后再确认该连接与加入意图仍有效。开局失败会撤销准备并广播新快照。匹配队列在每个赛制内串行，不同赛制可独立推进；同一用户的世代与配对预留仍跨赛制共享。
- **第一阶段（单节点模块化单体）**：单常驻容器承载 Fastify + Socket.IO + 房间内存态，匹配队列与在线状态置入内存，状态权威落盘托管 PostgreSQL。
- **扩容阶段（按需引入 Redis）**：当单机并发房间触顶或需无停机滚动发布时，引入 Redis 承担 Socket.IO 跨节点适配器、共享匹配队列与房间归属租约，并配合 PostgreSQL 条件更新（乐观锁）阻止脑裂节点双写同一对局。若保留 HTTP 长轮询回退，负载均衡层需启用会话粘性（Sticky Sessions）。
