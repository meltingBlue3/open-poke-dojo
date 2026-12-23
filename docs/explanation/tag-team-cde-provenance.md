---
owner: card-data
status: active
last_reviewed: 2026-12-23
---

# 九彩汇聚 TAG TEAM 练习的资料依据

本练习档的时间截面固定为 **2024-03-01**，对应 CS4aC+CS4bC；这是可实战的历史练习档，不是该日完整官方卡池或实体赛事资格认证。卡组中的晚期复刻仍保留原印刷编号，不用旧卡图冒充新印刷。本档不会使其他三个既有练习档的卡池扩大。

## 日期及规则

- [九彩汇聚商品公告](https://www.pokemon.cn/tcg/product/15971.html)（2024-01-14，2024-03-01 发售朋、源），确认时间截面；商品发售日本身不证明任一具体印刷已发行。
- [2023-11-06 赛制通知](https://www.pokemon.cn/tcg/other/17169.html)明确 2023-11-17 起标准使用 C/D/E 和九类基本能量（含妖），另列的是开放赛制禁卡。该通知还校正天空之柱 CSM2D 339/342 为 B。
- [2024-04-19 赛制通知](https://www.pokemon.cn/tcg/other/17160.html)确认 C/D/E 适用至 2024-05-16，CS4DaC 于 5 月 17 日才正式发售。该通知提到的辉耀能量专题包实际于 [2024-03-29 发售](https://www.pokemon.cn/tcg/product/15928.html)，不纳入本日。
- [2024-05-19 赛制通知](https://www.pokemon.cn/tcg/other/17158.html)规定 2024-06-18 起为 D/E/F，明确 C 的退出时点。此档不借用后来的 F、G、H、I 或开放赛制的许可。
- [2023-05-17 气球相关规则说明](https://www.pokemon.cn/tcg/other/17182.html)和[2024-12-22 规则调整通知](https://www.pokemon.cn/tcg/other/17144.html)确认 2025-01-17 才把宝可梦道具从物品分类分离，所以本档 `toolsAreItems: true`。
- [剑盾时期官方规则册](https://assets.pokemon.com/assets/cms2/pdf/trading-card-game/rulebook/swsh3_rulebook_en.pdf#page=12)（跨区旁证）和[简中玩法指引](https://www.pokemon.cn/tcg-about)：先攻玩家首回合不能使用支援者或招式、后攻首回合可以。其他首次回合进化限制仍由引擎执行。

[该档源策略](../../content/source/eligibility/policies.json)只采 C/D/E 标记、九类基本能量的通则与上述明确例外；同名旧印刷许可不是完整抄录，未知部分保留 `partial`，不会放行。开放赛制特有三项禁卡不冒充标准赛制禁卡；任何明确禁止或无法排除的禁止仍优先于练习许可。玛夏多 3429 是「重置洞穴」，不能仅因同名当成「破罐破摔」。

## 冻结资料和本次人工核定

[资格事实](../../content/source/eligibility/facts.json)仅包含 39 个所给印刷、8 个旧见证印刷。一张卡的印刷编号、商品、收集编号、卡名、槽序和标记来自已确认的简中来源；正面规则仍由相应的逐卡定义编制。

- 确认批次：`batch-b629de5e638c7fd2a68a03070d9fb02d120ceea1`，清单 SHA-256 `c37748b4a4a214e17138d89f329ce35c5fdaa81be2421900927592011fa21c3e`，七列卡库摘要 `ee423321b07620891d9b6336c661d1e2974b6d8a44a24a2f5c6cff1d8552d4df`。
- 目录商品时间线独立摘要：`ab38e6f5142cc448fc8e62430d8c8462aa411eea3babba960406289c004c1dc2`，223 条产品记录，47 条登记事实中的 40 条自动得到练习商品日期。
- 生成器审阅收据摘要：`a720f19c268e2b2b76e5a9701a0b9f1c519d389f4f3f3b5bb7576e3766e16512`；自动事实摘要 `352885849a297a77abe2302106b3800204c482bf730aa5cbee3d78675badc9ec`。另有下面六张 GX 招式补充核定及一张 PROMO 发行上界核定，替换各自事实修订。这里不提交原始数据库、目录副本、私人卡表截图或卡图。
- 商品时间线只用于 `practiceProduct`；不批量填充正式 `release`，也不声称特性信息完整。不存在目录日期、身份匹配或评审依据时，未核印刷仍不能开局。

### 六张 TAG TEAM 的额外能量符号

冻结来源六张 GX 招式原费用含末尾代码 12，清洗器因此将相应原数据标为仅可审阅（而非可直接编制）。本次逐一目视核定**原简中印刷卡面**（编号、标记 C、原招式费用、末尾实际为加号），再用官网异区对应卡面旁证。代码 12 不是能量；普通费用与追加费用在定义中分别表达，不改原始封存事实，也不提高生成器对其他印刷的可信等级。下列基础及额外能量使用引擎属性编码；11 表示任意属性的一个能量单位。

| 印刷及卡号           | 招式槽           | 原始费用      | 普通费用   | 额外费用 | 异区旁证                                                             |
| -------------------- | ---------------- | ------------- | ---------- | -------- | -------------------------------------------------------------------- |
| 1748 CSM2DC 163/342  | E0849 亡月GX     | 11,12         | 11         | 五恶     | [HK 4424](https://asia.pokemon-card.com/hk/card-search/detail/4424/) |
| 2754 CSM2bC 034/150  | E0968 奇迹双子GX | 5,5,11,12     | 5,5,11     | 一任意   | [HK 4366](https://asia.pokemon-card.com/hk/card-search/detail/4366/) |
| 3093 CSM2cC 046/150  | E1086 暗夜同盟GX | 7,11,12       | 7,11       | 一任意   | [TW 2833](https://asia.pokemon-card.com/tw/card-search/detail/2833/) |
| 3092 CSM2cC 045/150  | E2624 终极坠落GX | 7,7,7,7,11,12 | 7,7,7,7,11 | 五任意   | [HK 4425](https://asia.pokemon-card.com/hk/card-search/detail/4425/) |
| 2753 CSM2bC 033/150  | E1418 鬼屋GX     | 5,12          | 5          | 一超     | [HK 3342](https://asia.pokemon-card.com/hk/card-search/detail/3342/) |
| 3422 CSM2.5C 016/061 | E1315 苍月GX     | 5,11,12       | 5,11       | 一超     | [HK 4368](https://asia.pokemon-card.com/hk/card-search/detail/4368/) |

玛狃拉GX 3436（CSM2.5C 030/061）：[跨区卡牌官网](https://asia.pokemon-card.com/hk/card-search/detail/4249/)确认暗影连接只可移动基本恶能量。日方[官方问答](https://www.pokemon-card.com/rules/faq/search.php?sc_group_id=652)明确不允许彩虹特殊能量；黑枪的备战附加伤害仍受备战防伤保护，而额外直接昏厥是招式效果。

暗夜同盟GX 的复活目标包括恶属性进化 GX/EX；若额外条件满足但弃牌区仅两份能量，允许分给两只各一张或集中给一只两张（[日方问答](https://www.pokemon-card.com/rules/faq/search.php?freeword=%E3%83%8A%E3%82%A4%E3%83%88%E3%83%A6%E3%83%8B%E3%82%BE%E3%83%B3GX&regulation_header_search_item1=all)）。[日方问答](https://www.pokemon-card.com/rules/faq/search.php?freeword=%E3%83%A8%E3%83%8E%E3%83%AF%E3%83%BC%E3%83%AB&page=4&regulation=all&regulation_faq_main_item1=all)确认苍月GX 目标返回备战区解除延迟昏厥；守夜人仅余一张手牌仍执行。[鬼屋GX 问答](https://www.pokemon-card.com/rules/faq/search.php?freeword=%E3%82%B2%E3%83%B3%E3%82%AC%E3%83%BC&page=3&regulation=all&regulation_faq_main_item1=all)区分从手牌使出的特性附能和非手牌奖赏触发。这些是跨区旁证，不是实体赛制依据。

### PROMO 036/SM-P

3388 娜姿&哈奇库，C 标记，目录 PROMO 无统一商品销售日。2023-03-02 的[广州大师赛官方公告](https://www.pokemon.cn/tcg/event/16314.html)写明 2023-03-25—26 活动特别包三张特典卡；官网迁移后该处仅剩两张图。同日[赛事公告转载](https://www.iyingdi.com/tz/post/5252905)保留[第三张原图](https://pic.iyingdi.com/post/content/2023/03/02/15637237/d9a9dac5-3dc8-4405-a700-725da52f299c.png)，目视与冻结简中身份一致。这是最迟 2023-03-26 已发行的上界（`by`）；并不确定首次发行日。

### 八个晚期复刻及旧见证

以下每对事实的身份、日期、修订、相同 Gameplay Card 和已审定义均显式固定。旧印刷的商品目录日期证明练习档的时代存在依据，不独立证明该**具体**实体卡号在当时官方已发行；因此不能把它伪装为严格合法见证。

| 练习采用的印刷                  | 对应旧印刷         | 旧商品日   | 绑定定义 |
| ------------------------------- | ------------------ | ---------- | -------- |
| 11938 CSV1C 111/127 朋友手册    | 4340 CS1DC 174/207 | 2023-05-19 | T0308.1  |
| 11948 CSV1C 121/127 博士的研究  | 4161 CSAC 019/024  | 2023-05-19 | T0001    |
| 12655 CSVH1C PSY 基本超能量     | 3578 CSMAC PSY     | 2023-03-17 | B05      |
| 12656 CSVH1C FIG 基本斗能量     | 3579 CSMAC FIG     | 2023-03-17 | B06      |
| 12657 CSVH1C DAR 基本恶能量     | 3580 CSMAC DAR     | 2023-03-17 | B07      |
| 21734 30thC 103/103 宝可梦交替  | 4345 CS1DC 179/207 | 2023-05-19 | T0298    |
| 21845 30thDC 039/040 老大的指令 | 4163 CSAC 021/024  | 2023-05-19 | T0005    |
| 22537 CSV10.5C 082/086 气球     | 4159 CSAC 017/024  | 2023-05-19 | T0516.2  |

[2023-11-07 赛事公告](https://www.pokemon.cn/tcg/event/16061.html)明确该时点已收录朋友手册及宝可梦交替；[极巨争锋卡组构筑礼盒公告](https://www.pokemon.cn/tcg/product/16268.html)（2023-05-19 发售）及[同期商品明细转载图](https://pic.iyingdi.com/post/content/2023/04/30/15923/8c3cd92f-ce88-4df5-8962-b3b79cf04923.jpg)列出气球、博士的研究、老大的指令等卡，但未逐一列出上述卡号。[太阳&月亮商品公告](https://www.pokemon.cn/tcg/product/16312.html)及[官方开箱](https://www.pokemon.cn/tcg/column/16300.html)旁证旧基本能量商品。本次未取得八个旧印刷逐卡官方发行证明。

原 `practiceReprints` 仍只允许严格合法实体见证。`catalogWitness` 是单独、显式的晚期复刻练习分支：旧卡的目录日期必须不晚于截面，新卡目录日期必须晚于截面，旧卡须有已核标记并直接满足同一来源策略，不得经另一代理见证转递；任一事实、卡号、绑定定义、日期或禁卡审查失效均不会放行。结论单独显示为 `reviewed_catalog_practice_reprint`，旧见证和采用印刷的 `physicalEligibility` 仍是未知。普通无链接新印刷则不能凭同名、当前合法或用户卡表自动进入。

生产构建通过既有 `refresh-lock` 固定策略、实际入选印刷事实（含见证）、定义及规则开关；测试点参见[历史资格回归](../../tools/format-policy/test/tag-team-cde.test.ts)与[定义绑定回归](../../tools/card-content/test/tag-team-membership.test.ts)。这只说明该实践资料编制的依据；具体对局覆盖与发布版本另由实包验收。
