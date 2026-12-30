---
owner: architecture
status: design-baseline
last_reviewed: 2026-12-26
---

# 技术栈与 Monorepo 规范

> 本文记录 Open Poké Dojo 已确认的技术选型、数据存储归属与 Monorepo 规划结构。选型权衡与被否决备选方案见 [ADR-0002](../adr/0002-typescript-monorepo-and-react-dom-over-game-engine.md)、[ADR-0003](../adr/0003-socketio-and-server-projected-views-over-colyseus.md) 与 [ADR-0012](../adr/0012-hot-state-and-verified-recovery.md)。

## 1. 确认技术栈

| 领域               | 选定技术                           | 职责与边界                                                         |
| :----------------- | :--------------------------------- | :----------------------------------------------------------------- |
| **前端框架**       | React + Vite + TypeScript          | 单一响应式 Web 应用，覆盖 Web 桌面端与移动端浏览器                 |
| **UI 样式**        | Tailwind CSS + CSS Modules         | 设计 Token 统一管理，复杂棋盘与卡牌布局用 CSS Modules 隔离         |
| **对战动效**       | Motion + CSS Animation             | 卡牌飞行、冲撞、翻牌、抽屉与胶囊过渡（后期可选叠加 PixiJS 特效层） |
| **客户端状态**     | Zustand                            | 对局视图、拖拽/上滑草案、UI 抽屉与装扮预览状态                     |
| **服务端数据请求** | TanStack Query                     | 卡组、图鉴、好友、战绩等 HTTP API 缓存与同步                       |
| **后端运行时**     | Node.js LTS                        | 与前端/引擎共享 TypeScript 生态                                    |
| **HTTP 服务**      | Fastify                            | 账号认证、卡组 CRUD、好友、历史战绩与房间创建                      |
| **实时通信**       | Socket.IO                          | 双人在线对战、好友约战通知、断线重连与观战广播                     |
| **对战规则引擎**   | 纯 TypeScript 独立包               | 确定性规则裁决，零框架/网络/数据库依赖                             |
| **持久化数据库**   | 托管 PostgreSQL                    | 账号、卡组、对局元信息、权威快照 JSONB、操作与事件日志             |
| **ORM**            | Drizzle ORM                        | 类型安全 SQL 查询与数据库迁移                                      |
| **数据校验**       | Zod                                | 前后端共享通信协议与 API 入参校验                                  |
| **缓存与跨节点**   | Redis（按需引入）                  | 后期多实例部署时的 Socket.IO 适配器、匹配队列与在线状态            |
| **测试框架**       | Vitest + `fast-check` + Playwright | 单测、规则引擎性质测试与双端浏览器 E2E 测试                        |
| **工程管理**       | pnpm Workspace + Turborepo         | Monorepo 包依赖管理与增量构建缓存                                  |
| **部署方式**       | Docker + 常驻容器服务              | 长连接房间常驻运行；国内玩家为主时优先同地域部署服务与托管 PG      |

---

### 服务端运行参数与就绪检查

- 以 `NODE_ENV=production` 启动时，必须设置 `CORS_ORIGIN`，填写浏览器实际访问的完整来源，例如 `https://dojo.example.test:9443`。多项以逗号隔开，不含路径、尾部斜线、凭据或通配符。即使网页、API 与 Socket.IO 同源，也应配置该公开来源。HTTP 跨域响应与 Socket.IO 握手使用同一列表；无 `Origin` 的探针及原生客户端仍可使用，业务鉴权不变。开发与测试未指定时沿用本地跨域行为。
- 服务默认监听 `127.0.0.1:3001`（可用 `HOST` / `PORT` 指定）。单机反向代理应转发 API、Socket.IO（含 WebSocket Upgrade）到回环监听地址。应用不依赖转发头判断来源、协议或客户端身份；不要直接向公网开放后端监听端口。
- `GET /api/health` 在应用数据库上执行 `SELECT 1`；就绪时响应 200 和 `{"ok":true,"driver":"pg"}`（嵌入式为 `pglite`），查询失败或两秒未完成时响应 503 和 `{"ok":false}`。响应不可缓存。并发请求共享正在执行的查询。这项检查不验证卡包内容或对局可玩性。
- 生产 HTTP 日志输出 JSON，使用服务端请求编号、方法、路由模板、状态码和耗时排查错误。5xx 记为错误，不记录原始 URL、请求或响应正文、请求头、数据库连接串或异常详情。

