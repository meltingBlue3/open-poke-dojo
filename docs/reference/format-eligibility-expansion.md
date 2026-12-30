---
owner: card-data
status: active
last_reviewed: 2026-12-29
---

# 赛制资格扩充账本：四个历史日与开放赛制

PR-3A 已按 `1A + 2A` 口径正式挂载：四个历史时代（`era-csv3c`、`era-csve1c2`、`era-cs6ac-cs6bc`、`era-cs1.5c`）已由手写 `reviewed-practice` 切换为政策驱动 `source-policy`（`mode: "practice"`），并补齐 Step 3 官方保留商品事实使四时代实现零移出；开放赛制（`expanded`）以内部赛制（`audience: "internal"`，[92-expanded-practice.json](../../content/source/formats/92-expanded-practice.json)）正式挂入内容包；`standard` 练习池（3,959 印刷）与全部历史预组回归基线保持不变。四时代十套预组练习准入 600/600；实体资格仍全为未知。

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

Step 1 对 166 张印刷签发逐行事实。Step 2 只重新审核其中的 39 张，同时为 39 张同号伙伴和 3 张同期见证增补事实：本次正式 preview / emit 均为 81/81，覆盖 CS1.5C、CSV2C、CS5DC。127 条其余 Step 1 事实保留原版本。81 条只有练习商品上架日；均未建立系列或完整特性清单，无校正应用，不补写实体 release。

[批次收据](../../tools/format-policy/review/historical-batch.json)记录两次确认来源、范围、逐组成员和摘要；分片哈希是本次验收时整个对应分片的 UTF-8/LF 快照，不是对未来新增无关行的禁止。Step 2 review SHA-256：`3588c2ce764a39f779aec7c96ff4a3996d469d57788c09c673a015c239d1c03c`。按[离线批次流程](../how-to/check-format-eligibility.md)用只读冻结 SQLite、72-c-confirmed 以及对应 registry/scope 重跑：Step 1 不加选项；Step 2 和 Step 3 的 preview、emit 都加 `--review-equivalent-groups`，核对 review 摘要后才 emit。可用下列命令在无原库时验证已存结果（verify 每次核对三批登记表与现行事实，默认显示 Step 2）：

[Step 3 独立收据](../../tools/format-policy/review/historical-retention.json)（PR-3A 零移出保留批）针对原历史练习池中 67 张已实测但尚未签发商品事实的非预组印刷（`CS1.5C` 57 张含 6 组重号等价对、`CS1DC` 2 张基本能量 `11`/`15`、`CSVE1C2` 8 张），按同一确认批次 `batch-b629de5e638c7fd2a68a03070d9fb02d120ceea1` 与冻结 SQLite 经 `--review-equivalent-groups` 正式 preview / emit 67/67（review SHA-256：`6a4dad0d0030d06b7ec49c57ed49e4ac3e0139e9a15f7136b6cad4af9b8cad73`，`factsSha256`：`922487b300aaf6b9c9005b5e1b2f982fd0843916314bf56ea59a192ee227fa9e`），以 `review-four-era-retention-r3` 登记于 `sources.json` 并追加合入 `CS1.5C.ndjson`、`CS1DC.ndjson`、`CSVE1C2.ndjson`。该保留批未改动 Step 1 与 Step 2 的既有行和摘要；本文列出的收据及事实摘要已按 M3a 永久玩法 ID 重算，`verify step1` 与 `verify step2` 全部通过。

```sh
node tools/format-policy/review/historical-batch-input.mjs verify step1
node tools/format-policy/review/historical-batch-input.mjs verify step2
node tools/format-policy/review/historical-batch-input.mjs verify step3
node tools/format-policy/review/historical-batch-input.mjs registry step2
node tools/format-policy/review/historical-batch-input.mjs scope step2
node tools/format-policy/review/historical-batch-input.mjs registry step3
node tools/format-policy/review/historical-batch-input.mjs scope step3
node tools/format-policy/review/historical-eras.mjs --require-ready
```

## 重号身份与三个同期见证

