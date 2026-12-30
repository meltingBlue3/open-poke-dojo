---
owner: card-data
status: active
last_reviewed: 2026-12-28
---

# 单卡编制与两套卡组验收

第一批先定同一赛制的两份真实卡表，每份恰好 60 张。保留印刷编号、顺序和数量。取双方印刷编号的并集，按共用卡、各自的基础与进化线、其余专属卡依次实现。随仓[三张卡样本](../../tools/card-content/examples/starter.json)只演示格式与测试流程。

## 从确认印刷生成待审配方

先按[离线导入指南](verify-card-import.md)取得已确认的来源批次和清单 SHA-256。用具体 Card Print ID 选择本次要审的牌；示例 ID 只在对应批次确有这两张时有效：

```sh
pnpm build
pnpm --silent card-recipes --store "$STORE" --confirmed-batch "$BATCH" --manifest-sha256 "$DIGEST" --ids cn:1,cn:209
```

命令只向标准输出写一份 JSON。每张牌独立返回 `candidate`（可供人工编制）或 `needs_review`（没有配方）。前者附归一化的属性、数值、费用和槽序，后者给出待核字段或槽号；命令用仓库固定摘要的 09 矩阵比对整张印刷的身份、有序成员列表与规则信号；即使确认批次批准了来源差异，剩余槽逐个匹配也不能填补消失的槽。可按批次、印刷、来源字段和矩阵成员回查 `inspect-source`。选牌或来源身份不明确时整条命令失败，没有部分输出。

仅支持单个基本能量槽的普通供能，以及普通基础宝可梦全卡均为定额、显式无文本招式的情况。缺槽、未核成员、额外规则文本、未建模的检索线索（如身高、图鉴分类）、弱点 `+20` 等留给人工；普通基础宝可梦的弱点或抗性两个字段均未提供时遵循此来源的无该项编码，单边缺失则不采用。印刷来源不能裁定勘误、赛制或同名异版：报告不含 Gameplay Card ID、Card Definition ID、赛制绑定或可执行包，不能直接交给构建器。

两类候选可以[生成待审分卡与可运行的用例](materialize-card-drafts.md)。身份映射由编制者提供，输出位于仓库外。

每批最多选 128 张；一次读入并验证整份离线来源后，只为选中印刷计算逐槽证据。不要为每张印刷重复启动命令。来源总数、候选数与可对战数量是三个不同口径；模板测试不代表完整来源的覆盖率或吞吐量。

## 每张卡只写一份规则

编写新卡前，先查[CardScript 能力索引与可复用工厂](../reference/card-scripts.md)，按机制定位已有实现。

1. 按[构建指南](build-card-content.md)用 `inspect-source` 从已确认批次核对印刷、勘误、原槽和清洗后的成员。资料缺失就回到[清洗管线](../explanation/card-data-pipeline.md)修复。按简体中文官方规则核对当期赛制和卡文，跨区依据注明适用范围。
2. 在 `cards/<gameplayId>.json` 写一个 `{ prints, revisions }`；每条修订包含 `definition`。同机制印刷可共用 Gameplay Card ID，在赛制中显式绑定有效的 Card Definition。展示文字放在印刷记录，招式、特性、构筑限制、赋予效果与角色转换写在 [CardDefinition](../../packages/cards/src/package/definition.ts)。目录、构筑提示和开局校验直接读取这些事实。
3. 对照[规则编制实例](../specs/battle-rules/12-definition-examples.md)检查宣告条件、目标、费用、效果顺序和返回窗口。优先复用引擎已有的通用能力。若缺少能力，先为最小局面补失败测试，再在纯引擎中实现通用语义。卡号分支留在测试里。
4. 遇到会改变结算的待核交互，在对应 `formats/*.json` 的 `unresolvedCombinations` 写入最小的 `definitionId` 组合，附对应回归。仅该组合在双方并集中出现时拦截。整张卡未确定时可用单个 ID 隔离。裁定落实后用正反例替换拦截。

