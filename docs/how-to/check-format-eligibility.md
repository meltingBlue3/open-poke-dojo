---
owner: card-data
status: active
last_reviewed: 2026-12-26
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

## 从已确认批次生成一组练习事实

同商品同号的编制复核可显式使用 `--review-equivalent-groups`；preview 与 emit 须使用相同选项。只有确认输入逐行等价的组才有共同版本；正式编译仍以全登记表逐字节复核（包括版本），详见[四时代审计](../reference/format-eligibility-expansion.md)。

已有印刷注册表时，可以一次读取全部登记印刷，不必逐张编写事实或摘要。准备[已确认批次和冻结数据库](verify-card-import.md)，以及本地复核范围文件。例如以下为虚构范围：只选定固定发售批次 `TEST`，不解释任何系列码。

```json
{
  "products": ["TEST"],
  "series": [],
  "evidence": { "uri": "urn:example:test", "revision": "1", "locator": "仅示例：TEST 固定商品" }
}
```

实际运行需填写可复核的商品范围依据。不要把后续持续收录的特典或促销集合当作单次发售。只有查清来源字典后，才在 `series` 加入 `{code,label,evidence}`；保留原码，不从名称、年份或包号推断。商品缺失、重复（即使日期相同）、非法或空日期都不能提供练习发售依据。

在仓库根目录运行。以下为 Bash 示例；也可以通过 `--scope-json` 直接传同一份 JSON。工具只读，输出走标准输出。真实批次会重验整套离线材料，内存需求高于 SQLite 文件大小；例如可用 `node --max-old-space-size=8192` 提高堆上限，具体用量取决于批次。

```sh
cli=tools/format-policy/dist/batch-cli.js
args=(--store "$STORE" --confirmed-batch "$BATCH" --manifest-sha256 "$MANIFEST"
      --db "$FROZEN_DB" --registry content/source/cards --scope "$SCOPE")
node "$cli" preview "${args[@]}"
node "$cli" emit "${args[@]}" --review-sha256 "$REVIEW"
```

如需检查**整个确认批次**而不依赖登记表，运行 `node "$cli" coverage --store "$STORE" --confirmed-batch "$BATCH" --manifest-sha256 "$MANIFEST" --db "$FROZEN_DB"`。输出列出全部印刷与商品日期的精确连接、缺失、歧义、无效日期及身份隔离数量，也统计满足完整特性证据条件的印刷数。无需商品范围、不产生玩法 ID；“符合赛制”和“可运行”的计数均为 `null`。

先审 `preview` 中批次、商品原行（含日期、系列码）、关联数量、逐印刷异常与校正应用，再将本次 `reviewSha256` 赋给 `REVIEW`。七列卡行摘要必须与已确认批次相同；商品时间表是**另一个**摘要，不由卡行清单证明。改日期、范围、卡行、校正或注册映射后，旧回执不可重用。摘要证明输入未变，不认证复核人，也不授予对局权限。`emit` 的 `facts` 可直接填入编制输入的 `eligibility.facts`；只有图鉴中按印刷 ID、商品及完整编号对上的登记成员才输出。不把整份数据库复制到源码或运行包。

在 `source-policy` 的 `practice` 模式下，已审商品的 `saleOn` 和系列仅供练习判定；早于该日不会经商品路径放行。实体发售事实、官方复刻和赛制标记都不会由此推导。旧版复刻见证仍须独立满足实体条件。命中禁卡仍禁用、禁用清单不完整仍未知；排除同名特性禁用还需该印刷的特性和 VSTAR 栏均明确存在，经清洗核对名称、槽数、特性标记且无印刷阻塞。漏栏不同于显式空列表。练习资格、实体资格和可执行定义仍分别报告。

<a id="compile-memberships"></a>

## 编译卡池：先判资格，再选已复核的定义

`pnpm card-content build` 将[编制输入](../../tools/card-content/src/membership-schema.ts)投影为版本包；作者不直接填写产物的 `playablePrintIds`。用同一份输入查看每张印刷被纳入或排除的原因：

```sh
pnpm card-content membership --input content/source --format era-csv3c --prints cn:16129
pnpm card-content build --input content/source --out content/packages/cn-multi-7.3-b.json
```