39 组各有两张，78 张印刷及原卡图全部保留，不读取图链判断资格。确认批次先检查同玩法及清洗后的完整资格载荷（原来源修订也相同），再为等价组签发绑定成员 ID、有序原行来源摘要和资格载荷的共同版本；原逐行签发模式仍可复现。编译端独立从**全部登记印刷**分组，缺一张事实都不放行。只剔除顶层 key 和属于本行的 confirmed-source 证据定位；包括事实 revision 在内，其余字段、证据顺序、来源版次和日期必须经 canonicalBytes 逐字节相等。跨玩法、不同标记、特性、攻击、发售事实、修订、非行级证据，或无事实伙伴全部维持 unknown。比较用于消歧，不把一张牌的 exact-key 条款、见证或资格判定复制给另一张。

以下三张都是同商品同编号唯一、目录日为 2024-06-18。标记以冻结 cards 行和确认批次 emit 为准：**9416 是 E 而非 F**，仍在该日 D/E/F 练习窗口内。三张均未因登记而进入原有限练习卡池。

| 后印刷 → 同期见证        | 玩法 / 定义    | CS5DC 编号 | 赛标 |
| ------------------------ | -------------- | ---------- | ---- |
| 21732 → 9403（高级球）   | Y151 / T0297.1 | 128/153    | F    |
| 11943 → 9410（讲究腰带） | Y933 / T0510   | 135/153    | F    |
| 21843 → 9416（裁判）     | Y219 / T0002.2 | 141/153    | E    |

## 十套预组的实际准入（未挂载）

| 预组                   | 卡位 | 商品练习直接准入 | 单跳见证替代 | 阻塞 |
| ---------------------- | ---: | ---------------: | -----------: | ---: |
| cs1-5c-lightning       |   60 |               60 |            0 |    0 |
| cs1-5c-grass-metal     |   60 |               60 |            0 |    0 |
| cs1-5c-mad-party       |   60 |               60 |            0 |    0 |
| cs1-5c-gas-corviknight |   60 |               60 |            0 |    0 |
| lugia-vstar-historic   |   60 |               49 |           11 |    0 |
| fusion-mew-historic    |   60 |               46 |           14 |    0 |
| csve1c2-fusion         |   60 |               60 |            0 |    0 |
| csve1c2-lightning      |   60 |               60 |            0 |    0 |
| gardevoir-csv3c        |   60 |               45 |           15 |    0 |
| lost-zone-box-csv3c    |   60 |               47 |           13 |    0 |
| 合计                   |  600 |              547 |           53 |    0 |

600 张实体资格仍全为 unknown，而非实体赛事合法。无畏太晶的额外印刷 16129 仍经 3578/B05 单跳目录见证 selectedForBuild: true。

## 四个时代：假设切换后的全量成员差异

