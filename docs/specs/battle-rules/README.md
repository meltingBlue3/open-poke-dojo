# 卡牌对战系统 · 规则资料整理（battle-rules）

> 返回：[Open Poké Dojo 文档首页](../../../README.md) · [统一规范索引](spec.md)
> 上游只读数据源快照：WishLab `server/data/cards.sqlite3` → `cards` 表（21,696 行 / 2,736 个去重 `name`）。
> 本目录为 Layer 3 细粒度规则与数据规范归档；`00–05`、原始裁定证据索引及 `data/*.json` / `*.zip` 保持原 SHA-256 基线逐字节完整。

这是一套为卡牌对战系统准备的规则数据底稿：**规则盒、带效果招式、特性、训练家卡、能量卡** 五个专题，各自有可读的 Markdown 报告 + 可编程的全量 JSON。

## 对战引擎设计

当前为 **1.2 设计稿**。从[规范入口与验收索引](spec.md)按本轮十二组 P1 或上轮八组 P0 查找对应条目，或直接阅读 [06 对战流程与结算时机](06-battle-timing.md)、[07 卡牌效果描述与执行](07-effect-spec.md)和[08 对战领域模型与状态](08-battle-state.md)。规则出处见[原裁定证据索引](裁定证据索引.md)、[1.1 八组裁定旁证](1.1-裁定旁证.md)和[1.2 十二组裁定旁证](1.2-裁定旁证.md)。

[09 卡牌规则覆盖与架构反向验证](09-rule-coverage.md)以[1.0 原文归档](data/09-spec-baseline-1.0.zip)为评审基线。上轮文本见[1.1 归档](data/09-spec-baseline-1.1.zip)。1.2 的修订与待核范围查[当前索引](spec.md)。[工作簿](data/09-卡牌规则覆盖矩阵.xlsx)可按印刷编号、卡名、规则能力或缺口筛选，另有[反例及验收附篇](09-architecture-review.md)和[完整数据](data/09-rule-coverage.json)。评审分流只说明设计依据与待核事项，不能据此认定整卡已经可用。

[10 测试与验证体系](10-test-design.md)按 1.2 设计了[120 条场景的分支与断言](10-case-catalog.md)、[状态不变量与故障验证](10-state-checks.md)、[矩阵到测试的映射](10-card-coverage.md)和[手算样例与完整单局](10-verification-examples.md)。这些材料供后续实现和验收，尚无引擎运行结果。

[11 对战规则引擎核心接口与模块边界规范](11-engine-interfaces.md)规定单局规则的五项核心操作。四份附篇分别说明[调用方与可见结果](11-caller-contracts.md)、[规则模块之间的接口](11-resolution-modules.md)、[提交、恢复与重演](11-commit-recovery.md)以及[场景走读与接口验收](11-contract-review.md)。当前只确定业务行为和责任，未编写引擎或协议代码。

