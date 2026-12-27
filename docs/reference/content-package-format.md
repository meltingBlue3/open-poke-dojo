---
owner: card-data
status: active
last_reviewed: 2026-12-28
---

# 内容包 JSON 格式

[最小编制示例](../../tools/card-content/examples/starter.json)与[操作指南](../how-to/build-card-content.md)使用[编制模型](../../tools/card-content/src/membership-schema.ts)，经资格与定义复核生成下列[运行包结构](../../packages/cards/src/package/profile.ts)。一个包可以包含多个赛制，但不能不选赛制就查询印刷的生效卡文。

| 运行包字段    | 含义                                                                                                                               |
| :------------ | :--------------------------------------------------------------------------------------------------------------------------------- |
| `version`     | 内容版本；保留 `verification` 给开发卡池。                                                                                         |
| `prints[]`    | 每个实体印刷只登记一次：`printId`、归属的 `gameplayId`、可选系列、商品别名、收录编号、配色和原印刷文字。登记本身不允许使用该印刷。 |
| `revisions[]` | 每项持有一个完整 `definition`，其 `definitionId` 全包唯一，`gameplayId` 标识归属。不同赛制可以选择同一构筑卡牌的不同定义。         |
| `formats[]`   | 每项含唯一 `id`（`standard`、`expanded` 或 `era-*`）、名称，以及下面列出的明确选择；格式顺序是展示顺序。                           |
| `presets[]`   | 每套有 `id`、名称、配色、指定赛制与有序 `cards: [{printId, count}]`。允许没有预组。                                                |

卡牌定义及特性可用 `staticModifiers`（1 至 16 项）。招式的 `damageExpr` 表示加在印刷伤害上的增量。表达式与卡牌谓词最多嵌套 8 层。

卡牌定义、特性槽与招式槽的 `script` 使用 [`ScriptRef`](../explanation/battle-engine.md#m716)，可写字符串 ID 或严格对象 `{ id, params? }`。效果序列中的 `{ kind: "behavior", id, params? }` 采用相同的 [ID 和参数约束](../../packages/cards/src/package/schema-primitives.ts)。正式内容禁用 `verify.*`。参数最多 16 个键，值限 160 字以内的字符串、布尔值和有限数值。发行包沿用规范 JSON 的安全整数限制。静态编包检查结构，执行前由宿主检查脚本注册与参数语义。公开卡面中的特性摘要 `behavior` 仅保留 ID。

## 每个赛制选择什么

- `playablePrintIds` 是**该练习环境已支持的印刷**；`effectiveDefinitions` 指定其中每个构筑身份对应哪个定义。两份清单在产物内显式保存，作为解析索引。编制时只指定经过复核的定义和政策，不手填可玩印刷编号。运行包中缺项、重复、悬空、归属不符或多余绑定会导致加载失败。不会从卡名、印刷时间、上一个赛制或最新定义推断结果。
- `unresolvedCombinations` 使用本赛制已选择的定义 ID。双边卡表并集同时出现整组定义时拒绝开局；单个 ID 可隔离一张卡。一个赛制的待核记录不会误伤另一个修订。
- `toolsAreItems: true` 表示道具也视作物品；可选的 `firstTurn: {attack, supporter}` 独立描述先手在全局第一个回合能否攻击和使用支援者，省略时两项均为否。卡牌自身首回合攻击例外仍有效。两者都随本局的规则一起冻结。
- `shortName`、`eraId`、`startsOn`、`legalMarks` 为可选元数据。它们不会自动证明实体卡在历史比赛合法。正式赛事资格由[离线政策及证据](../how-to/check-format-eligibility.md#compile-memberships)决定，不能用这些展示字段替代。

## 文案与执行一致性

按赛制选出定义后，目录投影生成基础属性、攻击数值、特性槽与起手资格。`revision.face` 是该修订的完整展示文字（`text`、`slotText`）；若给出，未填的键不会从旧印刷补回。一个构筑身份存在多个修订时，每个修订都必须明确提供 `face`，无额外文字可写 `{}`。单一修订无覆写时使用原印刷文字。原图可能与生效卡文不同。

加载时校验全包一次。每个赛制构建轻量的印刷成员与绑定索引；相同修订在内存中共享。图鉴[按页搜索元数据，按印刷编号请求有效卡面](../explanation/stage-7-1-content-packages.md#公开目录的缓存与选择)，不在启动时投影全部赛制的详细卡面。对局快照仍只保存实际用到的印刷。

[规则字段检查](../../packages/cards/src/package/definition.ts)校验槽位、强制费用和效果最大展开量。构筑同名上限仍按生效名称计数：同名但不同 `gameplayId` 的卡也可能共享上限。引擎运行时只持有所选赛制、双方实际用到的印刷和该赛制选定的定义；对局不查询全包中的其他修订。

## 产物与顺序

编译器写出 `schemaVersion: 3`。读取器先核验原始规范字节与摘要，再将 V2 历史包的伤害、静态修正和训练家卡末尾的默认弃置[转换为 V3](../../packages/cards/src/package/legacy-v2.ts)，按现行结构校验并保留原摘要。新定义用 `damageExpr` 和 `staticModifiers`，训练家卡在根结算帧结束时自动离开结算暂存区。未知或不等价的旧指令会被拒绝。

编译器按印刷 ID、定义 ID、赛制内可玩印刷 ID 和绑定的构筑 ID 对无序清单排序。赛制、预组、卡表、槽和效果顺序仍保留。摘要为移除 `sha256` 后整个文档的 SHA-256，包含版本与赛制绑定；采用[规范 UTF-8 JSON](../../packages/cards/src/package/codec.ts)。勿手工格式化产物。