同一份完整登记输入先编译现行赛制，再在内存逐赛制替换 membership，比较实际产物的 playablePrintIds，两侧均包含预组以外的成员。这里只审计，不写 formats/*.json。差异表和明细包括**全部**增减，未列即不变。

| 赛制            | 现行 | 预演 | 新增 | 移出 | 净增减 |
| --------------- | ---: | ---: | ---: | ---: | -----: |
| era-cs1.5c      |  148 |  153 |   64 |   59 |      5 |
| era-cs6ac-cs6bc |   47 |  178 |  131 |    0 |    131 |
| era-csve1c2     |   59 |  139 |   88 |    8 |     80 |
| era-csv3c       |   48 |  147 |   99 |    0 |     99 |

下列 ID 按商品、数值排序；连续区间含两端，仅适用于无间断的连续 ID：

### era-cs1.5c

- 新增 CS1DC（4）：4331, 4340, 4345, 4348。
- 新增 CS1bC（3）：4447, 4491, 4508。
- 新增 CSAC（8）：4152–4153, 4156, 4159, 4161, 4163–4164, 4166。
- 新增 CSM1.5C（2）：1446, 1458。
- 新增 CSM1aC（7）：154, 177, 223–224, 226, 229, 248。
- 新增 CSM1bC（3）：550, 557, 576。
- 新增 CSM1cC（2）：879, 884。
- 新增 CSM2.5C（10）：3415, 3422, 3427, 3435–3436, 3438, 3442, 3451, 3454, 3463。
- 新增 CSM2DC（10）：1662, 1687, 1700, 1748, 1850, 1891, 1907, 1914, 1917, 1926。
- 新增 CSM2bC（3）：2753–2754, 2851。
- 新增 CSM2cC（5）：3092–3093, 3117, 3176, 3194。
- 新增 CSMAC（6）：3575–3576, 3578–3581。
- 新增 PROMO（1）：3388。
- 移出 CS1.5C（57）：5184–5185, 5190–5192, 5195–5197, 5224, 5229, 5239–5279, 5283–5285, 5288–5289, 5315。
- 移出 CS1DC（2）：11, 15。

### era-cs6ac-cs6bc

- 新增 CS1.5C（80）：5186–5189, 5193–5194, 5198–5218, 5220–5223, 5225–5228, 5230–5234, 5236–5237, 5280–5282, 5286–5287, 5290–5311, 5313–5314, 5316–5324。
- 新增 CS1DC（10）：10, 12–14, 16–17, 4331, 4340, 4345, 4348。
- 新增 CS1bC（3）：4447, 4491, 4508。
- 新增 CS2bC（1）：5745。
- 新增 CS3.5C（4）：7425, 7450, 7466, 7469。
- 新增 CS3DC（1）：6316。
- 新增 CS3aC（3）：6853–6854, 6859。
- 新增 CS3bC（3）：6576–6577, 6623。
- 新增 CS4.5C（1）：8287。
- 新增 CS4aC（1）：7672。
- 新增 CS5.5C（1）：10217。
- 新增 CS5DC（4）：9403, 9410, 9416, 9432。
- 新增 CS5aC（1）：9827。
- 新增 CS6aC（1）：10710。
- 新增 CS6bC（5）：10329, 10355, 10415, 10425, 10428。
- 新增 CSAC（3）：4159, 4161, 4163。
- 新增 CSDC（3）：7303, 7307, 7318。
- 新增 CSMAC（6）：3575–3576, 3578–3581。
- 移出：无。

### era-csve1c2

- 新增 CS1DC（6）：10, 12–14, 16–17。
- 新增 CS3.5C（5）：7425, 7450, 7466, 7469–7470。
- 新增 CS3DC（2）：6311, 6316。
- 新增 CS3aC（3）：6853–6854, 6859。
- 新增 CS3bC（4）：6576–6577, 6616, 6623。
- 新增 CS4.5C（5）：8253, 8272, 8287, 8297, 8301。
- 新增 CS4aC（3）：7660, 7672, 7701。
- 新增 CS4bC（7）：7921, 7932–7933, 7969, 8002, 8008, 8016。
- 新增 CS5.5C（3）：10159, 10212, 10217。
- 新增 CS5DC（6）：9391, 9403, 9410, 9413, 9416, 9432。
- 新增 CS5aC（1）：9827。
- 新增 CS5bC（2）：9553, 9556。
- 新增 CS6.5C（7）：10954, 10963–10964, 10966–10967, 11000, 11005。
- 新增 CS6aC（5）：10687–10688, 10698, 10710, 10716。
- 新增 CS6bC（7）：10329, 10355, 10415, 10425–10426, 10428, 10433。
- 新增 CSDC（3）：7303, 7307, 7318。
- 新增 CSMAC（6）：3575–3576, 3578–3581。
- 新增 CSNC（1）：9181。
- 新增 CSV1C（5）：11936, 11938–11939, 11943, 11948。
- 新增 CSV2C（4）：12713, 12785–12786, 12935。
- 新增 CSVE1pC（1）：12499。
- 新增 CSVH1C（2）：12367, 12383。
- 移出 CSVE1C2（8）：13088–13089, 13091, 13094–13095, 13102, 13105, 13108。

### era-csv3c

- 新增 CS1DC（6）：10, 12–14, 16–17。
- 新增 CS3.5C（3）：7425, 7450, 7470。
- 新增 CS3aC（3）：6853–6854, 6859。
- 新增 CS3bC（1）：6616。
- 新增 CS4.5C（3）：8253, 8272, 8297。
- 新增 CS4aC（3）：7660, 7672, 7701。
- 新增 CS4bC（7）：7921, 7932–7933, 7969, 8002, 8008, 8016。
- 新增 CS5.5C（1）：10159。
- 新增 CS5DC（5）：9403, 9410, 9413, 9416, 9432。
- 新增 CS6aC（4）：10687–10688, 10698, 10716。
- 新增 CS6bC（1）：10433。
- 新增 CSMAC（6）：3575–3576, 3578–3581。
- 新增 CSNC（1）：9181。
- 新增 CSV1C（2）：11939, 11943。
- 新增 CSV2C（1）：12935。
- 新增 CSVE1C2（43）：13079–13087, 13090, 13092–13093, 13096–13101, 13103–13104, 13106–13107, 13109–13129。
- 新增 CSVE1pC（1）：12499。
- 新增 CSVH1C（8）：12651–12658。
- 移出：无。

**挂载结论（PR-3A 已落地）：** 为确保原 M5.1a/M5.2a 实卡回归零移出，PR-3A 通过前述 Step 3 官方批次为原审计中移出的 67 张非预组印刷补齐商品事实，再按 `1A + 2A` 正式将四时代切换至 `source-policy`，并新增 `audience: "internal"` 的 `expanded`（`cn-expanded-official` / `cn-20261116-r2`）。最终正式挂载结果与原 `reviewed-practice` 相比**零移出**：

| 赛制            | 挂载前（`reviewed-practice`） | 挂载后（`source-policy`） | 新增 | 移出 |
| --------------- | ----------------------------: | ------------------------: | ---: | ---: |
| era-cs1.5c      |                           148 |                       212 |  +64 |    0 |
| era-cs6ac-cs6bc |                            47 |                       237 | +190 |    0 |
| era-csve1c2     |                            59 |                       149 |  +90 |    0 |
| era-csv3c       |                            48 |                       157 | +109 |    0 |
| expanded (内部) |                             — |                        31 |  +31 |    0 |

10 套历史预组继续 600/600 零阻塞；`standard` 维持 3,959 张不变；`expanded` 当前已签发事实覆盖下界为 31 张（含新增 2 张 `CS1DC` 基本能量），后续随离线事实批自动扩容，不伪造未审核事实。

## 挂载后的扩容基准实测（PR-3A）

对正式挂载后的编译包 `artifacts/packages/cn-multi-7.6-m7.19ab.json`（原始 2,014,583 B / gzip 246,627 B；`packageProvider` 冷加载耗时 119.3 ms）执行隔离进程基准 `pnpm card-browse-bench --package artifacts/packages/cn-multi-7.6-m7.19ab.json --synthetic`（Node v24.18.0，Windows x64，AMD Ryzen 9 8945HX，每档 3 次预热 + 30 次采样）：

| 规模档位（索引印刷数）  | 整包加载 | 索引校验 | 清单生成 | 首页查询 | 启动到首页 | 首页 RSS / 峰值 RSS | 中文检索 p50 / p95 | 可玩筛选 p50 / p95 | 60 卡精确查询 p50 / p95 |
| ----------------------- | -------: | -------: | -------: | -------: | ---------: | ------------------: | -----------------: | -----------------: | ----------------------: |
| 500（可见并集 4,256）   | 123.3 ms |   2.8 ms |   4.3 ms |   3.5 ms |   133.9 ms |   112.0 / 146.9 MiB |     0.16 / 0.34 ms |     0.12 / 0.19 ms |          0.11 / 0.15 ms |
| 2,000（可见并集 4,256） | 118.9 ms |   7.4 ms |   6.2 ms |   3.6 ms |   136.1 ms |   117.1 / 151.6 MiB |     0.21 / 0.28 ms |     0.13 / 0.21 ms |          0.10 / 0.17 ms |
| 21,696（全量模拟规模）  | 122.7 ms |  95.8 ms |   8.2 ms |  16.7 ms |   243.3 ms |   218.8 / 263.8 MiB |     0.66 / 0.96 ms |     0.37 / 0.47 ms |          0.11 / 0.20 ms |

各赛制单赛制目录体积（`pkg.profiles[id].catalog` 序列化实测）：

| 赛制              | 公开/内部 | 可玩印刷数 | 生效定义数 | 目录原始体积 | 目录 gzip 体积 |
| ----------------- | --------- | ---------: | ---------: | -----------: | -------------: |
| `standard`        | public    |      3,959 |      1,557 |  1,971.5 KiB |      224.0 KiB |
| `era-cs6ac-cs6bc` | public    |        237 |        137 |    117.2 KiB |       15.2 KiB |
| `era-cs1.5c`      | public    |        212 |        121 |    109.8 KiB |       13.9 KiB |
| `era-csv3c`       | public    |        157 |        124 |     74.0 KiB |       12.6 KiB |
| `era-csve1c2`     | public    |        149 |        123 |     71.6 KiB |       12.3 KiB |
| `era-cs2.5c`      | public    |         51 |         43 |     26.7 KiB |        5.2 KiB |
| `era-cs4ac-cs4bc` | public    |         47 |         39 |     24.1 KiB |        4.8 KiB |
| `expanded`        | internal  |         31 |         12 |      8.9 KiB |        1.2 KiB |

**存储与索引结论：** 在 21,696 全量印刷规模下，冷启动到首页仅 243.3 ms、全部 9 类筛选与搜索查询 p95 均 ≤ 0.96 ms（亚毫秒级）、单页响应上限 10.6 KB（清单 2.17 KB）、冻结镜像对局摘要跨三档严格一致。当前单机内存目录远未触及性能瓶颈，**无需提前引入 Redis 或分片架构**。

## Standard 印刷一致性与登记边界

Card Print 登记与赛制成员是两层资格；W2-02 登记的三张旧时代目录见证（9403、9410、9416）随 PR-3A 正式进入历史时代练习池（`era-cs6ac-cs6bc`、`era-csv3c`、`era-csve1c2`），但不授予 Standard 赛制资格。
[标准印刷一致性测试](../../packages/rules/test/standard-print-parity.test.ts)继续核对**完整**登记表与标准绑定身份，唯一经审的标准缺席仍是前述 9403、9410、9416 三张，并核对它们仅在已挂载历史时代练习池中生效、绝不进入 `standard`。对同身份正常复刻缺失的反例仍要求报告遗漏。

## 回归如何定位

- [开放与历史政策边界](../../tools/format-policy/test/expanded-and-era-boundaries.test.ts)：发行日前/当日、on/by、目录日期，促销与商品，准确编号和同名异印刷，天空之柱修正、禁卡漏特性和部分清单诊断。
- [十套真实预组与开放赛制挂载](../../tools/card-content/test/four-historical-eras.test.ts)、[单跳与版本固定](../../tools/format-policy/test/tag-team-cde.test.ts)：验证四时代已切至 `source-policy`（212/237/149/157，零移出）、`expanded` 内部挂载（31 张）与 10 套预组 600/600 零阻塞；拒绝跨玩法、过时或链式见证。
- [跨赛制同卡差异与确定性重演](../../tools/card-content/test/cross-format-replay.test.ts)：验证同印刷道具 `11943` 在 `standard`（`toolsAreItems: false`）与已挂载 `era-cs6ac-cs6bc`（`toolsAreItems: true`）下的物品锁差异，以及同包内同一 `printId` 通过 `definitionOverrides` 绑定不同修订的确定性重演。
- [PostgreSQL 换包冷恢复](../../tests/content-packages.pg.ts)：基于正式挂载包在 `era-cs6ac-cs6bc` 开局后切换不相关替换包进程，验证冷恢复视图一致、幂等回执与重放完整。
- [真实编译与登记](../../tools/card-content/test/derived-membership.test.ts)、[离线批次边界](../../tools/format-policy/test/batch-facts.test.ts)：实体合法但定义未就绪时不入包；区分商品缺失、重复、日期无效、印刷身份不唯一。

M3b 起事实与标准练习成员均以规范 `printId` 对齐。`cn:10..17,cn:223,en:sv9-045` 表示连续简中印刷加独立成员；只有 `cn:` 可压缩区间。历史证据中的物理来源行定位符不重写为新 URL。
