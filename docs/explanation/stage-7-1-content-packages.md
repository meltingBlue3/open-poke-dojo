---
owner: architecture
status: proposed
last_reviewed: 2026-12-21
---

# Stage 7.1 · 正式卡牌内容包工程方案

**先让同一份已核准内容贯穿构筑、开局和旧局恢复，再批量扩充卡池。** 本文以 `a2d6b27` 为设计基线。第一批隔离旧验证卡池，实现按回执取证、离线冻结、候选复读和三张样本的引擎验证。第二批加入独立执行、证据复验与双边准入。实际命令见[操作指南](../how-to/build-card-content.md#independent)，已验证的分支见[第一批](../reference/content-package-acceptance.md#batch-one)与[第二批](../reference/content-package-acceptance.md#batch-two)记录。第三批实现[隔离发布](../how-to/rehearse-card-releases.md)，见[第三批记录](../reference/content-package-acceptance.md#batch-three)。第四批已在[隔离协调器](../reference/content-package-runtime.md#batch-four)中绑定开局并复验旧局。第五批已接通[演练版协议与双端客户端](../reference/content-package-runtime.md#batch-five)。第六批增加[只读历史复核](../reference/content-package-runtime.md#batch-six)。正式入口仍关闭。

| 读者要解决的问题                   | 依据与交付                                                             |
| ---------------------------------- | ---------------------------------------------------------------------- |
| 一条来源怎样变成允许执行的步骤     | [编制输入、三份清单与摘要格式](../reference/content-package-format.md) |
| 谁能开局、何时锁定、撤回如何处理   | [发布、开局与恢复契约](../reference/content-package-runtime.md)        |
| 怎样分工，什么证据允许进入下一阶段 | [实施顺序与验收矩阵](../reference/content-package-acceptance.md)       |
| 为什么要在数据库保留原执行材料     | [ADR 0009 提案](../adr/0009-pin-approved-content-at-match-creation.md) |

<a id="scope"></a>

## 1. 必须回答的三个问题

以一名玩家在检索期间掉线为例。玩家已弃两张牌，服务端已经提交选择题，消息尚未抵达。此时新版生效。为了正确恢复，必须分别回答以下问题。

1. **资料可信到哪里。** [13 的交接](../specs/battle-rules/13-pipeline-acceptance.md#handoff)能证明某次批次完整，印刷、原槽、原值和校正可追溯。它允许开始编制。
2. **当时允许什么。** [12 的批准](../specs/battle-rules/12-package-release.md#release)把一份确定的执行清单连同适用条件、必要依赖、排除关系和独立验证结果绑定。它允许在指定范围内申请新局。
3. **这场对局已经发生什么。** [11 的开局和恢复](../specs/battle-rules/11-commit-recovery.md#restore)要求按原绑定找回初始材料、已付费用、原题和下一步权限。玩家拿回仍有效的选择，不再支付。对手和观众看不到检索候选。

因此，资料回退、取消新局资格、暂停某一旧局是三种独立操作。任一操作都不能改写另外两类历史。

### 1.1 范围和完成口径

- 首版以单个来源命名空间、一份完整确认资料批次、一个地区和语言、一个赛制、明确的模式集合为一次编制目标。全量核对原批次，可从中选出有完整依据的印刷子集。对混合批次、缺失依赖或未能解释的规则组合拒绝准入。
- 先借助 `881`、`209`、`1` 验证逐槽编制、检索等待、六回合单局和重启恢复，再增加多槽、附着、改写和对手来源的反例。这些编号不代表当前赛制资格。两套完整真实卡组交给 Stage 7.2。
- 工程验收可以在隔离环境用同一套程序验证正式流程及其拒绝分支。真实资料不足时分别报告“工程路径已验证”和“正式准入受阻”。没有正式依据时不开放正式匹配。
- 保留已有本地练习和自动测试。正式环境禁止导入验证包、自动选择样本卡组或从旧展示映射推导规则。暂不增加在线规则编辑器、独立发布服务或运行时脚本解释环境。

<a id="baseline"></a>

## 2. 设计基线与迁移目标

| 位置                                                                                                             | 已有行为与可复用部分                                                                                                       | 7.1 必须补齐                                                                             |
| ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| [批次交接](../../tools/card-import/src/handoff.ts)与[材料读取](../../tools/card-import/src/artifacts.ts)         | `AtomicHandoffStore` 记录确认、重试与回退。`openReadHandle` 只返回部分材料。`lockMatchToCurrentBatch` 是持久化隔离测试     | 增加指定确认号的只读交接导出，带齐原槽片段与校正证据。正式对局锁定 12 的批准内容         |
| [内容契约](../../packages/cards/src/schemas.ts)                                                                  | 13 的交接 Schema 已有七关。12 只有 `ContentPackageHeaderSchema` 及摘要性类型                                               | 固定三份清单、跨文件引用、验证结果和适用范围。不能用成功解析包头代替批准                 |
| [验证卡池](../../packages/cards/src/catalog.ts)与[预置卡组](../../packages/cards/src/verification/decks.ts)      | `local-stage4-v1` 从样本定义生成图鉴和手工赛制集合。共有 42 个印刷编号、42 个名称，4 套牌使用 34 个编号                    | 把验证定义、预置卡组和示意图映射移到显式验证入口。正式图鉴从批准的公开材料生成           |
| [定义查询](../../packages/engine/src/domain/content.ts)与[构筑诊断](../../packages/rules/src/index.ts)           | `prints[printId].gameplayId` 查 `definitions[gameplayId]`。同名计数依赖 `d.name`。`unresolvedGroup` 只检验定义集合包含关系 | 构筑归并、限制组、槽修订和可达组合分别验证。保持一个环境内每个构筑身份只有一个生效定义   |
| [静态审计](../../tools/rule-audit/src/index.ts)                                                                  | `auditContentBundle` 校验目录、费用和部分定义，试开预置牌对局                                                              | 保留结构检查，追加独立的来源、执行、恢复、组合和发布证据。能创建候选局只证明开局路径可用 |
| [状态指纹](../../packages/engine/src/state/evidence.ts)与[初始状态](../../packages/engine/src/effects/mutate.ts) | `contentDigest` 是两个 32 位值拼成的比较指纹，`initial` 复制整个配置，`cardSetVersion` 取内容版本串                        | 引入单独的 SHA-256 候选身份和开局绑定。只复制双方可达定义，历史比较指纹保留旧语义        |
| [协调层](../../apps/server/src/rooms/coordinator.ts)与[建局事务](../../packages/database/src/matchRepository.ts) | 先用固定卡池生成开局，再以 `creationKey` 去重。冲突时仅比较两席和模式                                                      | 先查受理，再判定完整意图和资格。在同一事务内核对版本代次并固定开局材料                   |
| [恢复入口](../../apps/server/src/rooms/recovery.ts)与[重演](../../packages/engine/src/replay/verify.ts)          | 普通局把 `snap.config` 传给 `restoreMatch`，超时或投降分支用其重演。已有事件和回执逐项核对                                 | 独立取回获准版本与初始输入，重建受信配置。两条分支都不能靠快照自证                       |

**迁移中最容易误判的样本。** [验证定义](../../packages/cards/src/verification.ts)中的 `9001`、`9002` 是博士的研究和宝可梦交替。[09 原始索引](../specs/battle-rules/data/09-rule-coverage.json)同号却是玛瓜和亚洛。[展示映射](../../apps/web/src/cardImages.ts)用 `4158` 为 `30021` 提供图片，后者的[验证定义](../../packages/cards/src/stage3.ts)增加 50 HP，前者的 `T0534` 整理正文增加 30 HP。迁移时保留旧样本，禁止同号替换、按图片反推身份或静默修改已存牌组。

<a id="modules"></a>

## 3. 工程划分与依赖

沿用模块化单体。新增一个离线工作包 `tools/card-content`。打包和发布是该工具的不同命令职责，不能让运行中的服务端依赖工具包。

```mermaid
flowchart LR
    subgraph Offline["离线编制与独立验证"]
        I["card-import 记录已确认批次"] -->|指定回执| B["card-content 编制与冻结"]
        U["人工判据及独立预期"] --> B
        B --> X["只读候选"]
        X --> Q["rule-audit 与实际引擎验收"]
        Q --> E["验证与发布清单"]
        X --> G["发布适配器"]
        E --> G
    end
    G -->|核准后登记及切换| P[("PostgreSQL")]
    P -->|新局按范围，旧局按绑定| H["对战协调"]
    H --> V["cards 核验材料与 rules 判定准入"]
    V -->|固定本局配置| K["纯 TS 引擎"]
    K -->|候选状态及事实| H
    H -->|首份快照和绑定同事务| P
    H -->|按角色投影| W["协议与客户端"]
```

箭头表示数据传递。编译期依赖仍以 [架构说明](architecture.md) 为准。`engine` 只认识本身的通用契约。对内保留五项操作 [开局、推进、读取、恢复、核对重演](../specs/battle-rules/11-engine-interfaces.md#surface)。内容编制和发布均不占用第六个玩家入口。

| 责任位置                                                     | 拟提供的最小接口                                                 | 负责的决定与限制                                                                                 |
| ------------------------------------------------------------ | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `tools/card-import`                                          | `readConfirmedSource`                                            | 仅接收明确回执定位，给离线工具一份已核对的指定批次及证据流。隐藏 SQLite 和文件布局               |
| `tools/card-content`                                         | `freezeCandidate`、`stageRelease`                                | 组装底稿、核查入参、展开并冻结。发布适配器重查待入库字节及证据，操作员权限与编制权限隔离         |
| `packages/cards`                                             | `parseCandidate`、`materializeBundle`、`projectCatalog`          | 严格解码内容、索引映射、导出给引擎的本局材料和可公开图鉴。纯计算，文件、哈希计算和数据库交给宿主 |
| `packages/rules`                                             | `assessDeck`、`assessPair`                                       | 构筑限制、适用性、支持度、双方可达关系。按调用者传入的只读事实工作，不读取全局卡池               |
| `packages/engine`                                            | `createMatch` 等五项及通用定义约束                               | 复查实际映射与可执行能力，负责全部规则演算。约束由同一实现供规则校验和开局复用                   |
| `tools/rule-audit`、`packages/test-utils`、`tools/simulator` | `verifyCandidate` 及独立运行记录                                 | 走同一装载和引擎路径。自动模拟补充覆盖，独立预期来自规范、核定卡文和手算                         |
| `packages/database`                                          | `importRelease`、`switchRelease`、`commitOpening`、`readBinding` | 追加不可变记录、校验前驱、切换及单局原子写入。只实现存储约束，不裁定卡文                         |
| `apps/server`                                                | `resolveForNewMatch`、`restoreBoundMatch`                        | 组装受信环境，按精确身份取回，鉴权、幂等、缓存、单写和先存后发                                   |
| `packages/protocol`、`apps/web`                              | 目录引用、卡组来源、本人诊断及既有对战视图                       | 在线只消费授权投影。本地练习使用显式选择的独立环境，不能向线上转交其绑定                         |

表中列出目标接口。已实现的离线接口见[格式与编制](../reference/content-package-format.md)及[双边准入](../reference/content-package-runtime.md#offline-admission)。`cards` 与 `rules` 通过 `engine` 的通用数据类型交换事实，宿主完成编排。`database` 保持现有的协议和状态类型依赖。离线工作包可调用 13 的专用导出、纯包和审计工具，线上构建不得经再导出间接引入 `node:sqlite` 或样本实现。

### 3.1 拆除全局单例的顺序

1. 在 `packages/cards` 把纯卡组编码、目录类型、内容核验与具体样本拆开。根入口只导出通用内容。先把依赖样本的测试和本地演示改用显式 `/verification` 子路径，再移除根入口的样本再导出。检查 [协议卡组](../../packages/protocol/src/deck.ts) 导入 `validDraft` 时不会顺带初始化样本。
2. [平台持久化](../../apps/server/src/persistence/platform.ts)、[HTTP](../../apps/server/src/http/routes.ts)、[Socket](../../apps/server/src/realtime/socket.ts)、[机器人](../../tools/simulator/src/ai.ts) 与 [本地引擎](../../apps/web/src/engine/localMatch.ts) 分别注入对应版本的目录和合法性判据。机器人只能看到所属座位视图与可公开规则。
3. [客户端存储](../../apps/web/src/services/dojoStore.ts) 的初始卡组、导入、构筑、试抽、历史和单卡查看均带目录范围。对战中从本局展示版本取卡面。构筑器可以提示新版，绝不覆盖旧局。正式构建对样本入口和 `local-stage4-v1` 做依赖图检查。

<a id="walkthrough"></a>

## 4. 用一条检索走完整条链

| 时点     | 负责模块         | 必须看到的事实                                                                                                                             |
| -------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 指定批次 | 13 只读导出      | `881` 的训练家正文落在 `T0297.2`。同名的 `T0297.5` 及其尾引号独立保留                                                                      |
| 冻结     | 编制与审计       | 原文、弃两张的真实支付、本人私有检索、选择零或一、选中展示、加入手牌、重洗和离开使用中分别有去向                                           |
| 运行验收 | 验证者           | 有目标选零与无目标选零对其他视角不可区分。缺少两张可支付手牌时无法宣告。见[手算依据](../specs/battle-rules/12-definition-examples.md#ball) |
| 开局     | 对战协调         | 检查两副原始卡表与批准范围后，以候选 C1 和批准 R1 建立绑定。未提交前不下发起手                                                             |
| 等待     | 规则引擎及持久化 | 甲付费后手牌 2、牌库 20、新增弃牌 2、使用中 1、其余 35。原题与已付凭据一起提交                                                             |
| 换版     | 发布责任人       | 新局可选 C2。甲的对局仍按 C1 的稳定槽、步骤和原权限继续                                                                                    |
| 恢复     | 对战协调         | 重新核验原包和输入，恢复原题与当前授权。选一后手牌 3、牌库 19、新增弃牌 3、使用中 0、其余 35。重试不重付、不重复重洗                       |
| 缺包     | 历史读取         | 停止该局续算，保留可信进度和计时依据。只读已核实、可见的历史。补回原件后复核，不能用 C2 补洞                                               |

此例是验收设计。必须先具备真实赛制、同卡认定及当前生效依据，才能把任何示例印刷列入正式候选。

## 5. 首个实现切片

[验收矩阵](../reference/content-package-acceptance.md#delivery)的前三步已用隔离批次串起 `881`、`209`、`1` 的来源、执行和手算。第四步已核验样本及合成限制。第五步已在隔离环境验证登记、批准、选版与撤回。第六步的[第四批记录](../reference/content-package-acceptance.md#batch-four)区分隔离对局和仍待验证的线上入口。第七步先按[双边试牌](../reference/content-package-acceptance.md#batch-five)的演练范围验证客户端。第八步的[发布演练](../reference/content-package-acceptance.md#batch-six)沿用上述范围。

交付时分别列出已走通的代码路径、通过独立验收的内容范围、已实际启用的新局范围。三项可以不同。

<a id="engineering"></a>

## 6. 实现时按哪些目录拆分

下表是拟议文件归属。首版让每个操作有一个负责模块，外部调用方通过工作包公开入口访问。内部文件不作为跨包接口。

| 拟议位置                                             | 内容                                                             | 同步替换的调用点                                                                             |
| ---------------------------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `tools/card-import/src/confirmed-source.ts`          | 复用文件核验、快照与片段重建，导出窄的只读接口                   | 由该工作包公开导出。禁止上层直接查询交接表或导入内部路径                                     |
| `tools/card-content/src/authoring/`                  | 接收指定批次、底稿核对、身份登记、外部线索导入、生成退回单       | 不再从图鉴反推规则定义                                                                       |
| `tools/card-content/src/build/`                      | 模板展开、依赖及影响分析、候选封装、确定性重建和诊断             | 编译目标由引擎显式版本化。产物只读，打包时不加载执行脚本                                     |
| `tools/card-content/src/release/`                    | 验证计划对账、受信导入、批准与切换适配器                         | 命令侧持有操作权限，线上公开路由不提供发布入口                                               |
| `packages/cards/src/package/` 与 `verification/`     | 前者提供纯解析、位置表、目录投影和本局装配，后者承接已有测试资产 | `catalog.ts / stage3.ts / verification.ts / decks.ts` 分离通用能力与具体内容                 |
| `packages/rules/src/admission/`                      | 单副卡表诊断、两席可取得行为和限制组核对                         | `validateDeckForFormat` 调用同一规则。与引擎共用能够表达的构筑条件，不保留两套冲突的张数规则 |
| `packages/engine/src/domain/` 与 `resolution/`       | 通用约束、能力版本、稳定步骤定位与可信绑定检查                   | `validateDeck`、`lookup`、`ResolutionFrame`、`manifest` 与重演比较同步扩展                   |
| `packages/database/src/` 与 `drizzle/`               | 发布记录、原件读取、创建预留、开局事务和绑定检索                 | `schema.ts / migrate.ts / client.ts / matchRepository.ts` 同步演进                           |
| `apps/server/src/content/`                           | 按范围选版、核准材料缓存、历史精确读取与公开目录                 | 平台、匹配、协调、恢复、定时和 AI 共用同一选择结果                                           |
| `packages/protocol/src/` 与 `apps/web/src/services/` | 版本化卡组、目录引用、受众诊断、旧数据隔离                       | 构筑、图鉴、旧分享码、观战、试牌和结果页同步验收                                             |

### 6.1 首版离线操作面

[命令行入口](../../tools/card-content/src/cli.ts)支持 `inspect-source`、`freeze`、`check`、`verify`、`check-evidence` 和 `assess-pair`。[发布命令](../how-to/rehearse-card-releases.md)另含签名、登记、批准、拒绝、切换、停止、撤回与回执查证。[历史复核](../how-to/rehearse-card-releases.md#audit)提供 `compare`、`impact` 和 `explain-match`。工具只收明确的输入与输出位置，不从当前工作目录暗选最新批次。默认检查与正式登记使用不同的操作权限。

| 操作                       | 必需输入                                     | 成功输出与失败约束                                                                       |
| -------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `inspect-source`           | 确认批次、预期清单摘要、印刷范围             | 原值与原槽定位、受限项及分母。无写入                                                     |
| `freeze`                   | 已验来源、底稿、规则环境、版本、前驱与计划   | 生成新的只读候选目录。中断保留隔离诊断，正式读入口不变                                   |
| `check`                    | 已冻结的候选目录                             | 复核四个文件的字节、来源与执行对应、计划和摘要。不会签发批准                             |
| `compare`                  | 两份冻结候选及各自的摘要                     | 对照来源、文字、规则、许可、计划、组合与兼容条件，给出重验范围。旧局引用由 `impact` 另查 |
| `verify`                   | 候选摘要、计划、独立预期、执行环境           | 按分支追加报告、证据指纹和首个分歧。不能批准                                             |
| `check-evidence`           | 候选与证据目录、两份独立摘要                 | 复验计划并核对报告及各附件。不能覆盖原件                                                 |
| `assess-pair`              | 同上，另加两席卡表与适用环境                 | 先复验再判定。标准输出只给通用判定，私有目录保存路径和诊断                               |
| `register`                 | 完整候选、报告、归档凭据、登记身份           | 记录不可变材料。重试比对同号字节，不能切换                                               |
| `approve`                  | 受信身份、候选和报告摘要、范围与依据         | 追加决定与授权状态。操作失败时不移动指针                                                 |
| `activate / stop / revoke` | 操作号、目标范围、预期前驱、代次、决定和理由 | 原子切换或关闭并返回事件与新代次。回退通过重新选择有效决定完成                           |
| `impact`                   | 演练库身份、候选摘要与历史复核角色           | 列出批准、预留、绑定对局、归档与程序版本，说明阻止清理的原因                             |
| `explain-match`            | 获授权的历史对局定位与查看角色               | 受限地追到绑定、候选、定义修订与原槽。不能输出另一席私有详情或触发重算写回               |

命令提供固定版本的结构化结果。双边判断的摘要、路径和明细只写入受限目录。输出到文件时先完成隔离写入，按待登记的确切字节复读核对。不要根据进程退出或目录存在直接推断确认成功。
