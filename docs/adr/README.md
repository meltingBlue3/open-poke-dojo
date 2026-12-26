# 架构决策记录（ADR）索引

本目录以轻量不可变记录保存 Open Poké Dojo 的关键架构与产品权衡。仅当决策同时满足**难以逆转、缺少背景会令人困惑、属于真实权衡**三项条件时才记录 ADR；如需推翻已有决策，请新增更高编号 ADR 并将旧记录标为 `superseded`。

| 编号                                                                      | 决策                                        | 状态       | 关键权衡                                             |
| :------------------------------------------------------------------------ | :------------------------------------------ | :--------- | :--------------------------------------------------- |
| [0001](0001-non-ranked-open-dojo-and-solo-mirror.md)                      | 取消段位与天梯排名，合并匹配并内置双边试牌  | accepted   | 纯粹练牌体验 vs 传统天梯留存                         |
| [0002](0002-typescript-monorepo-and-react-dom-over-game-engine.md)        | 全栈 TypeScript 共享引擎与 React DOM 表现层 | accepted   | 跨端规则复用与 Web 应用效率 vs Go/Rust 与游戏引擎    |
| [0003](0003-socketio-and-server-projected-views-over-colyseus.md)         | 采用 Fastify + Socket.IO 与显式视角投影     | accepted   | 隐藏信息精确控制与低耦合 vs Colyseus 自动状态同步    |
| [0004](0004-explicit-serializable-resolution-stack-and-hybrid-effects.md) | 显式可序列化结算栈与混合层级效果系统        | accepted   | 断线重启可恢复性与开发效率 vs 异步函数与通用 DSL     |
| [0005](0005-separate-card-identities-and-in-play-entity.md)               | 分离卡牌多重身份、场上对象与当前用途        | accepted   | 进化/退化/合体/变形正确性 vs 简单单层卡模型          |
| [0006](0006-snapshot-plus-action-log-on-postgresql.md)                    | PostgreSQL 快照加操作日志与先存后发提交     | superseded | 首版恢复确定性与运维简洁 vs 纯事件溯源架构           |
| [0007](0007-decoupled-offline-card-data-pipeline.md)                      | 离线卡牌清洗管线与不可变版本化内容包        | accepted   | 脏数据隔离与旧局版本锁定 vs 运行时直连源卡库         |
| [0008](0008-card-first-zero-emoji-ui-language.md)                         | 卡面优先极简界面与全站零 Emoji 纯 SVG 规范  | accepted   | 视觉辨识度与跨平台一致性 vs 快捷文字说明与系统 Emoji |
| [0009](0009-pin-approved-content-at-match-creation.md)                    | 已批准执行材料与开局绑定共用事务域          | rejected   | 旧局独立核验与原子切换所需的存储及权限成本           |
| [0010](0010-select-card-definitions-by-format.md)                         | 在赛制内绑定构筑身份与规则修订              | accepted   | 单一共享印刷目录与赛制投影 vs 单一全局规则或复制整包 |
| [0011](0011-source-only-git-and-reproducible-content-builds.md)           | 仅将内容源入库并确定性构建产物              | accepted   | Git 历史体积 vs 构建可复现性与旧局独立恢复           |
| [0012](0012-hot-state-and-verified-recovery.md)                           | 热状态快照与冷恢复核验                      | accepted   | 控制每步写入量，接受冷启动重演成本                   |
