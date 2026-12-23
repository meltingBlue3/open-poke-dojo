---
owner: card-data
status: active
last_reviewed: 2026-12-23
---

# 核对指定日期的一张印刷是否允许使用

在仓库根目录完成 `pnpm install --frozen-lockfile` 和 `pnpm build` 后运行：

```sh
pnpm --silent --filter @open-poke-dojo/format-policy evaluate examples/cn-expanded-excerpt.json
```

这是离线的**单张印刷资格**核查，不读取运行中的服务，不改变现有赛制配置。输入是经过复核的事实和政策，不应让客户端自行提交政策来取得对局准入。程序不联网，不认证输入者，也不会因为提供了一个网址就证明其内容可靠。

## 先看一个真实例子

[随仓样本](../../tools/format-policy/examples/cn-expanded-excerpt.json)只核对 2026-11-16 当天的简中开放赛制。小火龙的商品为 PROMO，编号为 002/30th-P，符合[官方开放赛制](https://www.pokemon.cn/tcg-rules-regulation)的特典卡条款。[更早的赛事清单](https://www.pokemon.cn/tcg/event/22567.html)独立证明这个印刷至迟在 7 月赛事时已经存在；它不证明准确的首发日期。结果为 `physicalEligibility.verdict: legal`，命中 `anniversary-promo`。随仓政策只收录部分允许条款，未命中不能当作禁用；其止点是**本样本的核验边界**，不是官方宣布次日改规。

## 如何填写与解读

- [请求格式](../../tools/format-policy/src/model.ts)要求赛制政策 ID 与修订、地区／语言、含首不含尾的日期区间、资料及条款出处。日期按政策所在地的自然日输入，不接受带时刻的字符串。规则可以在政策区间内再限时。证据注明链接（或来源回执）、版次与具体条款；每份入库政策应冻结已核条款，新公告另建修订。
- 每条规则的条件同时成立才命中。可按确切身份、规则名称和特性、系列、产品、完整编号、赛制标记组合匹配。不按同名归并印刷。`release.kind: on` 是准确发行日；`by` 只证明最晚存在日期。未提供的事实保持未知；标记 `null` 表示已核定无标记，不能用来填缺键。
- `legal` 需要有肯定允许、到当日已发行、已核禁用清单且没有未排除的禁用；`illegal` 需要明确禁用、尚未发行或完整允许范围已确定排除；其他情况为 `unknown`。先查 `reason`、`missing`、`clauseIds` 与 `evidence`。部分允许清单可以支持肯定例，部分禁用清单不能证明可用。未知的特性不能当作“没有破罐破摔”。
- 官方复刻例外必须精确绑定印刷键及事实修订，或绑定官方指明的名称、商品与编号。官方 2024-05-17 [调整说明](https://www.pokemon.cn/tcg/other/17160.html)明确举例高级球 CSM1D 249/324；此项不是给所有同名卡的通行证，也不建立引擎定义。
- 历史练习另选 `practice`。仅在有明确复刻对应、双方事实版本匹配、该日见证印刷在实体模式下允许且本印刷无待解禁用时，才可能改判练习资格。它不能沿多次替代推导；`physicalEligibility` 始终保留实体判定。见证与结论在 `practiceWitness`、`decision` 中。实体赛事模式不会采用练习替代。
- 批处理可调用 `compileEligibility(policy, prints)` 后按印刷、日期、模式重复查询。[来源适配器](../../tools/format-policy/src/source.ts)只接收已确认的离线批次；它不会从商品编码猜系列、将资料时间当发行时间或从未收录特性推断其不存在。缺少证据时应另行复核，再绑定新版事实。

这是生成详细资格依据的前置工具，目前没有生成或替换对战包的人工赛制成员。将来编译器需要用**指定赛制及日期的允许印刷 ∩ 有核准有效修订且行为已验证的定义**产生可玩清单。同名异文、组合裁定、构筑合法性或未实现的行为不由这个工具判定。