## 2. 数据存储归属矩阵

| 数据类别                       | 存储位置                                                                                                                       | 持久化与更新策略                                   |
| :----------------------------- | :----------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------- |
| 用户账号、训练家名片与装扮偏好 | PostgreSQL                                                                                                                     | 常规关系表事务读写                                 |
| 玩家卡组与卡表清单             | PostgreSQL                                                                                                                     | 关联构筑卡牌 ID 与印刷 ID，保存校验状态            |
| 版本化卡牌内容包               | [Git 中的 JSON](content-package-format.md)                                                                                     | 服务端启动时加载，开局冻结双方可达定义             |
| 正在进行的对局权威态           | 服务端房间内存 + PostgreSQL（[冻结开局与热状态](../explanation/architecture.md#33-冻结开局热状态与增量日志) + 操作和事件日志） | 每次有效推进**先 PG 单事务提交，再确认并推送视图** |
| 对局历史、练牌统计与复盘时间线 | PostgreSQL                                                                                                                     | 终局事务一次性写入，无段位/天梯积分字段            |
| 匹配队列、好友房状态、在线状态 | 初期服务内存；多节点时迁入 Redis                                                                                               | 临时态，不作为权威历史                             |
| 高清卡面图片资产               | 对象存储 + CDN                                                                                                                 | 静态缓存，前端按印刷 ID 引用                       |
| 上游原始卡牌数据库             | 外部只读快照（WishLab `cards.sqlite3`）                                                                                        | 仅离线管线只读消费，**线上服务严禁直连**           |

---

## 3. 规划 Monorepo 目录结构

> **当前实现状态**：Stage 0–6 已完成 `apps/{web,server}`、`packages/{engine,rules,cards,protocol,database,ui,test-utils}` 与 `tools/{card-import,rule-audit,simulator}` 的落地与本地验证。Stage 7.1 新增[离线内容包工具](../how-to/build-card-content.md)。`tools/replay-inspector` 保留为后续按需扩展目录。

```text
open-poke-dojo/
├── apps/
│   ├── web/                     # React + Vite 响应式客户端（Web + Mobile）
│   └── server/                  # Fastify + Socket.IO 对战与平台服务
│       ├── rooms/               # 单局房间串行调度与计时
│       ├── matchmaking/         # 在线匹配（标准/开放）与好友房
│       ├── sessions/            # 认证、训练家会话与连接映射
│       ├── persistence/         # PostgreSQL 快照、操作日志与幂等事务
│       └── realtime/            # Socket.IO 网关与视角广播
│
├── packages/
│   ├── engine/                  # 纯 TypeScript 确定性规则引擎（零外部 I/O）
│   │   ├── domain/              # 8 层卡牌身份与基础领域类型
│   │   ├── state/               # 权威快照、规范化登记册与派生计算
│   │   ├── commands/            # 操作意图与系统输入定义
│   │   ├── legality/            # 合法操作查询与预检
│   │   ├── lifecycle/           # 对局、回合、开局与宝可梦检查状态机
│   │   ├── resolution/          # 显式结算栈与窗口调度
│   │   ├── choices/             # 玩家选择、排序与双方密封题组
│   │   ├── effects/             # L0–L3 统一状态变更与基础效果执行
│   │   ├── targeting/           # 条件求值与目标选择器
│   │   ├── triggers/            # 触发队列与替代效果拦截
│   │   ├── modifiers/           # 动态持续规则修正器
│   │   ├── damage/              # D1–D6 伤害流水线与批量结算
│   │   ├── energy/              # 动态供能与回溯资源匹配
│   │   ├── conditions/          # 特殊状态实例与检查参数
│   │   ├── checkpoints/         # K 昏厥、H 入手前、V 16 格胜负判定
│   │   ├── usage/               # 统一使用次数与语义化期限
│   │   ├── events/              # 规则事实日志
│   │   ├── visibility/          # 四视角信息投影与临时引用轮换
│   │   ├── random/              # 受控确定性随机与投币记账
│   │   ├── replay/              # 确定性重演与首个分歧定位
│   │   └── invariants/          # I01–I32 状态守恒与合法中间态检查
│   │
│   ├── rules/                   # 基础规则集、赛制规则、17 类特殊机制与官方裁定
│   ├── cards/                   # 卡牌定义、目录投影、版本化内容包读写
│   ├── protocol/                # 前后端共享通信协议类型与 Zod Schema
│   ├── database/                # Drizzle Schema、SQL 迁移与数据访问
│   ├── ui/                      # 零 Emoji 纯 SVG 图标、卡面组件与通用 UI
│   └── test-utils/              # 对局残局构造器、四维断言器与恢复差分测试工具
│
├── tools/
│   ├── card-import/             # 离线 8 阶段卡牌资料清洗与交接
│   ├── card-content/            # 离线核对、构建、换边试跑与重演
│   ├── rule-audit/              # 核对卡牌定义、目录、构筑与待核组合
│   ├── simulator/               # 批量自动对局与随机压测
│   └── replay-inspector/        # 对局回放与伤害明细诊断工具
│
├── docs/                        # 项目文档（Diátaxis + ADR + Layer 3 规则规范）
├── scripts/check-docs.mjs       # 文档链接/锚点、零 Emoji 与基线 SHA-256 校验脚本
├── pnpm-workspace.yaml          # 已初始化
├── turbo.json                   # 已初始化
└── package.json                 # 已初始化
```

---

### Web 卡图资源配置

在 `apps/web/.env.local` 配置开发机的 `OPD_CARD_ART_DIR`，指向同时包含 `thumbs/` 和 `webp/` 的预处理目录。重启 Vite 后，开发服务器仅通过 `/card-art/{thumbs|webp}/{cn|en|ja}/{slug}.webp` 读取图片。目录路径不会写入客户端包，生产构建不复制图片。

部署时在构建环境设置 `VITE_CARD_ART_ROOT` 为公开可读的 OSS 或 CDN 根地址（可含对象前缀），保留相同的两级目录。该变量优先于旧的单目录或 `{printId}` 模板配置 `VITE_CARD_ART_BASE_URL`。两个前端变量都不能包含密钥。未配置或加载失败时显示占位卡面。

[卡图解析器](../../apps/web/src/cardImages.ts)按公开目录提供的展示编号读取图片。验证卡池可提供示意图映射，文件包直接使用印刷编号。卡组、协议和存档中的印刷编号不随示意图变化。

## 4. 开局锁定的六类版本轴

引擎清单保留以下六项版本信息。服务端另存内容摘要和[独立开局快照](../explanation/stage-7-1-content-packages.md)，恢复时逐步比对日志。

| 版本轴               | 锁定对象                 | 变更影响                     |
| :------------------- | :----------------------- | :--------------------------- |
| `engineVersion`      | 规则内核执行语义         | 旧局恢复须匹配兼容引擎语义   |
| `rulesetVersion`     | 基础流程、赛制与官方裁定 | 新裁定不溯及进行中的旧局     |
| `cardSetVersion`     | 内容包版本名             | 屏蔽线上卡池增补与勘误       |
| `rngVersion`         | 确定性随机算法与置换实现 | 保障洗牌与投币序列精确重演   |
| `stateSchemaVersion` | 权威状态快照序列化结构   | 控制快照反序列化与迁移边界   |
| `protocolVersion`    | 客户端报文与表现回放格式 | 保证历史录像与跨版本回放可读 |