在 TypeScript 制卡脚本中可复用 `@open-poke-dojo/card-content` 的 [声明式原语构建器](../../tools/card-content/src/card-expr-builders.ts)（`pred`、`expr`、`staticMod`）与[卡牌和槽位模板](../../tools/card-content/src/card-templates.ts)（如 `scalingDamageAttack`、`staticAuraAbility`、`definePokemonCard`）。模板调用正式内容 Schema 与编包校验，输出纯 JSON 声明并拒绝超限效果。`behaviorAbility` 的 `behavior` 参数接受 [ScriptRef](../explanation/battle-engine.md#m716)，输出特性槽的 `script` 字段。新行为在 `packages/rules` 实现，运行前由宿主通过冻结的行为集显式注入（详见[引擎 L5 护栏](../explanation/battle-engine.md#51-五层效果抽象l0l5)）。模板只减少样板，不替代卡文核对、规则证据或组合回归。

## 训练家卡的选择与结算

- 牌库的条件检索允许零选。给 `search_deck` 设置 `filter` 和 `max`，直接上备战区用 `bench_basic`，需要时加 `maxHp`。多类各一张改用 `buckets`，一次选择、合并展示。检索后需要洗牌时显式追加 `shuffle_deck`。
- 公开弃牌区用 `recover_discard`。各 `filters` 取并集，`max` 是合计上限。有候选时至少选一张，首步无候选时不允许宣告。
- `return_hand` 的 `bottom` 只洗手牌，`deck` 让手牌参与整库重洗。双方都要处理时，先完成双方放回，再用 `draw_cards` 分别计算抽牌数。见[简中进阶指南第 63 页](https://image.pokemon.com.cn/wp-content/uploads/2025/12/20251204153741105.pdf#page=63)。
- `return_pokemon` 将全部进化层回手，按当前用途处理附着卡，效果结束后补位。宝可梦当作能量附着时的处理参考[日方问答（跨区旁证）](https://www.pokemon-card.com/rules/faq/search.php?sc_group_id=627)。见[训练家效果回归](../../packages/test-utils/test/trainer-effects.test.ts)。

- 联手支援者的额外费用使用 `additional_discard`：先确定普通或额外分支，再宣告并支付指定张数，不能在看过牌库、回收支援者或交换战斗宝可梦后补付。带费用的竞技场激活同样先校验并支付；竞技场本身保持在场。以简中印刷和 [赤红&青绿日方问答（跨区旁证）](https://www.pokemon-card.com/rules/faq/search.php?freeword=%E3%83%AC%E3%83%83%E3%83%89+%E3%82%B0%E3%83%AA%E3%83%BC%E3%83%B3&regulation_header_search_item1=all) 为依据。
- `return_hand_card` 展示指定手牌并放回牌库，后续检索可以选中刚放回的卡；检索后重洗。联手检索使用明确的 `tag_team` 标签（含支援者与宝可梦），不同属性检索 `distinct_pokemon_types` 按宝可梦印刷属性每种最多一张。
- `evolve_from_deck` 先选择符合通常进化时间限制的己方场上宝可梦，再按指定标签选择直接进化的牌；后续效果通过 `dependent.useSelectedTarget` 绑定这只进化后的宝可梦，未进化不执行。
- 回收支援者可排除同名来源及已支付的卡（`excludeSourceName`、`excludePaidCards`）。竹兰&嘉德丽雅按简中卡文排除本次费用弃牌；[日方问答（跨区旁证）](https://www.pokemon-card.com/rules/faq/search.php?freeword=%E3%82%B7%E3%83%AD%E3%83%8A%EF%BC%86%E3%82%AB%E3%83%88%E3%83%AC%E3%82%A2)确认有额外抽牌可执行时，即使弃牌区没有可回收支援者仍可使用。有关同名费用牌的日方细则不覆盖简中印刷。
- [玛奥&水莲日方问答（跨区旁证）](https://www.pokemon-card.com/rules/faq/search.php?freeword=%E3%83%9E%E3%82%AA%EF%BC%86%E3%82%B9%E3%82%A4%E3%83%AC%E3%83%B3)：原战斗宝可梦满血时不能付额外费用，完成互换后只回复被换下的宝可梦。历史赛制的道具仍为道具附着角色，用 `toolsAreItems` 同时处理物品分类。见[历史训练家回归](../../packages/test-utils/test/historic-trainers.test.ts)。

## 特性与招式

- 主动特性用 `activation.trigger: "manual"`，按宿主或具名组设置 `quota`。手牌登场触发用 `hand_to_bench`，开局放置、从牌库或弃牌区直接上场均不触发。见[特性回归](../../packages/test-utils/test/ability-effects.test.ts)。
- `look_top` 只展示牌库顶指定张数，选一张入手，其余按原顺序沉底。`move_counters` 依次选择来源、目标和正数数量。`knock_out_source` 标记来源，效果结束后统一检查昏厥。
- `damageTarget: "any_opponent"` 在 A4 选定伤害对象。备战目标跳过弱点和抗性，太晶在 D6 防止伤害。A5 的 `allocate_damage_counters` 独立结算。见[目标与承伤回归](../../packages/test-utils/test/attack-recipients.test.ts)。
- 动态基础伤害用 `damageBonus`（自身伤害指示物、对手有效能量单位、双方备战数量或超出宣告费用的额外能量单位），有效弱点覆写用 `weaknessOverride`。见[伤害与弱点回归](../../packages/test-utils/test/damage-formulas.test.ts)。
- 借用对手战斗宝可梦原生招式用 `copyOpponentAttack`，在 A3 锁定来源招式、保留原宣告记录，且额外能量加伤仍按实际宣告招式的费用计算。见[借招回归](../../packages/test-utils/test/copy-attack.test.ts)。
- 复制己方备战宝可梦原生招式用 `copy: { from: "bench", predicate: … }`。至少指定 `trait` 或 `predicate` 之一，同时指定时须全部满足。A3 仅复制招式正文，按宣告招式付费，不依赖特性，只公布备战序号及招式槽，执行者仍为原宣告招式的宝可梦。标签计数补牌用 `draw_cards.count.untilOwnTrait`；命名附着能量的伤害按实体卡数量而非能量单位计算（`own_attached_named`）；标签限定、不可叠加的持续减伤用 `damageReduction`。参见[日方扩展包介绍（跨区旁证）](https://www.pokemon-card.com/products/s/s8.html)与[汇流回归](../../packages/test-utils/test/fusion-pokemon.test.ts)。
- 竞技场主动效果按每名玩家每回合独立额度在主阶段通过 `use_stadium` 发动；效果进化备战宝可梦用 `evolve_bench`（不受当回合刚上场限制，统一重洗一次牌库）；回合末弃置道具标记 `discardAtTurnEnd`，被压制时延后至解除压制后的回合末生效。见[竞技场与效果进化回归](../../packages/test-utils/test/stadium-evolution.test.ts)。

手牌进化触发用 `hand_evolution`，从牌库进化不触发。`attach_deck_energy` 先私下选基本能量，再逐张选择符合名称前缀的己方宿主，不占手动附能额度。用 `benchDamage` 在 A4 追加一个备战伤害对象，分别计算防止与昏厥。检查时的特性读取双方当时有效的特性。见[玛俐卡组回归](../../tools/card-content/test/batch-d.test.ts)。

铁包袱「强力吹风机」在对手无备战时不能发动。换位受阻时不弃置来源，以 `dependent` 关联前一步。参考[日方官方问答（跨区旁证）](https://www.pokemon-card.com/rules/faq/search.php?freeword=%E3%83%86%E3%83%84%E3%83%8E%E3%83%84%E3%83%84%E3%83%9F&regulation_faq_main_item1=all)。

## 放逐区、奖赏互换与多目标结算

- 放逐区门槛用 `minLostZone` 表达；`look_top` 支持指定选牌张数与剩余牌去向（沉底、洗回牌库或放逐区），`remove_field_card` 要求场上存在合法道具或竞技场并将目标移入拥有者的放逐区。带手牌费用的主动特性按相同前置费用口径校验，见[放逐区回归](../../packages/test-utils/test/lost-zone.test.ts)。
- 公开弃牌区按类分别限额回收用 `recover_discard` 分桶上限；`exchange_prize` 查看己方全部反面奖赏卡，选基础宝可梦展示入手并将使用中的牌反面换入奖赏区后重洗（无目标或选零时仅重洗并正常弃置），须通过四视角隐藏信息不可区分测试，见[奖赏互换回归](../../packages/test-utils/test/prize-exchange.test.ts)。
- 双方换位由对手先选，基础限定换位在换位后仅回复被换下的原战斗宝可梦；`return_to_deck` 将对象及全部附着卡洗回牌库并在状态检查点补位；备战缩容竞技场替换普通竞技场时，由新竞技场持有者先弃置超限备战，见[CSV3C 实包回归](../../tools/card-content/test/csv3c.test.ts)。
- 多目标招式在全部目标选定后再同时结算伤害，按有效能量单位选择弃能并拒绝超额弃牌；备战防伤仅阻挡对手招式伤害，不阻挡己方自伤与伤害指示物；单招封锁在目标回合结束、退回备战或进化时解除。克雷色利亚「月光逆动」遇到效果防护时仍先移除己方伤害指示物但不放到对手身上，参考[日方官方问答（跨区旁证）](https://www.pokemon-card.com/rules/faq/search.php?freeword=%E3%83%A0%E3%83%BC%E3%83%B3%E3%83%A9%E3%82%A4%E3%83%88%E3%83%AA%E3%83%90%E3%83%BC%E3%82%B9&regulation_faq_main_item1=all)。

## 持续效果

- 有主动效果的竞技场按在场实体、玩家及回合限次；用过旧竞技场后换上新竞技场，可以发动新卡的效果。[日方同名竞技场重放问答（跨区旁证）](https://www.pokemon-card.com/rules/faq/search.php?freeword=%E3%82%B9%E3%83%94%E3%83%BC%E3%83%89%E3%82%B9%E3%82%BF%E3%82%B8%E3%82%A2%E3%83%A0&regulation_faq_main_item1=all)。混沌潮漩被手牌中的其他竞技场替换时，两张按各自去向处理，新竞技场不生效；棱镜之星的弃牌替代去向仍是拥有者的放逐区。
- 火力工厂◇可在牌库为空时弃置火能量；巨大炉灶依先弃手牌、再检索的简中卡文及同序裁定类推，牌库为空时只完成弃牌。只在附着时提供火属性的特殊能量不符合手牌费用或牌库检索。[日方火力工厂问答（跨区旁证）](https://www.pokemon-card.com/rules/faq/search.php?page=555&regulation=all)及[巨大炉灶问答](https://www.pokemon-card.com/rules/faq/search.php?freeword=%E5%B7%A8%E5%A4%A7%E3%81%AA%E3%82%AB%E3%83%9E%E3%83%89&regulation_faq_main_item1=all)。
- 道具的 `retreatWhileImmobilized` 只放宽睡眠、麻痹对撤退的限制；`damageToActiveTraits` 在 D2 对符合标签的对手战斗宝可梦加伤，再计算弱点、抗性。两者均受道具效果失效影响。见[历史竞技场、道具与放逐替代回归](../../packages/test-utils/test/legacy-stadia-tools.test.ts)。

特殊能量的基础供能写在 `energyProfile.units`，条件与替代供能写在 `override`。查询时按宿主当前进化阶段和附着卡当前用途重算。道具失效时仍占用附着位置，竞技场被替换后立刻恢复效果；基础宝可梦限定生命值加成标记 `hpBonusBasicOnly`，失效或进化后立刻重算昏厥检查。按奖赏减费的特性引用同一形态的招式槽 ID，只扣无色需求；在战斗场同时封锁物品与道具的特性用 `block_items_and_tools`，弃牌区循环附能并放指示物用 `embrace`。见[持续效果回归](../../packages/test-utils/test/continuous-effects.test.ts)。

历史特殊能量的手牌附着效果使用 `energyProfile.text`：`capture` 在备战有空位时检索并重洗（即使条件检索零选），`aurora` 在附着前另付弃牌费用，二者从牌库、弃牌区附着或转移已附着能量时均不触发。全属性的一份能量写作一个包含多个属性的单位；`gift` 仅在对手招式伤害导致昏厥、且结算昏厥时仍有效附着时补抽至七张，先于领取奖赏。`hpBonusAttribute`、`damageOutAttribute` 分别限定当前火属性宿主生命加成、无色属性宿主增伤；`damageOutActiveOnly` 限定对手战斗宝可梦承伤；`hostTrait` 限定附着资格并在恢复有效文字后弃置不符合条件的附着卡，`protectAbilities` 防止对手宝可梦特性对宿主的效果。参见[历史特殊能量回归](../../packages/test-utils/test/historic-energy.test.ts)及日方官方问答（跨区旁证）：[捕获能量](https://www.pokemon-card.com/rules/faq/search.php?freeword=%E3%82%AD%E3%83%A3%E3%83%97%E3%83%81%E3%83%A3%E3%83%BC%E3%82%A8%E3%83%8D%E3%83%AB%E3%82%AE%E3%83%BC&regulation_faq_main_item1=all)、[极光能量](https://www.pokemon-card.com/rules/faq/search.php?page=5&regulation=all&sc_group_id=702)、[馈赠能量](https://www.pokemon-card.com/rules/faq/search.php?sc_group_id=857)、[汇流能量](https://www.pokemon-card.com/rules/faq/search.php?freeword=%E3%83%95%E3%83%A5%E3%83%BC%E3%82%B8%E3%83%A7%E3%83%B3%E3%82%A8%E3%83%8D%E3%83%AB%E3%82%AE%E3%83%BC&regulation_faq_main_item1=all)。

已经附着的特殊能量效果失效，不免除从手牌附着前的弃牌费用或限定新附着宿主的资格。参见[日方特性「ゴーストブリーチ」附着前费用问答](https://www.pokemon-card.com/rules/faq/search.php?freeword=%E3%82%B4%E3%83%BC%E3%82%B9%E3%83%88&page=3&regulation_faq_main=)（跨区旁证）。

历史宝可梦的跨区旁证：黑马蕾冠王VMAX「冥界之门」从手牌附着基本超能量（不能选恐怖超能量），即使牌库为空也能附着，有牌时必须抽取。见[日方官方问答](https://www.pokemon-card.com/rules/faq/search.php?freeword=%E3%81%93%E3%81%8F%E3%81%B0%E3%83%90%E3%83%89%E3%83%AC%E3%83%83%E3%82%AF%E3%82%B9VMAX&regulation_faq_main_item1=all)。效果附能用 `attach_effect_energy` 选择手牌或弃牌区基本能量及实际宿主，不消耗手动附能次数；固定宿主可选零至多张，公开弃牌区选择按卡文的最小数量执行。前伤害效果用 `preDamageEffect` 在 A4 继续前保存选择；`fixedPerTarget` 令伤害指示物按固定数量落在每个不同目标上，区别于自由分配。见[非 GX 宝可梦回归](../../packages/test-utils/test/tag-team-nongx.test.ts)。

### M4.1 跨时代声明式验金

专设 `era-m4-stress-practice` 练习档，不扩充已有标准或历史赛制资格。源证据来自本地 WishLab SQLite 的只读三卡抽样清洗（非整批确认收据）：印刷 18777（零之大空洞，CSV9C 207/208，H）、9830（光辉沙奈朵，CS5aC 046/127，F）、2446（皮卡丘&捷克罗姆GX，CSM2aC 054/150，C）；抽样七列 SHA-256 为 `5c06ec75637acdaf596be31033b42ae1be4078cc1308d9e84d836fc5fd0a1cbc`。字段和槽文字保存在卡片源中，构建锁记录可达定义及印刷。

- 零之大空洞以 `bench_limit` 和 `hasTrait(tera)` 分别查询两席容量，失去扩容后触发裁撤。M4.1 暂时隔离了双边裁撤；M4.3 已解决次序并解除隔离，见下文。
- 光辉沙奈朵（HP 130，超，撤退 2，钢弱点 ×2，无抗性）以不叠加的己方 `damage_in` 光环匹配对手 V/VMAX/VSTAR/V-UNION 攻击者。精神强念费用为超无无，70 加对方战斗宝可梦有效能量单位数 ×20（`damageExpr`）。同类限一与封锁回归见[光辉验金](../../tools/card-content/test/m41-gardevoir.test.ts)。
- 皮卡丘&捷克罗姆GX（HP 240，雷，撤退 3，斗弱点 ×2，钢抗性 -20，TAG TEAM 昏厥三奖赏）满溢驱动费用雷雷雷，150，使用 `attach_deck_energy`（`max: 3, attribute: 4, sameHost: true`）后 `shuffle_deck`。联手伏特GX 为 200，M4.1 因缺少追加能量门控的备战伤害而隔离；M4.3 已放行。见[GX 回归](../../tools/card-content/test/m41-gx.test.ts)。

## M4.2：进化线、准入隔离与外部 L5

`cn-multi-7.4-m4.2` 沿用 `era-m4-stress-practice`，未改其他赛制。五张印刷来自本地 WishLab SQLite 只读抽样，逐槽对照清洗结果：CSV4C 099–101/129（14338 波波、14339 比比鸟、14340 大比鸟ex）与 CS5aC 106–107/127（9890 阿尔宙斯V、9891 阿尔宙斯VSTAR）。五行七列来源摘要为 `1dff80901313cd0c141032a7db3eb5aab88c82bf32a50e8d8a525698ad3d9d6a`，不等于整批确认收据，也不是发布包文件摘要。见[源字段与模板测试](../../tools/card-content/test/m42-content.test.ts)。

- **大比鸟ex** 正常准入。支持逐级进化与神奇糖果跳阶；「音速搜索」的具名组 `F0162` 使两只大比鸟ex 共用一个回合额度。以 `search_deck` 私下选一张并洗牌。「狂风呼啸」的 `optional` 仅含一个弃置竞技场的 `remove_field_card`；场上没有竞技场时不询问。拆掉零之大空洞后触发裁撤；M4.3 起直接通过正式准入测试。见[对局回归](../../tools/card-content/test/m42-pidgeot.test.ts)。
- **阿尔宙斯进化线**：`hostTrait: "V"` 只匹配字面标签，不是「宝可梦V」全族谓词。三重蓄能与三重新星在普通 V 间可分配基本能量，但不能附给仅有 VMAX 或 VSTAR 标签的真实目标，包括阿尔宙斯VSTAR 自身。因此在 M4.2 版本曾分别隔离 `Y932.v1` 与 `Y1022.v1`，不是两张同场才阻断。不改历史定义标签。见[合法宿主与严格准入回归](../../tools/card-content/test/m42-arceus.test.ts)。
- **星耀诞生**：`powerKind: "vstar"` 与其他 VSTAR 招式及特性共享整局额度。未声明 `allowZero` 的 `search_deck(upTo: true)` 在牌库非空时最少选一张；M4.2 当时通过检索前的 `optional` 跳过，仍然消耗力量并洗牌。选一、二张走私有检索；这不是“看过候选后再选零”。对手、观众、公开回放在等待时与结算后均不获知私有候选或选中牌身份。
- **L5 外部行为**。两条进化线均使用声明式规则。[测试专用插件](../../tools/card-content/test/m42-plugin.test.ts)演示了如何用 `createRulesBehaviorSet` 创建集合。把同一集合显式传给 `materialize` 和 `openMatch`，之后用该局的上下文推进。离线夹具也要将集合传给 `createMatch`、`advanceMatch`、`readMatch`、`restoreMatch` 和 `replayMatch`。单独查询合法行动时调用 `legalActions(state, seat, behaviors)`。`auditContentBundle` 默认使用正式外部行为集，审计其他插件时通过第五个参数显式传入对应集合。

## M4.3：四个通用原语与正式准入

练习档 `era-m4-stress-practice` 自 `cn-multi-7.4-m4.3` 起无未决组合；五张目标卡可在同一严格对局开局。其他赛制资格不变。以下规则均不依赖卡号或卡名：

- 旧竞技场以旧式扩容或大于基础容量的 `bench_limit` 扩容时，离场后原持有者先裁撤；普通竞技场被缩容竞技场顶替时，新持有者先裁撤。见[双边次序回归](../../tools/card-content/test/m41-stadium.test.ts)。
- `extraEnergyBenchDamage` 在 A4 按实际宣告招式的有效费用加额外费用计数。联手伏特GX 基础三雷造成 200，追加三雷后选择备战目标造成 170，备战伤害适用防止与同时昏厥。只读复核 SQLite：Y323 的 `abilityCost: 4,4,4,12` 尾码 `12` 对应 TAG TEAM GX 的「+」追加效果标记，不是第四个能量，追加条件须读卡文。已实装 Y281 和 Y267、Y277、Y278、Y284、Y317 的 GX 槽也带此尾码。
- `attach_deck_energy.hostPredicate` 匹配宿主当前形态，和既有 `hostTrait` 并存时取交集。「宝可梦V」用 `any` 枚举 V、VMAX、VSTAR、V-UNION，不给旧卡补标签。
- `search_deck.allowZero: true` 允许查看候选后选零。星耀诞生可选择 0、1 或 2 张，均消耗力量并执行后继洗牌；候选与选入手的身份不公开。未指定此项的旧式无筛选 `upTo` 仍至少选一张（非空）。见[阿尔宙斯回归](../../tools/card-content/test/m42-arceus.test.ts)。

## 用行为验收

参考[费用、检索与终局测试](../../tools/card-content/test/engine.test.ts)，给新规则各写一个可用与不可用局面，核对状态、合法行动和可见结果。涉及等待、随机或延迟结算时，从中间状态恢复并核对同一输入的重演结果。涉及隐藏区时，对比有目标选零与无目标等局面，检查对手、观众和公开回放。详见[验证方法](../explanation/testing-and-verification.md)。

把每份卡表单独放进 `presets/*.json`，并在目标练习赛制列出预组 ID。按[构建、检查和对战](build-card-content.md)生成版本包，运行 `play`。两局交换座位后均须自然结束、逐步不变量通过、重演一致。再用主应用双边试牌，手动覆盖模拟器未选择的关键分支，刷新一次验证续局。模拟成功只能说明本次路径可走通。

同一个 Git PR 交付源定义、卡表、针对性测试和版本包，说明卡文依据与仍受限的组合。无需另交槽位复核表、审批记录或对局归档。完整裁定参考[卡牌内容规范](../specs/battle-rules/12-card-content.md)。

GX 复活的同时附能采用 `bench_from_discard` 的 `exact: true`（实际最多取两只，受可取卡和空位限制）和 `onPlaced` 单个 `attach_effect_energy` 子步骤（`target: "iteration"`、`zone: "discard"`、`max: 2`、`anyEnergy: true`）。两只新入场目标间按实际可附着的能量卡合法分配，最多两张/只；少于四张时允许不同的合法分配，但不能因选择而遗漏本来可以附着的卡。此复合机制仅允许指定的一次最多两只复活与每只最多两张附能。

### 奖赏公开与按能量卡结算

- `prizeOrEnergyDamage` 在伤害计算中按选择结果计数。无反面奖赏可翻时仍造成基础伤害；已经公开的卡面持续向双方及观战者展示。选择场上能量放逐时按实际卡牌张数计，不按供能单位计；已选择的能量对本次伤害的修正仍然生效。见[日版砰头小丑对应裁定](https://www.pokemon-card.com/rules/faq/search.php?freeword=ズガドーン)。
- `discard_prize_attach_energy` 不进入领取奖赏的触发窗口。卡牌若为能量且能附着，先选择自己场上的合法宿主。计算“已获得的奖赏卡张数”以初始设置数减去当前剩余数为准。见[日版复仇爆破裁定](https://www.pokemon-card.com/rules/faq/details.php?id=8372)。
- `search_deck` 未设置 `allowZero` 的无条件 `upTo` 检索在牌库非空时必须选至少一张，所选卡牌不公开，除非指定 `reveal`。古月鸟V的伤害在弃置附着能量前计算；选择备战目标时不计算弱点抗性。见[日版古月鸟V对应裁定](https://www.pokemon-card.com/rules/faq/search.php?freeword=ウッウV)与[结算回归](../../packages/test-utils/test/prize-and-energy-attacks.test.ts)。

## M5.1a：CSVE1C2 批次

`cn-multi-7.5-m5.1a` 仅新增[共梦下练习档](../../content/source/formats/03-era-csve1c2.json)，不改旧六个赛制。对本地 SQLite 按主商品码 CSVE1C2 只读取全 51 行，按 printId 排序并使用冻结工具的七列 UTF-8 投影；SHA-256 为 `51bc8371aaace3cc1210aa9016fdca1890a5e9d6dcec3e7e43fee4bbdf5581ad`。36 张宝可梦、14 张训练家和 1 张特殊能量共 80 个槽；10 个 `featureFlag="1"` 均核对原始特性段，20 个 `abilityText="none"` 均为无文本直伤槽，不当作规则文字。这里的来源快照不是已确认的整库导入收据。

按[逐卡分类账与原语清单](../archive/milestones/csve1c2-m51a.md)审查未准入卡。两种花舞鸟、多龙梅西亚和多龙奇均按实际印刷核对；同 yoren 但数值或规则不同的不得覆盖旧定义。共用基本能量另按商品关联核对 CSVH1C 印刷 12651–12658（独立八行七列摘要 `65bc50c6e55b742d1abd5a79635bee9f7cc02516d7fcac818b3727b0dd6ff62e`），不计入 51 行。需要复核原件时用 `OPD_M51A_SOURCE_SQLITE` 指向本地只读源，运行[来源测试](../../tools/card-content/test/m51a-source.test.ts)。

两套新预组是本项目编制的练习卡表，不是官方原封卡组。执行 `pnpm card-content play --input artifacts/packages/cn-multi-7.5-m5.1a.json --a csve1c2-fusion --b csve1c2-lightning` 会交换座位，各自完赛并验证回放。

### M5.1b-1：共梦下首批通用原语

在同一只读来源及独立练习档内，M5.1b-1 完整建模 17 张印刷，解除原有两条未决组合。该版本中有 40 张 CSVE1C2 印刷正式准入，11 张待补，参见上方分类账。两个练习预组重新编排，未进入预组的已审印刷继续通过明确的印刷例外纳入练习档；已有六个赛制不变。

- `zone_cards` 与 `board_count` 按指定一方、区域和谓词计实体卡或场上宝可梦；`attached_energy_units` 的 `opponent_board` 统计对方全场有效能量单位。`hasDamageCounters` 查询当前在场实体的受伤状态。
- `immune_conditions` 按声明的异常状态种类保护，非整种类免疫。按当前有效供给属性、实际弃置实体能量卡数量计伤；`place_counter` 可绑定特性来源。先攻首回合招式豁免继续复用 `firstTurn`。
- 分桶检索一次选定、统一公开并入手，之后整体重洗；`search_deck` 与 `look_top` 可应用组合 `CardPredicate`。弃手牌由指定一方自己选择，私有选项不泄露。
- `return_hand` 后的抽牌宣告检查考虑前一效果归还手牌后的可用牌库，避免空库但有手牌的合法组合被误杀。其余缺口保持待补，不因卡文有近似旧节点而放行。

### M5.1b-2：完整准入与检视、触发、费用编制

CSVE1C2 的 51 张主商品印刷现全部正式准入；8 张关联的基本能量不计入 51，历史六档不扩池。逐印刷身份与 G01–G20 见[批次核查表](../archive/milestones/csve1c2-m51a.md)。不要由同名印刷推算费用或弱抗。

- 区分“看牌”“公开”“入手”：检索后置顶用 `search_deck.destination: "deck_top"` 与 `reveal`，先洗余牌再放回所选牌；健行鞋用 `look_top.discardAndDraw` 先私看再选，不提前宣告分支。花月只公开实际弃置的卡，其余对方手牌不向旁观者公开。
- 对顶部批量附能用 `lookTop`、`hostZone`、`hostPredicate` 与 `remainderDestination: "deck_shuffle"`，不把未选牌加入手牌。坚毅铁镐使用公开顶牌路由，任意牌均须展示，仅基本斗能量须附至备战。日文[同卡官方问答](https://www.pokemon-card.com/rules/faq/search.php?freeword=ガッツのつるはし)明确空牌库或无备战均不能使用；这条跨地区裁定只限制宣告，不能把合法附能改为可选。
- `alternateCost` 检查移动过的实体而不是卡名；`coinDamageUntilTails` 以首次反面停止，正面数用于实际 A4 招式伤害。道具的 `onActiveAttackDamage` 只对战斗场实际受到的正数招式伤害触发，弃手由卡文指定的一方决定。[简中商品说明](https://www.pokemon.cn/tcg/product/15512.html)确认触发前提；[日文道具裁定](https://www.pokemon-card.com/rules/faq/search.php?freeword=れいかいのお面)说明先处理招式的其余效果，再处理已触发的道具效果。
- 弃牌区的 `discardRecovery` 与手牌打出支援者是两种动作。前者按定义另付排除同名的费用并公开回手，不消耗支援者限额。莎莉娜用 `choose_one.onlyAvailable` 过滤不可执行的分支；弃 1–3 张后抽至 5，不要求牌库非空。真实莎莉娜与火狐狸进化线按正式档结算。
- 仅在分支入口可预判时使用 `onlyAvailable`：弃手、检视对手手牌弃置、换位、移除场上卡、从公开弃牌区取卡（不依赖尚未支付的费用），或以上入口的组合。未支持的入口由 Schema 拒绝；后继步骤允许无额外变化，例如弃后手牌已满五张。

## M5.2a：CS1.5C 极巨攻防

本批冻结引擎及协议，仅通过既有声明式原语准入。详见[141 个印刷的离线核查、55 个功能身份逐卡账及待办分类](../archive/milestones/cs1-5c-m52a.md)。22 个功能身份、59 个实体印刷正式准入；回收网 5312 因与既有印刷交叉引用冲突而仅核验，不影响既有历史赛制。尚有规则语义缺口的卡与 4 个缺真实前级的进化身份不纳入练习赛制，不绕过正式审计；同期基础能量作为明确的练习例外处理，不虚构商品关联。

### M5.2b：五组通用原语

详见[CS1.5C 准入和收官账本](../archive/milestones/cs1-5c-m52a.md)。招式名谓词可用于公开区域计数及受限手牌费用；定量治疗用新正交 `heal` 节点并复用既有 L0 方法。固定或动态 `coinDamage` 复用抛币组（零次不建组），时效免伤仍可被无视防守方效果的招式穿透。撤退费用必须使用实时查询，上一对手回合昏厥以伤害和原因事实匹配，场上移位以实体记录匹配；`retreat_delta.activeOnly` 不改变备战费用。`preDamageEffect` 内按 `scope: "opponent_active", all: true` 移除全部道具，不创建空提示。

## M6.4–M6.5：CardScript SDK、表驱动回归与零核心改动准入

自 M6.4 起，跨时代非通用单卡机制统一通过 `packages/rules/src/behaviors/` 的强类型 [`CardScript`](../../packages/engine/src/behaviors/types.ts) 实现，单卡准入不再触碰 `packages/{engine,cards,protocol}` 或 `apps/web`：

- **强类型选择与受限写入**：脚本内一律通过 `PromptBuilder`（`selectEntities`、`selectGroup`、`selectCards`、`selectAttachments`、`choose`）声明交互并获取解码后的领域实体或卡牌 ID，使用 `Energy` 枚举常量表达属性，严禁手拼字符串引用或能量魔法数字；状态变更通过同步作用域锁定的 `RuleOps`（`zones`、`board`、`modifiers`、`flow`）执行，自动复用引擎统一的目标保护与区位守恒校验。
- **三相钩子与通用主动动作**：卡牌、特性与招式均可通过 `script` 挂载 `onQuery*`（伤害、最大 HP、费用、弱点、额外奖赏、压制与行动锁）、`would*`（移动去向、致命生还、击昏奖赏修正、硬币替换、竞技场顶替）和 `did*`（手牌附着、进化、入场、受击响应、脱离附着、击昏补牌）钩子；场上或弃牌区主动动作统一复用 `{ kind: "card_action" }`，前端无需新增专属控件。
- **三卡零核心改动试金与门禁**：[M6.4 试金脚本](../../packages/rules/src/behaviors/litmus.ts)与 `era-m6-litmus-practice` 练习档在不改动核心四包一行的前提下准入铁臂膀ex（15638，`onQueryExtraPrizes`）、诸岛巡礼之证（3455，`onQueryMaxHp` + `wouldKnockOut`）与光辉胡地（10331，三步 `PromptBuilder` + `effectValidateStepState`）。纯卡牌提交可用 `pnpm card:isolation-check` 校验隔离边界（仅放行 `content/source/`、`packages/rules/` 与 `docs/`，`tools/card-content/test/` 冻结为编译器单测），并用[表驱动场景运行器](../../packages/rules/test/table-scenarios.ts)在每步自动执行冷恢复、从零重演、`I01–I32` 不变量与四视角可见性对账。

## M7.1 猛雷鼓 ex

见 [CSVM2aC 全印刷核验与练习准入账本](../archive/milestones/csvm2ac-m71.md)。

## M7.2 多龙巴鲁托 ex

见 [CSVM2bC 全印刷核验与学习装置 RFC](../archive/milestones/csvm2bc-m72.md)。

[CSVM2cC 与标准训练家 Wave 1 准入账本](../archive/milestones/csvm2cc-and-std-w1-m73.md)
