---
owner: card-data
status: active
last_reviewed: 2026-12-29
---

# CardScript 能力索引

## 写新卡前先查机制

优先使用现有声明式节点。确需 L5 时，先查下方脚本 ID 和 [`combinators.ts`](../../packages/rules/src/behaviors/combinators.ts) 的工厂。脚本支持参数时，用 [`ScriptRef`](../explanation/battle-engine.md#m716) 在各槽位传入差异，复用已注册 ID。工厂仍可组合不同的执行逻辑。新增逻辑放入职责相符的机制模块，过大再按选择来源、目标区域或触发时点细分。

自 M7.10 起，不再新增按波次（`w*`、`wave*`）、里程碑（`m*`）或单一卡组命名的 behavior 文件（由 `pnpm health:check` 自动拦截）。文件名表示机制，`CardScript.id` 是内容源持久引用；移动脚本不改 `w2.*`、`w3.*` 等已有 ID。各域只向下依赖引擎、工厂或筛选工具，不反向导入聚合入口。新增脚本由 [`index.ts`](../../packages/rules/src/behaviors/index.ts) 注册到 `DEFAULT_RULE_SCRIPTS`。

特殊能量、道具、竞技场和训练家的组合示例与裁定边界见 [M7.10 准入账本](../archive/milestones/std-trainers-energy-m710.md)。

## 可参数化工厂

| 工厂                                  | 参数                                       | 用途                                                                                                             |
| :------------------------------------ | :----------------------------------------- | :--------------------------------------------------------------------------------------------------------------- |
| `makeRetaliationCountersScript`       | `{ id, counters, activeOnly }`             | 被招式造成正伤害时，向攻击者放置指定数量的伤害指示物；可限战斗场。                                               |
| `makeHandAttachEffectScript`          | `{ id, effect(host) }`                     | 仅从手牌附着时触发；回调按宿主返回效果节点。                                                                     |
| `makeLookTopPickScript`               | `{ id, count, groups, remainder, reveal }` | 私看牌库顶 N 张，再按一至两个不相交的组选择。组指定 min/max/filter；余牌洗回或弃置，入手是否公开由 reveal 指定。 |
| `makeDiscardEnergyFromOpponentScript` | `{ id, specialOnly }`                      | 选择对手场上一张附着能量弃置；可限特殊能量。不包含抛硬币前置。                                                   |
| `makeDistinctDeckAttachScript`        | `{ id, attribute, cap, activeCondition? }` | 从牌库选同属性基本能量，分配给不同同属性宿主，完成附着后洗牌；可对战斗场宿主附加状态。                           |
| `makeDiscardRecoveryScript`           | `id, filter, max, zone`                    | 从公开弃牌区取回符合过滤器的牌，有候选至少选一张；返回手牌或洗回牌库。                                           |
| `makeDefenderCounterBonus`            | `per`                                      | 按当前防守宝可梦的伤害指示物数，在 D1 增加伤害；每个指示物的加值须为正整十数。                                   |

筛选与校验工具不单独注册 ID：[`card-filters.ts`](../../packages/rules/src/behaviors/card-filters.ts) 判断卡种与属性，[`energy-filters.ts`](../../packages/rules/src/behaviors/energy-filters.ts) 判断基本能量种类、已附能与古代宿主，[`parameters.ts`](../../packages/rules/src/behaviors/parameters.ts) 校验脚本参数形状。

## 检索、牌库顶与手牌

- [`deck-search.ts`](../../packages/rules/src/behaviors/deck-search.ts)：按卡种和前一步结果决定检索范围，私下选择后展示或洗牌。
  - `rules.brocks-scouting`、`w2.match-returned`、`w2.student`、`w3.store`。
  - `std.rocket-transceiver` 按支援者名称包含的文字筛选。手牌接收前公开选中的牌。
  - `std.delivery-drone` 检查紧邻的两枚硬币的最终结果，两枚都为正面才执行私下检索与洗牌。
  - `std.search-technical-machines`、`std.search-opposing-name` 分别私下检索招式学习器道具与对手场上同名宝可梦，公开入手后洗牌。
- [`deck-top.ts`](../../packages/rules/src/behaviors/deck-top.ts)：选择、排序、弃置牌库顶，或把检索到的牌私下置顶。
  - `rules.ciphermaniacs-codebreaking`、`rules.discard-opponent-top`、`w2.bug`、`w2.look-pokemon-trainer`、`w3.deck-reorder`。
  - `w4.rika`。
  - `std.hassel`、`std.top-four-supporters` 复用 `makeLookTopPickScript`；前者配合 `w3.letter` 检查上一个对手回合的昏厥，后者私看顶部四张选任意支援者公开入手并洗回余牌。
  - `std.inspect-top` 与 `std.shuffle-top-to-bottom` 接受 `count`。前者只供确认，后者仅打乱看到的牌并沉底。
- [`hand-draw.ts`](../../packages/rules/src/behaviors/hand-draw.ts)：按场面或奖赏张数抽牌、手牌补满、双方重洗手牌再抽。
  - `rules.coin-bonus`、`rules.lacey-prize-draw`、`rules.unfair-stamp`、`w2.bench-draw`、`w2.mc-bonus`。
  - `w3.grusha`、`w3.iris`、`w3.parasol`、`w3.surfer`。
  - `std.rocket-arianna`、`std.own-stadium-bonus`、`std.rival-supporter-draw`、`std.draw-two-if-ten` 分别按己方全场名称、竞技场归属、对手手牌中的支援者数和自身手牌门槛抽牌。
  - `std.brassius` 记录实际洗回的手牌数再多抽一张。`std.redraw-bottomed-hand` 读取上一段 `move_hand` 的实际沉底数，由对手补抽。
- [`hand-control.ts`](../../packages/rules/src/behaviors/hand-control.ts)：查看对方手牌、将手牌移至牌库或引导对方基础宝可梦上场。
  - `std.inspect-opposing-hand`、`w2.bottom-one`、`w2.return-pokemon`、`w3.erika`、`w3.grabber`。
  - `w4.night-academy`。
  - `std.discard-opponent-to-three` 由对手选择要弃的牌；`std.trim-both-hands-to-five` 依次让对手和自己把超过 5 张的手牌弃至 5 张。`std.ortega` 先由使用者检视并沉底一张，再由对手选择是否抽牌。
- [`deck.ts`](../../packages/rules/src/behaviors/deck.ts)：既有的同名检索和可放弃的牌库顶弃牌。
  - `rules.discard-top-up-to`、`rules.search-same-name-as-discard-pokemon`。
- [`hand.ts`](../../packages/rules/src/behaviors/hand.ts)：既有的检视手牌后施加状态或沉底训练家。
  - `rules.inspect-hand-bottom-trainer`、`rules.inspect-hand-paralyze-on-energy`。

## 能量与场区

- [`energy-attach-deck.ts`](../../packages/rules/src/behaviors/energy-attach-deck.ts)：从牌库检索并附着，处理不同属性或不同宿主。
  - `rules.crispin-distinct-basic-energy`、`w2.janine`。
  - `std.fire-to-chosen-bench` 先固定不同备战宿主，再私下分配牌库基本火能量后洗牌；`std.double-heads-attach-energy` 在紧邻两枚硬币均正面时检索附能并洗牌。
- [`energy-attach-discard.ts`](../../packages/rules/src/behaviors/energy-attach-discard.ts)：从弃牌区选择基本能量，记录分步选择的宿主。
  - `rules.sada-ancient-attach-draw`、`w2.trumpet`、`std.n-pp-up`。
- [`energy-attach-hand.ts`](../../packages/rules/src/behaviors/energy-attach-hand.ts)：从手牌按属性或具名宿主附着基本能量。
  - `std.attach-hand-water`、`std.iono-hand-lightning`、`std.ethan-hand-fire`、`std.attach-hand-grass-heal`（附着后仅回复实际宿主 30 HP）。
- [`energy-routing.ts`](../../packages/rules/src/behaviors/energy-routing.ts)：在己方或对方的不同宿主间转移能量。
  - `std.transfer-opponent-active`、`std.transfer-opponent-board`、`std.fan-transfer`（战斗场受招式正伤害时将攻击者 1 张能量整张转附至其备战）、`w2.poppy`、`w3.n-plan`。
- [`energy-discard.ts`](../../packages/rules/src/behaviors/energy-discard.ts)：从手牌或一至多个宿主弃能／卸除附着。
  - `rules.discard-own-board-basic-energy`、`rules.make-it-rain`、`std.discard-bench-energy-count`、`std.detach-one-each`（从对手指定宿主按当前用途各卸除至多 1 张道具与特殊能量）、`w2.enhanced`、`w2.hammer`、`w3.giacomo`。
- [`energy-special.ts`](../../packages/rules/src/behaviors/energy-special.ts)：特殊能量的有效供能、手贴触发及其结算。
  - `w2.enrich`、`w2.heal-attached`、`w2.ignition`、`w2.medical`、`w2.prism`。
- [`energy.ts`](../../packages/rules/src/behaviors/energy.ts)：既有的转移与从奖赏区附着能量。
  - `energy.transfer`、`prize.energy`。
- [`board-healing.ts`](../../packages/rules/src/behaviors/board-healing.ts)：单体或多体治疗、治疗的费用与目标限制。
  - `rules.heal-all-boards`、`rules.potion-one-damaged`、`w2.bianca`、`w2.moonlit`、`w3.saguaro`。
  - `std.clemonts-quick-wit` 治疗己方所有受伤的雷宝可梦。`std.heal-one-damaged-60` 记录实际回复的宿主，后接 `std.discard-energy-after-healing` 时只允许从该宿主弃能。
  - `std.heal-current-active`（接受整十数 `amount` 参数）、`std.heal-and-clear-conditions`（回复 60 并清除全部特殊状态）、`std.heal-tera-team`（回复己方全部太晶宝可梦）、`std.arven-sandwich`（按己方战斗场名称前缀回复 100 或 30）。
- [`board-evolution.ts`](../../packages/rules/src/behaviors/board-evolution.ts) 处理效果进化。
  - `std.salvatore` 从牌库选择没有印刷特性的进化卡，再选择匹配的宿主。普通手牌进化的时点限制不适用。
- [`board-recovery.ts`](../../packages/rules/src/behaviors/board-recovery.ts)：从弃牌区回收或将场上的宝可梦连同附着回手。
  - `w2.ash`、`w2.tulip`、`w3.mimosa`、`w3.nemona`、`w3.penny`、`w3.recover-supporters`、`std.recover-basic-lightning`、`std.recover-basic-grass`。
- [`field.ts`](../../packages/rules/src/behaviors/field.ts)：既有的弃能治疗与打乱双方备战区。
  - `rules.heal-discard-psychic-energy`、`rules.shuffle-self-and-opponent-bench`。
- [`recovery.ts`](../../packages/rules/src/behaviors/recovery.ts)：弃牌区动作与费用。
  - `discard.recover`。

## 战斗、时点与准入

- [`action-gates.ts`](../../packages/rules/src/behaviors/action-gates.ts)：只检查发动前提；接下来的声明式节点负责执行。
  - `rules.require-discard-basic-energy`、`rules.require-opposing-active-energy`、`w2.require-rival-energy`、`w2.roark`、`w3.letter`。
  - `std.require-rocket-knockout` 检查上一对手回合己方火箭队的宝可梦昏厥记录，并在排除使用中的支援者后确认至少一方能洗回或抽牌。
  - `std.require-rocket-pair`、`std.require-poisoned-opponent` 分别检查己方战斗与备战组合、对手战斗宝可梦的中毒状态。
  - `std.require-last-card`、`std.require-two-other-cards`、`std.require-rival-hand` 检查使用前的手牌数量。
  - `std.require-second-opening-turn`、`std.require-supporter-and-damage`、`std.require-deck-or-rival-bench`、`std.require-deck-or-hidden-prize` 检查后攻首回合、支援者使用与受伤记录、抽牌或后续效果是否可执行。
  - `std.require-own-damage`、`std.require-active-damage`、`std.require-damaged-dragon-active`、`std.require-either-redraw`、`std.magnetic-absorption` 检查己方全场／战斗场／龙属性受伤、双方重洗可行性及弃牌区斗能自附前提。
- [`combat-passives.ts`](../../packages/rules/src/behaviors/combat-passives.ts)：战斗查询、防护与伤害修正，也包括受伤反击和奖赏修正。
  - `rules.defiance-band`、`rules.luxurious-cape`、`rules.pokemon-league-headquarters`、`rules.rescue-board`、`rules.shaymin-flower-curtain`。
  - `std.cover-protection`、`std.defender-counters-10`、`std.defender-counters-30`、`std.defender-counters-40`、`std.defender-counters-50`。
  - `std.primordial-root`、`std.protect-next-attack-turn`、`std.retaliate-three`、`std.rocket-energy-bonus`、`w2.mochi`。
  - `w2.retaliate`、`w3.briar-gate`、`w4.legacy-energy`、`w4.mist-energy`、`w4.rocket-watchtower`。
  - `std.counter-gain`、`std.hop-headband` 在费用增加后只抵扣一个无属性需求；`std.gravity-gemstone`、`std.raise-rival-active-retreat` 与 `std.free-retreat-with-lightning` 处理撤退费用修正；`std.defiance-vest`、`std.stage-one-active-damage`、`std.hop-active-damage` 处理 D2/D5 伤害修正；`std.special-attached-max-hp` 处理有效特殊能量最大 HP 加成；`std.loyal-prize-reduction` 与 `std.lillie-pearl` 处理受对手招式伤害昏厥时的减奖。
- [`combat-triggers.ts`](../../packages/rules/src/behaviors/combat-triggers.ts)：手贴能量、受击反制、宿主昏厥或回合末触发的后续效果。
  - `w4.calamitous-snowy-mountain`、`w4.cursed-duster`、`w4.leftovers`、`w4.powerglass`、`w4.vengeful-punch`。
  - `std.end-turn-after-supporter` 让支援者完成结算后进入正常的回合结束流程。
  - `std.rocket-hypnosis`（己方战斗场具名宿主受招式正伤害时令攻击者睡眠）、`std.family-damage-response`（己方战斗场受招式正伤害时按活跃宿主与家族成员数放指示物）。
- [`passives.ts`](../../packages/rules/src/behaviors/passives.ts)：既有的道具、竞技场、状态和特性被动。
  - `basic_lock`、`block_items_and_tools`、`burn_lock`、`checkup_counters_on_abilities`、`cure.conditions`。
  - `cure.poison`、`devolve`、`double_sleep`、`energy.aurora`、`energy.boomerang`。
  - `energy.capture`、`energy.gift`、`energy.jet`、`energy.recycle`、`energy.reversal`。
  - `exempt`、`gas`、`heal`、`nightmare`、`opposing_basics`。
  - `other_exempt`、`poison_sac`、`protect_bench_damage`、`repeat`、`reroll`。
  - `rps_block`、`rule.prism`、`search`、`sleep_heal`、`stadium.burn`。
  - `stadium.festival`、`stadium.forest`、`stadium.lost`、`stadium.replace`、`stadium_lock`。
  - `suppress_active`、`suppress_box`、`survive`、`tool.expire`、`tool.survive`。
- [`prizes.ts`](../../packages/rules/src/behaviors/prizes.ts)：奖赏交换与牌库顶交换。
  - `prize.exchange`、`rules.swap-opponent-prize-deck-top`。
  - `std.inspect-hidden-prizes` 只检视己方反面奖赏卡。`std.redeemable-ticket` 先私下选择放置顺序，再重洗现有奖赏卡、沉底并补齐原有槽位。
- [`resources.ts`](../../packages/rules/src/behaviors/resources.ts)：支付手牌、牌库顶和场上能量等资源及展开奖赏。
  - `resource.discard_hand_energy`、`resource.discard_top`、`resource.lost_board_energy`、`resource.reveal_prize`。
- [`tactics.ts`](../../packages/rules/src/behaviors/tactics.ts)：行动封锁、昏厥、缩减备战及区域移动。
  - `bench.reduce`、`exchange.hand-top`、`hand.return-pokemon`、`knockout.at-end`、`knockout.defender`。
  - `knockout.source`、`lock.attack`、`lock.hand`、`lock.trainers`、`mill.deck`。

## M7.11：竞技 ex 的新增脚本

[准入与暂缓账本](../archive/milestones/std-ex-core-m711.md)逐张列出印刷、进化链、官方裁定与不可近似的反例。本批新增 11 个语义 ID，其余机制复用旧脚本或核心 DSL。

| 机制模块                                                                                  | 脚本 ID 与边界                                                                                                                                                           |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [deck-filtered-search.ts](../../packages/rules/src/behaviors/deck-filtered-search.ts)     | `std.require-deck-and-bench-room` 只校验非空牌库与可用备战位，检索和重洗交给原 DSL；`std.search-basic-water` 私下选择最多两张基本水能量，公开实际入手牌后洗牌。          |
| [energy-attach-pool.ts](../../packages/rules/src/behaviors/energy-attach-pool.ts)         | `std.attach-discard-two-one-bench` 将公开弃牌区选中的基本能量附给同一备战宿主；`std.attach-discard-fighting-basics` 只允许基本斗及斗属性基础宿主，逐张分配，可重复宿主。 |
| [energy-switch-routing.ts](../../packages/rules/src/behaviors/energy-switch-routing.ts)   | `std.switch-source-transfer-energy` 只在来源成功换入战斗场后转能；不把普通换入视为手牌登场。                                                                             |
| [hand-reset.ts](../../packages/rules/src/behaviors/hand-reset.ts)                         | `std.opening-discard-redraw` 判定自己本人首回合，弃掉全部手牌并尽力抽六张；具名限次由定义控制。                                                                          |
| [damage-suppression.ts](../../packages/rules/src/behaviors/damage-suppression.ts)         | `std.suppress-damaged-opponents-excluded` 限来源在战斗场，并排除对手未受伤宝可梦和小写 ex。                                                                              |
| [board-switch-gates.ts](../../packages/rules/src/behaviors/board-switch-gates.ts)         | `std.require-other-same-type-bench` 把换位前提放到特性宣告：必须有己方同属性、不同卡名的备战。                                                                           |
| [hand-energy-cost.ts](../../packages/rules/src/behaviors/hand-energy-cost.ts)             | `std.discard-basic-grass-for-bench-counters` 先检查对手备战及基本草手牌，支付后由原 DSL 选择目标并放指示物。                                                             |
| [water-energy-selection.ts](../../packages/rules/src/behaviors/water-energy-selection.ts) | `std.discard-up-to-two-basic-water` 把实际弃牌张数交给伤害计算；`std.recover-three-basic-water` 复用 `makeDiscardRecoveryScript` 从公开区回手。                          |

## M7.12：标准非 ex 高频机制新增脚本

[准入与暂缓账本](../archive/milestones/std-non-ex-templates-m712.md)记录整句匹配、印刷与进化链。下列 12 个机制域新增 34 个语义 ID；没有改变既有脚本 ID。短脚本也使用与其他规则相同的声明式编制、时点、目标保护、快照校验和真实对局回归约束。

### 战斗查询、反应和受伤依据

- [`combat-count-bonuses.ts`](../../packages/rules/src/behaviors/combat-count-bonuses.ts)：以下 21 个 ID 只在执行招式的 D1 阶段计算，不修改其他卡牌或后续招式。
  - `std.defender-counters-20`：每个防守方伤害指示物增加 20 伤害，复用 `makeDefenderCounterBonus`。
  - `std.own-tools-per-30`：己方场上每一张实际附着的宝可梦道具增加 30 伤害。
  - `std.prize-behind-80`、`std.prize-behind-90`、`std.prize-behind-100`：仅在自己剩余奖赏卡严格多于对手时增加对应伤害。
  - `std.source-tool-40`、`std.source-tool-60`、`std.source-tool-80`：攻击来源有宝可梦道具；`std.defender-tool-80`：防守目标有宝可梦道具。
  - `std.source-special-energy-90`、`std.source-special-energy-100`、`std.source-special-energy-140`：攻击来源实际附着特殊能量卡，不按有效供能单位重复计数。
  - `std.defender-poison-60`、`std.defender-poison-90`、`std.defender-poison-100`、`std.defender-poison-120`：防守目标中毒。
  - `std.defender-burn-40`：防守目标灼伤；`std.defender-confusion-90`：防守目标混乱。
  - `std.defender-condition-70`、`std.defender-condition-120`：防守目标至少有一种特殊状态；`std.source-condition-160`：攻击来源至少有一种特殊状态。
- [`combat-protection.ts`](../../packages/rules/src/behaviors/combat-protection.ts)：
  - `std.block-ex-v-damage` 在 D6 防止对手宝可梦 ex、V、VMAX、VSTAR、V-UNION 对本宿主的实际招式伤害，不防止招式效果或指示物放置；伤害穿透及特性压制仍然适用。
  - `std.retaliate-burn`、`std.retaliate-poison` 在宿主位于战斗场且受对手正数实际招式伤害时于 A4 预约反应，在 A6 只向仍处于战斗场的原攻击者施加对应状态，尊重特性保护。不改施于替换上场者、备战者或已离场者，来源受致命伤害也不取消已预约反应。
- [`combat-bench-protection.ts`](../../packages/rules/src/behaviors/combat-bench-protection.ts)：`std.protect-self-on-bench` 只在宿主自己处于备战区时于 D6 防止对手的招式伤害，不保护其他备战或阻止伤害指示物放置。
- [`coin-damage.ts`](../../packages/rules/src/behaviors/coin-damage.ts)：`std.two-heads-bonus-count` 在 A4 检查紧邻的两枚硬币组，按最终采用结果返回一次或零次加伤计数，须与 `preDamageCount` 组合；不把一正一反解释成半额加伤。
- [`attack-restriction.ts`](../../packages/rules/src/behaviors/attack-restriction.ts)：`std.lock-executed-slot-next-turn` 在招式效果中把当前使用者实际拥有且执行的招式槽绑定到本实体，下一个自己的回合结束前禁止该槽；转入备战、进化按原招式效果清除规则解除。复制别人的槽不锁原宣告槽或其他同名槽。
- [`board-damage-healing.ts`](../../packages/rules/src/behaviors/board-damage-healing.ts)：`std.heal-actual-active-damage` 在 A5 读取本次击中对手当前战斗宝可梦的 D6 实际伤害，核验该次攻击使用者仍为己方战斗对象，回复对应 HP；无正数实际伤害则不回复。

### 受控场区操作与隐藏信息

- [`board-targeted-healing.ts`](../../packages/rules/src/behaviors/board-targeted-healing.ts)：`std.heal-selected-pokemon` 参数 `amount`（10～990 的整十数）及必填 `benchOnly` 布尔值，选择己方一只实际受伤的全场或备战宝可梦，按实际移除的指示物结算。
- [`board-counters.ts`](../../packages/rules/src/behaviors/board-counters.ts)：`std.place-opposing-active-counters` 参数 `count`（1～60 个指示物），只向对手当前战斗宝可梦放置，受效果保护约束，不经过 D1～D6 伤害。
- [`energy-source-routing.ts`](../../packages/rules/src/behaviors/energy-source-routing.ts)：`std.transfer-source-energy` 参数 `count`（1 或 `"all"`）、可选 `spread: true`、可选 `basicOnly: true`。从己方战斗宝可梦选择整张附着能量，目标限定己方备战；默认转至同一目标，`spread` 允许重新分配每张能量。选择及冷恢复均验证持久分配，冻结目标后转移，实际张数守恒。
- [`energy-typed-discard.ts`](../../packages/rules/src/behaviors/energy-typed-discard.ts)：`std.discard-source-typed-energy` 参数 `amount`（1～60 个有效供能单位）、`attribute`（能量属性代码）。从己方战斗宝可梦按指定属性弃置整张能量卡，联合验证有效供能组合，拒绝多余卡；不足指定数时尽可能处理，不按卡张数假定供能单位数。
- [`hand-blind-discard.ts`](../../packages/rules/src/behaviors/hand-blind-discard.ts)：`std.blind-discard-hand` 仅向使用者提供对方手牌的盲选位置，不先展示卡面，由原引擎在弃牌前随机化对应关系并公开实际弃牌；空手牌无选择。
- [`deck-top-selection.ts`](../../packages/rules/src/behaviors/deck-top-selection.ts)：`std.choose-discard-top` 私看自己牌库顶一张，随后选择保留或弃置；空牌库无提示，冷恢复验证先前已进入检视步骤，不能用丢弃选择绕过检视。

## M7.14 旗舰与同机制回补

[准入账本](../archive/milestones/std-flagship-backfill-m714.md)列出逐张证据和裁定。以下 15 个新 ID 经 [index.ts](../../packages/rules/src/behaviors/index.ts) 注册。

- [action-gates.ts](../../packages/rules/src/behaviors/action-gates.ts) 的 `std.opening-supporter` 仅豁免首回合时点，`std.require-active-festival` 校验己方战斗宝可梦的有效祭典乐舞和非空牌库。
- [attack-restriction.ts](../../packages/rules/src/behaviors/attack-restriction.ts) 的 `std.require-last-rival-prize`、`std.block-second-opening` 绑定招式并检查借招。可压制的 `std.require-four-rocket` 只约束宿主，按己方当前形态计数。
- [combat-protection.ts](../../packages/rules/src/behaviors/combat-protection.ts) 的 `std.pierce-opposing-active` 限宿主攻击对手战斗目标，`std.block-basic-ex` 在 D6 检查对手攻击者的基础阶段及 ex 标签。
- [board-entry-triggers.ts](../../packages/rules/src/behaviors/board-entry-triggers.ts) 的 `std.opposing-hand-energy-counters` 仅旁观对手手牌附能。`std.entry-opposing-counters` 与 `std.entry-gather-fire` 使用换入事实，分别固定向一只对手宝可梦放两枚指示物、将其他宿主的有效火能量转给换入实体。
- [energy-return.ts](../../packages/rules/src/behaviors/energy-return.ts) 的 `std.return-one-energy`、`std.return-two-energy`、`std.return-rival-energy` 按有效单位选择，整卡回拥有者手牌。`std.return-all-energy-bonus` 选择全部回手时只计一次加成。
- [energy-discard.ts](../../packages/rules/src/behaviors/energy-discard.ts) 的 `std.discard-bench-energy-count` 可拒绝，选择至多两张己方备战能量，返回实际弃牌张数。

## 兼容性与验金脚本

- [`embrace.ts`](../../packages/rules/src/behaviors/embrace.ts)：从弃牌区附着超能量的历史兼容动作。
  - `embrace`。
- [`festival.ts`](../../packages/rules/src/behaviors/festival.ts)：特定竞技场在场时可再次使用招式。
  - `festival`。
- [`harmony.ts`](../../packages/rules/src/behaviors/harmony.ts)：从手牌批量附着能量的历史兼容动作。
  - `harmony`。
- [`perfection.ts`](../../packages/rules/src/behaviors/perfection.ts)：借用备战区或弃牌区宝可梦的招式。
  - `perfection`。
- [`rewrite.ts`](../../packages/rules/src/behaviors/rewrite.ts)：历史卡牌效果改写。
  - `rewrite`。
- [`litmus.ts`](../../packages/rules/src/behaviors/litmus.ts)：跨机制交互验金。
  - `rules.amp-you-very-much`、`rules.painful-spoons`、`tool.island-challenge-amulet`。
- [`verification.ts`](../../packages/rules/src/behaviors/verification.ts)：验证输入、效果恢复、时点和区域操作的测试脚本。
  - `verify.attach_discard`、`verify.borrow`、`verify.declaration`、`verify.designate`、`verify.detach`。
  - `verify.discard-before`、`verify.discard_energy`、`verify.duel`、`verify.end_requirement`、`verify.extra_turn`。
  - `verify.force_tails`、`verify.gx_survival`、`verify.pause`、`verify.prize_swap`、`verify.reset_prizes`。
  - `verify.restore_prizes`、`verify.return_bench`、`verify.return_opponent`、`verify.rps`、`verify.trainer_lock`。
  - `verify.transfer_energy`。

## M7.15 标准构筑轴

- [energy-attach-hand.ts](../../packages/rules/src/behaviors/energy-attach-hand.ts) 的 `std.attach-hand-water` 标为 `attach_energy`。先选择手牌中的基本水能量，再选择己方可附着宿主。恢复时重验所选卡，附着不占通常次数。
- [action-gates.ts](../../packages/rules/src/behaviors/action-gates.ts) 的 `std.require-opening-turn` 检查己方个人回合数。具名限额、HP 上限、属性、公开与洗牌由定义负责。
- [attack-restriction.ts](../../packages/rules/src/behaviors/attack-restriction.ts) 的 `std.fail-without-stadium` 只用于无附加效果的纯伤害招式。没有竞技场时在 D1 归零，保留宣言和回合消耗。适用边界见 [M7.15 账本](../archive/milestones/std-presets-m715.md)。

## M7.17 零核心定点回补

[准入账本](../archive/milestones/std-backfill-m717.md)记录本批 9 张新定义与 12 张存量标准资格补齐。本批利用 M7.16 定向原语新增 5 个可复用脚本 ID（注册总数 277）：

- [combat-attack-ops.ts](../../packages/rules/src/behaviors/combat-attack-ops.ts)：
  - `std.knockout-defender-recoil`：参数 `amount`（10～1000 的整十数）。先尝试直接昏厥对手战斗宝可梦，仅在直接昏厥成功落地后对自身结算真实招式反冲伤害。
  - `std.optional-discard-stadium`：场上存在竞技场时提供 `optional_stadium_discard` 选择；弃置成功返回 `1`，配合 `preDamageCount` 结算增伤。
  - `std.attack-bench-damage`：参数 `side`（`"self" | "opponent"`）与 `amount`（10～1000 的整十数）。在 A5 选择指定一方 1 只备战宝可梦并结算真实招式伤害（尊重太晶与备战防伤）。
- [energy-return.ts](../../packages/rules/src/behaviors/energy-return.ts) 的 `std.optional-shuffle-source-energy`：参数 `amount`（1～60 个能量单位）。先提供可选确认，再按最小覆盖集逐卡选择己方战斗宝可梦的附着能量并原子洗回牌库。
- [passives.ts](../../packages/rules/src/behaviors/passives.ts) 的 `std.suppress-self-knockout`：声明 `benchSuppression: true`，借助 `isSelfKnockoutAbility` 在场上（含备战区）消除双方全部令自身昏厥的特性。

## M7.18–M7.19 准入脚本（已归并至领域模块）

原 `m718*` / `m719*` 里程碑行为文件已按能力领域拆并至既有模块，不改变任何 `CardScript.id`；各波次印刷清单、进化前身与暂缓边界仍以对应准入账本为准。

### M7.18a 标准训练家

适用范围、复用定义与未准入的边界见[训练家账本](../archive/milestones/std-trainers-m718a.md)。

- [`action-gates.ts`](../../packages/rules/src/behaviors/action-gates.ts)：`std.require-own-damage`、`std.require-active-damage`、`std.require-damaged-dragon-active`、`std.require-either-redraw`。
- [`hand-control.ts`](../../packages/rules/src/behaviors/hand-control.ts)：`std.trim-both-hands-to-five`。
- [`combat-passives.ts`](../../packages/rules/src/behaviors/combat-passives.ts)：`std.defiance-vest`、`std.stage-one-active-damage`。
- [`board-healing.ts`](../../packages/rules/src/behaviors/board-healing.ts)：`std.heal-current-active`；[`board-recovery.ts`](../../packages/rules/src/behaviors/board-recovery.ts)：`std.recover-basic-lightning`。
- [`deck-search.ts`](../../packages/rules/src/behaviors/deck-search.ts)：`std.search-technical-machines`、`std.search-opposing-name`；[`deck-top-selection.ts`](../../packages/rules/src/behaviors/deck-top-selection.ts)：`std.bottom-seven-pokemon`、`std.reveal-opposing-bench`。
- [`board-counters.ts`](../../packages/rules/src/behaviors/board-counters.ts)：`std.two-counters-opponent`、`std.two-counters-own-active`。
- [`energy-routing.ts`](../../packages/rules/src/behaviors/energy-routing.ts)：`std.fan-transfer`；[`energy-discard.ts`](../../packages/rules/src/behaviors/energy-discard.ts)：`std.detach-one-each`。

### M7.18b

[二期 ex 准入账本](../archive/milestones/std-ex-m718b.md)列出实卡与前身。

- [`energy-attach-hand.ts`](../../packages/rules/src/behaviors/energy-attach-hand.ts)：`std.iono-hand-lightning`、`std.ethan-hand-fire`；[`energy-attach-deck.ts`](../../packages/rules/src/behaviors/energy-attach-deck.ts)：`std.fire-to-chosen-bench`。
- [`action-gates.ts`](../../packages/rules/src/behaviors/action-gates.ts)：`std.magnetic-absorption`。
- [`combat-protection.ts`](../../packages/rules/src/behaviors/combat-protection.ts)：`std.block-effective-ability-damage`、`std.crystal-scales`。
- [`combat-count-bonuses.ts`](../../packages/rules/src/behaviors/combat-count-bonuses.ts)：`std.poisoned-attacker-130`。
- [`combat-passives.ts`](../../packages/rules/src/behaviors/combat-passives.ts)：`std.free-retreat-with-lightning`、`std.loyal-prize-reduction`。

### M7.19a 标准训练家二期

每张卡的适用条件和未准入机制见[二期账本](../archive/milestones/std-trainers-m719a.md)。

- [`board-healing.ts`](../../packages/rules/src/behaviors/board-healing.ts)：`std.heal-and-clear-conditions`、`std.heal-tera-team`、`std.arven-sandwich`。
- [`hand-draw.ts`](../../packages/rules/src/behaviors/hand-draw.ts)：`std.draw-two-if-ten`；[`deck-top.ts`](../../packages/rules/src/behaviors/deck-top.ts)：`std.top-four-supporters`。
- [`energy-attach-deck.ts`](../../packages/rules/src/behaviors/energy-attach-deck.ts)：`std.double-heads-attach-energy`；[`energy-attach-discard.ts`](../../packages/rules/src/behaviors/energy-attach-discard.ts)：`std.n-pp-up`。
- [`combat-passives.ts`](../../packages/rules/src/behaviors/combat-passives.ts)：`std.hop-headband`、`std.hop-active-damage`、`std.lillie-pearl`；[`combat-triggers.ts`](../../packages/rules/src/behaviors/combat-triggers.ts)：`std.rocket-hypnosis`。

### M7.19b

[标准 ex 三期](../archive/milestones/std-ex-m719b.md)列出实卡、前身与暂缓边界。

- [`combat-attack-ops.ts`](../../packages/rules/src/behaviors/combat-attack-ops.ts)：`std.optional-discard-named-tool-reduction`、`std.knockout-opponent-active-basic`、`std.knockout-opponent-bench-basic`、`std.stadium-poison`。
- [`board-counters.ts`](../../packages/rules/src/behaviors/board-counters.ts)：`std.discard-grass-counter-shuffle`、`std.choose-self-counters`。
- [`energy-attach-hand.ts`](../../packages/rules/src/behaviors/energy-attach-hand.ts)：`std.attach-hand-grass-heal`；[`board-recovery.ts`](../../packages/rules/src/behaviors/board-recovery.ts)：`std.recover-basic-grass`。
- [`combat-triggers.ts`](../../packages/rules/src/behaviors/combat-triggers.ts)：`std.family-damage-response`；[`combat-protection.ts`](../../packages/rules/src/behaviors/combat-protection.ts)：`std.energized-team-effect-guard`。
- [`combat-passives.ts`](../../packages/rules/src/behaviors/combat-passives.ts)：`std.special-attached-max-hp`、`std.raise-rival-active-retreat`；[`combat-count-bonuses.ts`](../../packages/rules/src/behaviors/combat-count-bonuses.ts)：`std.played-supporter-bonus`、`std.grass-energized-bench`。

## M7.20a

| 脚本                                                                                                                          | 输入与边界                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `std.ko-inherit-basic`、`std.ko-inherit-lightning`                                                                            | [昏厥能量继承](../../packages/rules/src/behaviors/knockout-energy.ts)；前者仅己方战斗对象的一张基本能量到道具宿主，后者从任一己方昏厥目标选一张有效供雷卡到特性宿主。 |
| `std.ko-split-basic`、`std.ko-share-water`                                                                                    | 前者仅有效撤退费用等于 4 的战斗宿主，可逐张指定（可重复）备战目的地；后者至多两张有效供水卡共用一个备战目的地。                                                       |
| `std.ko-return-basic-water`                                                                                                   | K2 可选全部命名的基本水，直接回手，不可拆选或经弃牌。                                                                                                                 |
| `std.shuffle-own-bench-group`、`std.shuffle-rival-bench-group`、`std.return-own-bench-group`、`std.return-rival-active-group` | [单组离场](../../packages/rules/src/behaviors/board-return.ts)；包含全部层与附着物，只对选定对象，不能复用来模拟同库多组一洗。                                        |
| `std.return-two-rival-energy`                                                                                                 | [能量直接归还](../../packages/rules/src/behaviors/energy-return.ts)；攻击方指定对方战斗对象上的能量单位；一张多单位卡不可拆分，或连续选择两张单单位卡。               |

## M7.20b

| 模块                                                                       | 脚本                                                              | 复用边界                                                                                                               |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| [属性减伤](../../packages/rules/src/behaviors/combat-damage-reduction.ts)  | `std.consume-typed-damage-reduction`                              | 参数 `attribute` 指攻击者属性；仅 D5 对手攻击，提交消费与减伤同批。                                                    |
| [检查时中毒](../../packages/rules/src/behaviors/checkup-poison.ts)         | `std.forested-poison`、`std.active-rival-poison`                  | C1 对非恶目标 +2，或仅己方战斗场宿主对对手 +5。                                                                        |
| [进入战斗场](../../packages/rules/src/behaviors/energy-attach-on-entry.ts) | `std.entry-attach-grass`                                          | 己方回合；optional 内检索最多 3 张基本草贴源宿主并洗牌。                                                               |
| [单位能量转移](../../packages/rules/src/behaviors/energy-unit-routing.ts)  | `std.route-source-energy-units`                                   | 参数 `amount`；按有效单位选整卡，只能转到同一备战，不得冗余。                                                          |
| [回合末牌区操作](../../packages/rules/src/behaviors/turn-end-zones.ts)     | `std.active-end-mill-five`、`std.end-refill-eight`                | 己方战斗场必磨 5；己方场上可选补手到 8。                                                                               |
| [整组返库](../../packages/rules/src/behaviors/bench-deck-return.ts)        | `std.keep-three-rival-bench`、`std.return-attacker-before-search` | 攻击方选定对手留下的三只，其余按离场前的场面统一判定防护，归还后单洗；或只执行攻击者整组回库，将最终洗牌留给后续 DSL。 |

两张场地直接用静态 D5，不另注册脚本。另复用 `std.transfer-source-energy` 与 `std.return-one-energy`；全部实卡与暂缓反例见[归档账本](../archive/milestones/std-primitives-m720b.md)。

## M7.20c

优先使用现有能力：五只 ex 复用公开区与私密牌库操作、实体移动能量、执行槽限用、伤害表达式及引擎原有真实备战伤害；并非每一张新卡都需 L5。

| 模块                           | CardScript.id                                                               | 何时复用                                                     |
| ------------------------------ | --------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `attachment-distribution`      | `std.attach-one-each-future`                                                | 按不同未来宿主分配公开弃牌区基本能量                         |
| `attachment-switch-actions`    | `std.switch-transfer-source-energy` / `std.transfer-switched-source-energy` | 两步连续节点：从真实换位结果绑定旧、新实体，再选附着能量转移 |
| `board-clear-attachments`      | `std.clear-rival-tools-special-stadium`                                     | 清理对方所有道具与特殊能量，并处理竞技场离场                 |
| `deck-selection-actions`       | `std.search-distinct-basic-energies` / `std.search-discard-any`             | 私密检索，分别按基本能量属性去重或将任选牌送弃牌区           |
| `trainer-counts`               | `std.draw-own-ancient-count` / `std.burn-confuse-opponent-active`           | 自己场面计数与有实际效果的双特殊状态                         |
| `energy-attach-after-knockout` | `std.attach-discard-type-after-knockout`                                    | 上个对手回合昏厥，在公开弃牌区按 `attribute` 筛选基本能量    |
| `energy-return-opponent`       | `std.return-opponent-energy`                                                | 按 `scope` 与 `secondOpening` 限制从对方场上归还实体能量     |
| `stadium-retreat`              | `std.retreat-free-by-name-prefix`                                           | 在双边竞技场中按 `prefix` 将实际撤退费用归零                 |

准入印刷、进化前身与未准入边界见[标准竞技卡账本](../archive/milestones/std-meta-m720c.md)。

## M7.21a

[标准核心轴](../../packages/rules/src/behaviors/std-m721a-axis.ts)按窗口复用，印刷见[准入表](../archive/milestones/std-meta-m721a.md)。

| 窗口     | CardScript.id                                                | 条件                                                       |
| -------- | ------------------------------------------------------------ | ---------------------------------------------------------- |
| 手动特性 | `std.require-nonempty-deck`、`std.discard-energy-refill-six` | 检索前只查牌库非空；弃能后不足六张才允许支付               |
| D1       | `std.rival-ability-count-50`、`std.cynthia-bench-counters`   | 对手全场按拥有有效特性的实体计数；己方只计竹兰的备战宝可梦 |
| D1       | `std.evolved-from-gimmighoul-90`                             | 本回合进化且前一层为索财灵                                 |
| D2       | `std.active-ability-bonus-50`                                | 特性宿主攻击对手有有效特性的战斗宝可梦                     |
| A5       | `std.paralyze-after-attack-knockout`                         | 与伤害表达式共用上个对手回合因招式伤害昏厥的判定           |

## M7.21 Batch 2

[并行批次脚本](../../packages/rules/src/behaviors/std-m721b-meta.ts)与[准入表](../archive/milestones/std-meta-m721b.md)对应。两批共用 [`action-gates.ts`](../../packages/rules/src/behaviors/action-gates.ts) 中的 `std.require-nonempty-deck`。沿用 `std.rocket-energy-bonus` 与 `std.defender-counters-30`。

| 脚本 ID                                                          | 适用边界                                                                                                                |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `std.require-nonempty-deck`                                      | 手动检索特性只检查公开的牌库余量，不预查私有目标                                                                        |
| `std.fire-off`、`std.moss-agate`                                 | 按有效火能量从备战转附整卡至战斗场，或仅回复己方备战各 100 HP                                                           |
| `std.toxic-powder`                                               | 使用者附有指定道具才可发动，双方战斗宝可梦分别判定中毒免疫                                                              |
| `std.rocket-factory`                                             | 名字含「火箭队」的支援者须配置 `supporterKey: "rocket"`。从手牌使出时写入当回合记录，换回合清除，竞技场按使用者限次抽 2 |
| `std.mimic-gem`、`std.gutsy-swing`                               | 对手战斗宝可梦为太晶时开放复制，或使用者处于特殊状态时免除本槽费用                                                      |
| `std.rocket-veil`、`std.spherical-shield`、`std.block-ex-damage` | 分别保护基础火箭队免受招式效果、备战免受伤害与效果、自身免受 ex 招式伤害                                                |
| `std.love-resonance`、`std.melting-ground`                       | D1 查询双方场上属性交集或任一方的竞技场，弃置竞技场由 A5 执行                                                           |

## M7.21 Batch 4

[费用与限制](../../packages/rules/src/behaviors/attack-cost-and-locks.ts)以 `std.anti-plasma` 改写费用、`std.crystal` 减任意属性、`std.dazzling-gaze` 增无色。弃牌区自身限制用 `std.discard-seal`，`std.neutral-center` 复用并单独检查竞技场窗口。`std.mycelium` 同时核对行动者、拥有者、去向和原因。

[进化与借招](../../packages/rules/src/behaviors/evolution-and-borrowing.ts)区分时点与进化线放宽。`std.great-tree` 暂存目标和第一阶段，一次提交并洗牌。`std.deep-memory` 只读进化前层，`std.memory-spiral` 仅授权宿主使用备战招式。[招式与返库](../../packages/rules/src/behaviors/attacks-and-returns.ts)的 `std.angelite` 以己方上回合执行的招式名判断，选中各组共同判定保护后只洗一次。参见[实卡登记](../archive/milestones/std-meta-m721c.md)。

## M7.22a

[条件伤害](../../packages/rules/src/behaviors/combat-conditional-damage.ts)的 `std.scatter-six-hits` 在可恢复步骤里暂存六次目标选择，按实体合并后走招式伤害，槽上关闭弱抗。`std.optional-recoil-boost` 将加伤和自伤绑定于同一次选择。`std.stadium-bench-blast` 在场上存在竞技场时先伤害备战再弃场。`std.low-deck-bench-blast` 在牌库不超过三张时选至多两只不同备战，有两只时必须选足。`std.darkness-power` 在最大 HP 与 D2 查询中都读取当前有效恶能量。

[能量选择](../../packages/rules/src/behaviors/energy-zone-selection.ts)的 `std.dig-fighting-energy` 私下选择零至三张基本斗能量，弃置后洗牌。`std.energy-exchange-gate` 按任一段可执行开放支援者，随后由已有的 `std.return-rival-energy` 和 `std.attach-hand-to-active` 各自检查实际可用的能量。见[印刷与暂缓表](../archive/milestones/std-meta-m722a.md)。
