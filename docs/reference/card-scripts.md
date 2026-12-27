---
owner: card-data
status: active
last_reviewed: 2026-12-27
---

# CardScript 能力索引

## 写新卡前先查机制

优先使用现有声明式节点。确需 L5 时，先查下面的脚本 ID 和 [`combinators.ts`](../../packages/rules/src/behaviors/combinators.ts) 的工厂：能直接复用就引用原 ID，只有参数不同就使用工厂生成脚本。需要新逻辑时，放入职责相符的机制模块；过大再按选择来源、目标区域或触发时点细分。

自 M7.10 起，不再新增按波次（`w*`）、里程碑（`m7*`）或单一卡组命名的 behavior 文件。文件名表示机制，`CardScript.id` 是内容源持久引用；移动脚本不改 `w2.*`、`w3.*` 等已有 ID。各域只向下依赖引擎、工厂或筛选工具，不反向导入聚合入口。新增脚本由 [`index.ts`](../../packages/rules/src/behaviors/index.ts) 注册到 `DEFAULT_RULE_SCRIPTS`。

特殊能量、道具、竞技场和训练家的组合示例与裁定边界见 [M7.10 准入账本](std-trainers-energy-m710.md)。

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
- [`deck-top.ts`](../../packages/rules/src/behaviors/deck-top.ts)：选择、排序、弃置牌库顶，或把检索到的牌私下置顶。
  - `rules.ciphermaniacs-codebreaking`、`rules.discard-opponent-top`、`w2.bug`、`w2.look-pokemon-trainer`、`w3.deck-reorder`。
  - `w4.rika`。
  - `std.hassel` 复用 `makeLookTopPickScript`，配合 `w3.letter` 检查上一个对手回合的昏厥。
  - `std.inspect-top` 与 `std.shuffle-top-to-bottom` 接受 `count`。前者只供确认，后者仅打乱看到的牌并沉底。
- [`hand-draw.ts`](../../packages/rules/src/behaviors/hand-draw.ts)：按场面或奖赏张数抽牌、手牌补满、双方重洗手牌再抽。
  - `rules.coin-bonus`、`rules.lacey-prize-draw`、`rules.unfair-stamp`、`w2.bench-draw`、`w2.mc-bonus`。
  - `w3.grusha`、`w3.iris`、`w3.parasol`、`w3.surfer`。
  - `std.rocket-arianna`、`std.own-stadium-bonus`、`std.rival-supporter-draw` 分别按己方全场名称、竞技场归属和对手手牌中的支援者数计算。
  - `std.brassius` 记录实际洗回的手牌数再多抽一张。`std.redraw-bottomed-hand` 读取上一段 `move_hand` 的实际沉底数，由对手补抽。
- [`hand-control.ts`](../../packages/rules/src/behaviors/hand-control.ts)：查看对方手牌、将手牌移至牌库或引导对方基础宝可梦上场。
  - `std.inspect-opposing-hand`、`w2.bottom-one`、`w2.return-pokemon`、`w3.erika`、`w3.grabber`。
  - `w4.night-academy`。
  - `std.discard-opponent-to-three` 由对手选择要弃的牌。`std.ortega` 先由使用者检视并沉底一张，再由对手选择是否抽牌。
- [`deck.ts`](../../packages/rules/src/behaviors/deck.ts)：既有的同名检索和可放弃的牌库顶弃牌。
  - `rules.discard-top-up-to`、`rules.search-same-name-as-discard-pokemon`。
- [`hand.ts`](../../packages/rules/src/behaviors/hand.ts)：既有的检视手牌后施加状态或沉底训练家。
  - `rules.inspect-hand-bottom-trainer`、`rules.inspect-hand-paralyze-on-energy`。

## 能量与场区

- [`energy-attach-deck.ts`](../../packages/rules/src/behaviors/energy-attach-deck.ts)：从牌库检索并附着，处理不同属性或不同宿主。
  - `rules.crispin-distinct-basic-energy`、`w2.janine`。
