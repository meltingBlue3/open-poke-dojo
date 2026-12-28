---
owner: card-data
status: active
last_reviewed: 2026-12-28
---

# 赛制资格扩充账本：四个历史日与开放赛制

这是编制预演，不是已发布的卡池。正式的九个赛制、原锁和卡表未改动。按真实注册表和十套预组的 600 个卡位计算，432 个可在练习中选择，168 个仍阻塞。实体合法卡位为 0；600 个均为实体证据不足，不等于禁用。只有共梦的两套均达 60/60。不要据此批量挂载。

## 政策与官方依据

以下起日为核验日期，止日不含在内。每条政策均为 `allowCoverage: partial`、`banCoverage: closed`；允许范围未命中不能视为明令禁用，禁项的必要字段漏填也不能放行。政策在[资格注册表](../../content/source/eligibility/policies.json)。

| policyId                    | 修订                    | 起日 / 止日        | 依据及限定                                                                                                                             |
| --------------------------- | ----------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| cn-expanded-official        | cn-20261116-r2          | 2026-11-16 / 11-17 | [开放赛制](https://www.pokemon.cn/tcg-rules-regulation)：三个系列、指定周年商品及编号、基本能量；两项按卡名、一项按卡名＋特性禁用      |
| dojo-source-era-cs1.5c      | cn-20230628-practice-r1 | 2023-06-28 / 06-29 | [5 月 19 日规则](https://www.pokemon.cn/tcg/product/16260.html)：A/B/C/D、九种基本能量及十二类禁用                                     |
| dojo-source-era-cs6ac-cs6bc | cn-20240920-practice-r1 | 2024-09-20 / 09-21 | [6 月 18 日规则](https://www.pokemon.cn/tcg/other/17158.html)：D/E/F、八种基本能量；不是五月的 C/D/E/F                                 |
| dojo-source-era-csve1c2     | cn-20250418-practice-r1 | 2025-04-18 / 04-19 | [1 月 17 日规则](https://www.pokemon.cn/tcg/other/17144.html)：E/F/G、八种基本能量。仅模拟仓内历史练习，不代表官方随机派对赛的组卡权限 |
| dojo-source-era-csv3c       | cn-20250516-practice-r1 | 2025-05-16 / 05-17 | 同上；含保留印刷 16129 的单跳见证                                                                                                      |

开放赛制在本基线已经有 `cn-20261116-r1`，保留旧修订，新增单日 r2。官方按系列和商品规定允许范围，不是「标 A 到 J 就一律可用」。同一 A–J 标记在未核商品上不能单独通行；30thC 需有标记，30thDC 不需要此条件，PROMO 需完整三位编号。没有可靠来源证明「第十种基本能量」：按实有九个已核名称列出，不发明龙或无色基本能量，也不穷尽未知特典。[2024 年 5 月通知](https://www.pokemon.cn/tcg/other/17160.html)明确例举高级球 CSM1D 249/324 为太阳&月亮印刷。目录商品码为 CSM1DC；r2 只将这个名称、商品、完整编号组合作为已确认系列成员，**不**把标准赛制的复刻例外移植为开放赛制通配符。[天空之柱的编号和标记更正](https://www.pokemon.cn/tcg/other/17169.html)也不等于所有赛制都禁用此印刷。

## 商品事实与复现

只读冻结库，选择与固定商品单行精确连接的已登记印刷，不导入整个数据库。31 个商品新增 166 条（19 个新分片，12 个原分片追加）；总计 190 个需要的印刷含已有 24 条事实。2025 年之后的商品日期只作练习目录日期，**不是可移植的实体印刷日期**。无法证明系列字典的 166 条不填系列；164 条未得到完整特性证明，绝不据此推定无特性。没有回填 `release`。

[逐商品统计、每个事实分片的 SHA-256、线上无依赖的批次回执](../../tools/format-policy/review/historical-batch.json)记录精确日期、出处、输入和输出摘要。分片摘要按 UTF-8 / LF 计算，含原有事实。合计 review SHA-256：`4ca302dcfcf9e1c1f05c9d66520a14e1c2180ee7c06f144f087cfb2f21ddffda`。不用原库也可运行：

```sh
node tools/format-policy/review/historical-batch-input.mjs verify
node tools/format-policy/review/historical-eras.mjs
node tools/format-policy/review/historical-eras.mjs --require-ready
```

最后一条是正式切换前的硬门槛，本版应以 **1** 退出并列出未准入印刷。退出 0 的普通预演或单元测试只证明报告可重复。具备冻结库时，用同一工具的 `scope` 与 `registry` 子命令分别输出 UTF-8 JSON 临时文件，作为[离线批次流程](../how-to/check-format-eligibility.md)的 `--scope`、`--registry`；使用回执内的批次和清单摘要重跑 preview，核对 SHA 后才运行 emit。

## 十套预组的真实卡位（每行 60）

每张印刷按预组张数加权。直接准入与单跳替代均只表示练习可选；所有旧目录见证自身的实体结论仍为 unknown，不能称为实体赛复刻许可。

| 预组                   | 实体合法 | 商品练习直接准入 | 单跳见证替代 | 未准入 |
| ---------------------- | -------: | ---------------: | -----------: | -----: |
| cs1-5c-lightning       |        0 |               27 |            0 |     33 |
| cs1-5c-grass-metal     |        0 |               28 |            0 |     32 |
| cs1-5c-mad-party       |        0 |               16 |            0 |     44 |
| cs1-5c-gas-corviknight |        0 |               22 |            0 |     38 |
| lugia-vstar-historic   |        0 |               43 |            6 |     11 |
| fusion-mew-historic    |        0 |               46 |            7 |      7 |
| csve1c2-fusion         |        0 |               60 |            0 |      0 |
| csve1c2-lightning      |        0 |               60 |            0 |      0 |
| gardevoir-csv3c        |        0 |               44 |           15 |      1 |
| lost-zone-box-csv3c    |        0 |               45 |           13 |      2 |
| 合计                   |        0 |              391 |           41 |    168 |

另计预组以外 16129（CSVL2C 136/052）：2025-11-07 才有目录销售记录，通过 3578 的早期基本超能量、同一定义 B05 的单跳目录见证准入，实体未知。

## 阻塞与 Wave 2 挂载

1. **重复编号不等于可自动合并。** 极巨攻防 37 个不同预组印刷、碧海暗影 3 个、无畏太晶 1 个，均因全注册表中的商品和完整编号重合而被编译器隔离。例如 5186 与 5280 同为 CS1.5C 003/055；12785 与 12935 同为 CSV2C 127/128。[成员输入](../../tools/card-content/src/membership-input.ts)在调用政策前即排除两端。只在测试内删掉镜像会得出错误的 100%。后续需逐对核验印刷版本，设计受约束的消歧机制或修正登记。
2. **没有合格的同期直接见证。** 碧海暗影的 11943（讲究腰带）及 21843（裁判）在源库有同期候选，如 9410、9416，但未在仓内登记；不得把它们偷当见证。21732（高级球）的同期已登记候选 964 为 CSM1cC 209/151，不是官方明确例举的 249/324，不能按同名放行。应另案登记并复核有资格的同期印刷或取得准确的补充证据，再绑定事实版本、日期与定义。
3. 全部十套通过 `--require-ready` 后，再对每个正式赛制替换 `membership`，使用上表的 `policyId/revision`、首日 `asOf` 与 `practice`。先核对**全部**实际成员差异、所有既有额外印刷和卡表顺序（不仅是 60 张）；若要只开放预组，须单独证明保留印刷没有被裁掉。然后在专门集成分支审核和刷新锁，依次运行构建、check、play 和项目门禁。本轮不挂载，也不改发版号。

## 七类回归如何定位

- [开放与历史政策边界](../../tools/format-policy/test/expanded-and-era-boundaries.test.ts)：发行日前/当日、on/by、目录日期，促销与商品，准确编号和同名异印刷，天空之柱修正、禁卡漏特性和部分清单诊断。
- [十套真实预组](../../tools/card-content/test/four-historical-eras.test.ts)、[单跳与版本固定](../../tools/format-policy/test/tag-team-cde.test.ts)：分开报告实体与练习；拒绝跨玩法、过时或链式见证。
- [真实编译与登记](../../tools/card-content/test/derived-membership.test.ts)、[离线批次边界](../../tools/format-policy/test/batch-facts.test.ts)：实体合法但定义未就绪时不入包；区分商品缺失、重复、日期无效、印刷身份不唯一。