- **正式政策**：在 `eligibility/policies.json` 中放入已复核政策，`eligibility/facts/<product>.ndjson` 登记 `{printId, gameplayId, facts}` 的证据映射。赛制的 `membership.kind: source-policy` 选定 `policyId`、`revision`、`asOf`（当地自然日）、`mode`。映射的印刷编号、玩法标识、商品及完整收录编号必须一致；商品或编号证据不全，或同商品同号的全组未通过逐张证据等价审核时，全组保留未知，亦不能当作复刻见证。复刻两端若属于不同玩法身份则拒绝政策映射。不取相邻资料，不按同名补全。
- **定义复核**：[就绪清单](../../content/source/reviewed-definitions.json)记录通过规则核验的 `definitionId`，登记一项可跨赛制复用。仅登记印刷或定义不等于就绪。构筑身份只有一个修订且它已复核时，自动绑定；存在多个修订时，每个准入赛制须用 `definitionOverrides: [{"gameplayId":"…","definitionId":"…"}]` 显式选择已复核且归属正确的版本。多修订仍须各自给出完整 `face`，不选“最新”。源政策判定合法但未就绪的卡不会入包。无可玩印刷、坏预组、无效规则或失效的隔离组合会阻止构建。
- **有限练习**：`reviewed-practice` 仅批准指定练习卡表中的实际印刷，或附有证据、精确绑定印刷身份的额外选项。卡表必须同赛制；生成锁记录预组 ID、赛制、印刷身份、有序张数，新增或改动预组不会自动增加权限。随仓七套预组覆盖标准 78 个与碧海暗影 47 个印刷；CSV3C 的预组覆盖 47 个，另保留既有练习印刷 16129（基本超能量 CSVL2C 136/052）。三个赛制都不把练习证据当成线下资格。`asOf` 是练习复核日期，并非卡面的历史发售日。
- **看报告**：可省略 `--format`、`--prints` 查看全部；过滤只缩小逐印刷明细，不改变完整包的计算、校验或计数。`physicalEligibility` 是实体判定；`admission` 是所选模式的资格；`binding` 是行为版本复核；`selectedForBuild` 是二者交集。未审、未知或禁用的印刷不因另一张同玩法卡已实现而放行。`membership` 也运行版本包及审计检查：只有 `packageStatus: verified` 的报告才带产物摘要；`blocked` 仍保留诊断，不能据此发布。真正构建用 `build`，任何阻塞均非零退出。两种命令不联网、不覆写证据；修订或数值摘要不是数字签名，新增条款仍需要人工核查原始依据。
- **复核变更**：修改资格依据、卡文或预组后，按[构建指南](build-card-content.md)显式刷新生成锁，审查 Git 中卡池成员、规则绑定、卡表次序以及对应定义和印刷摘要的差异。正式赛制只锁自己的政策与最终准入所用事实（含复刻见证），无关事实不会让所有赛制失效；新增/移除可玩印刷一定会改变成员清单。构建遇到缺锁或旧锁会报 `STALE_AUTHORING_LOCK`。这些摘要是变更提示，不是签名；正式资格仍以带版次和定位的真实来源为依据。现有三套练习范围的迁移对照是[原冻结包](https://github.com/meltingBlue3/open-poke-dojo/blob/e37e4f4f7b55f80b3de862795747f3044a3f1845/content/packages/cn-multi-7.3-b.json)，以后改预组不需要引用历史提交。

[端到端用例](../../tools/card-content/test/derived-membership.test.ts)将[已复核的奇树 CSV3C 123/130](../../tools/card-content/test/fixtures/csv3c-eligibility-fact.json)与 2026-11-16 简中开放赛制的局部政策送入真实构建命令。[官方商品说明](https://www.pokemon.cn/tcg/product/15544.html)确认「无畏太晶」属于朱&紫系列且已在售；印刷与商品对应来自固定仓内版本。此例的同玩法印刷 149/130 没有单独事实记录，保持未知；从就绪清单移除奇树的定义，123/130 仍判定实体合法但不能进入运行包。该验例不发布新赛制，不代表已核查开放赛制全部卡牌。

历史日的真实预组通过率、未准入印刷和批次复现命令见[赛制资格扩充账本](../reference/format-eligibility-expansion.md)。