- [`energy-attach-discard.ts`](../../packages/rules/src/behaviors/energy-attach-discard.ts)：从弃牌区选择基本能量，记录分步选择的宿主。
  - `rules.sada-ancient-attach-draw`、`w2.trumpet`。
- [`energy-routing.ts`](../../packages/rules/src/behaviors/energy-routing.ts)：在己方或对方的不同宿主间转移能量。
  - `std.transfer-opponent-active`、`std.transfer-opponent-board`、`w2.poppy`、`w3.n-plan`。
- [`energy-discard.ts`](../../packages/rules/src/behaviors/energy-discard.ts)：从手牌或一至多个宿主弃能。
  - `rules.discard-own-board-basic-energy`、`rules.make-it-rain`、`w2.enhanced`、`w2.hammer`、`w3.giacomo`。
- [`energy-special.ts`](../../packages/rules/src/behaviors/energy-special.ts)：特殊能量的有效供能、手贴触发及其结算。
  - `w2.enrich`、`w2.heal-attached`、`w2.ignition`、`w2.medical`、`w2.prism`。
- [`energy.ts`](../../packages/rules/src/behaviors/energy.ts)：既有的转移与从奖赏区附着能量。
  - `energy.transfer`、`prize.energy`。
- [`board-healing.ts`](../../packages/rules/src/behaviors/board-healing.ts)：单体或多体治疗、治疗的费用与目标限制。
  - `rules.heal-all-boards`、`rules.potion-one-damaged`、`w2.bianca`、`w2.moonlit`、`w3.saguaro`。
  - `std.clemonts-quick-wit` 治疗己方所有受伤的雷宝可梦。`std.heal-one-damaged-60` 记录实际回复的宿主，后接 `std.discard-energy-after-healing` 时只允许从该宿主弃能。
- [`board-evolution.ts`](../../packages/rules/src/behaviors/board-evolution.ts) 处理效果进化。
  - `std.salvatore` 从牌库选择没有印刷特性的进化卡，再选择匹配的宿主。普通手牌进化的时点限制不适用。
- [`board-recovery.ts`](../../packages/rules/src/behaviors/board-recovery.ts)：从弃牌区回收或将场上的宝可梦连同附着回手。
  - `w2.ash`、`w2.tulip`、`w3.mimosa`、`w3.nemona`、`w3.penny`。
  - `w3.recover-supporters`。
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
- [`combat-passives.ts`](../../packages/rules/src/behaviors/combat-passives.ts)：战斗查询、防护与伤害修正，也包括受伤反击和奖赏修正。
  - `rules.defiance-band`、`rules.luxurious-cape`、`rules.pokemon-league-headquarters`、`rules.rescue-board`、`rules.shaymin-flower-curtain`。
  - `std.cover-protection`、`std.defender-counters-10`、`std.defender-counters-30`、`std.defender-counters-40`、`std.defender-counters-50`。
  - `std.primordial-root`、`std.protect-next-attack-turn`、`std.retaliate-three`、`std.rocket-energy-bonus`、`w2.mochi`。
  - `w2.retaliate`、`w3.briar-gate`、`w4.legacy-energy`、`w4.mist-energy`、`w4.rocket-watchtower`。
  - `std.counter-gain` 在费用增加后只抵扣一个无属性需求。`std.gravity-gemstone` 仅在宿主处于战斗场时增加双方战斗宝可梦的撤退费用。
- [`combat-triggers.ts`](../../packages/rules/src/behaviors/combat-triggers.ts)：手贴能量、宿主昏厥或回合末触发的后续效果。
  - `w4.calamitous-snowy-mountain`、`w4.cursed-duster`、`w4.leftovers`、`w4.powerglass`、`w4.vengeful-punch`。
  - `std.end-turn-after-supporter` 让支援者完成结算后进入正常的回合结束流程。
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

[准入与暂缓账本](std-ex-core-m711.md)逐张列出印刷、进化链、官方裁定与不可近似的反例。本批新增 11 个语义 ID，其余机制复用旧脚本或核心 DSL。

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