[12 卡牌内容包与规则定义编制规范](12-card-content.md)从印刷资料讲到开局绑定。按任务查[原始资料与身份](12-source-identity.md)、[效果分段和规则定义](12-rule-authoring.md)、[模板、能力与标签](12-pattern-catalog.md)、[组合依赖和准入条件](12-combination-review.md)、[检查、发布与旧局](12-package-release.md)及[十二组编制实例](12-definition-examples.md)。本轮另列[基础字段复核项](12-source-identity.md#extra)，保留 09 原统计，未生成实际内容包。

[13 卡牌数据管线与自动化清洗规范](13-card-pipeline.md)说明原始记录怎样变成第 12 份所需的编制资料。可查[输入与快照](13-source-snapshot.md)、[字段清洗](13-cleaning-rules.md)、[训练家分句](13-trainer-text.md)、[复核与校正](13-review-corrections.md)、[增量和恢复](13-incremental-runs.md)、[数据验收与交接](13-pipeline-acceptance.md)。本轮只读比对现有资料，记录了[旧注记误指印刷](13-review-corrections.md#cases)及[不能直接使用父项文字的样本](13-pipeline-acceptance.md#matrix)，未改动历史矩阵或原库。

## 文件导航

| 文件 | 内容 |
|---|---|
| [00-data-dictionary.md](00-data-dictionary.md) | `cards.sqlite3` 数据字典：所有表/列、`list_json`、`detail_json` 字段与覆盖 |
| [01-rules.md](01-rules.md) | 特殊规则（规则盒）17 类：GX、V、VMAX、VSTAR、V-UNION、TAG TEAM、ex、光辉、◇、太晶、古代/未来、ACE SPEC 等 |
| [02-special-attacks.md](02-special-attacks.md) | 带效果招式（不含纯数值招式）：5,393 条去重目录 + 15 类启发式效果分类 + GX/VSTAR/V-UNION 家族 |
| [03-abilities.md](03-abilities.md) | 特性 3,606 条 / 993 个去重「名+述」对 + 冲突 + 启发式分类 + VSTAR 力量（skills）说明 |
| [04-trainer-cards.md](04-trainer-cards.md) | 训练家卡 4,585 条 / 733 个去重名：四子类、标准规则句、ruleText 拆分方法、全量目录 |
| [05-energy-cards.md](05-energy-cards.md) | 能量卡 567 条 / 60 名：基本/特殊、属性、特殊能量 51 个全量效果 |

结构化数据与可筛选覆盖矩阵工作簿位于 `data/`（`01-rules.json` / `02-special-attacks.json` / `03-abilities.json` / `04-trainer-cards.json` / `05-energy-cards.json` / `00-stats.json` / `09-rule-coverage.json` / `09-卡牌规则覆盖矩阵.xlsx` 及 `09-spec-baseline-1.0/1.1.zip`）。

## 一眼看数字

- `cards` 21,696 个卡牌印刷版本（**一行 = 一个印刷版本**，不是构筑卡牌）：宝可梦 16,544 / 训练家 4,585 / 能量 567。
- 规则盒（印刷版本 / 去重卡名）：宝可梦 GX 373/131（含 TAG TEAM 全量 498/163）· 宝可梦 V 731/207 · VMAX 247/82 · VSTAR 97/36 · V-UNION 24/5 · TAG TEAM 125/32 · 宝可梦 ex 809/206（新旧合计）· 光辉 21/15 · ◇棱镜之星 27/27 · 古代 179/24 · 未来 168/24 · ACE SPEC 39/29 · 太晶 3/1（仅弱信号）· M进化/BREAK/LEGEND/LV.X 各 1–2 张。
- 招式共 25,835 条，分布在 16,544 个印刷版本。其中带效果 17,202 条，涉及 13,334 个版本，去重为 3,596 名、2,669 文、5,393 个四元组。其余 8,633 个无效果正文槽未计入 02 的效果目录。09 复核发现其中 8,602 个有数值与费用、12 个有数值但缺费用、16 个为占位、3 个有名称而无数值。GX 招式 498 条，VSTAR 力量 96 条，力量另存于 `skills[]`。
- 特性：`cardFeatureItemList` 3,598 卡 / 3,606 条，去重 946 名 / 889 文 / 993 个「名+述」对；4 张 V-UNION 各有 3 条特性；VSTAR 力量里 type=feature 的 47 条另在 `skills`。
- 训练家：4,585 条 / 733 名。`trainerKindFor` 校正口径：**支援者 2,026 · 物品 1,680 · 宝可梦道具 574 · 竞技场 304 · 未分类 1**（原始 `trainerTypeText` 有 4 条物品被误标，需按 ruleText 收回宝可梦道具）。99.61% 可匹配标准使用规则句。
- 能量：567 条 / 60 名；**基本能量 366 条 / 9 名**（草火水雷超斗恶钢妖 对应属性 1–9），**特殊能量 201 条 / 51 名**；`attribute` 只有 96/567 有值，其余按 `BASIC_ENERGY_ATTRIBUTES` 名称映射补齐。

## 先读这三条（最常见的坑）

1. **字段名有误导性**：`detail_json.abilityItemList` = **招式**（`abilityName/abilityText/abilityCost/abilityDamage`）；`detail_json.cardFeatureItemList` = **特性**（`featureName/featureDesc`）；`detail_json.skills` = 只有 96 张 VSTAR 的 VSTAR 力量（`related:"vstar"`, `type:"feature"|"ability"`），不属于普通招式或特性。详见 00 字典 §4。
2. **统计必须双口径**：`cards` 一行一个「卡牌印刷版本」（print），同名多版本；任何数字要同时说「印刷版本数」和「去重卡名数」。全表 21,696 行 vs 2,736 去重名。
3. **规则信号不能关键词裸搜**：`ruleText` 只有 7,209/21,696 非空（33.2%），文本带 `\u200c`/全半角差异；`pokemonType`、`specialCard` 是**多值 token 字段**（含 `|` 或 `,`）；`specialCard` 只有 1,417 张有值（4=◇、5=TAG TEAM、6=ex、7=古代、8=未来、9=ACE SPEC，1/2/3 是战斗风格不是规则）。判定要按 `01-rules.md` 的规范化句式 + token 判定，不能 `LIKE '%GX%'` 直接数（会 498 vs 真正 372）。

## 复算与来源说明

每份专题报告末尾保留了针对上游只读 `cards.sqlite3` 快照的 SQL 复算依据（JSON 内另有 `sqlEvidence`）；各 JSON 的 `meta` 包含生成信息、口径、schema 与来源 SHA-256 摘要。Stage 0 初始化 `tools/card-import` 后，将以本目录基线数据及 [13 验收与交接](13-pipeline-acceptance.md) 中的 40 组样本（`P01–P40`）作为自动对账基准。
