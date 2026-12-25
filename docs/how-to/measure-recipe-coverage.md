---
owner: card-data
status: active
last_reviewed: 2026-12-25
---

# 衡量卡牌规则候选覆盖率

本工具只统计离线规则编制候选，不读取规则包、比赛规则准入或引擎实现状态。报告中的 `admission: not_evaluated` 表示未评估赛制资格与规则准入；没有实际可对战印刷数量。
候选是通过[整张印刷检查](author-card-rules.md)的待审结果，仍须经过编制、证据、行为测试及赛制准入。
按印刷及原槽引用计数，不能用卡名、主表行数或赛制数量替代分母。

## 1. 已确认批次：实际候选统计

在仓库使用 Node.js 24、pnpm 10 运行 `pnpm install --frozen-lockfile` 和 `pnpm build`。
从[已确认资料批次](verify-card-import.md)取得资料目录、确认编号及准确的清单 SHA-256。下例使用 PowerShell：

```powershell
$matrix = "docs/specs/battle-rules/data/09-rule-coverage.json"
pnpm --silent card-recipes-coverage --store $out --confirmed-batch $batch --manifest-sha256 $digest --matrix $matrix
```

命令只读指定确认版本及经复核的 09 矩阵，不跟随现行指针，不写入草稿，不建立交接或发布内容。
资料一次读入并验证，随后按最多 128 张印刷一批运行与逐卡候选相同的检查，不重复打开来源材料。
确认、清单或矩阵不符时非零退出且无部分报告，错误信息不含本地路径或原文。

- `total` 是分母：实际印刷数及 03 档案的原槽引用数。
- `sourceReady` 与 `sourceRestricted` 依已确认资料的可编制／待核状态统计。资料可编制是必要条件，不能替代整张印刷验证。
- `candidates` 与 `needsReview` 将整个分母划分为两组；整张印刷有一个不支持的槽，所有槽都仍在待审组。
- `byFamily` 按通过检查的整张印刷分家族；`byTemplate` 对通过检查的印刷按模板及版本统计不同印刷数与匹配招式槽数。
  同一印刷可含多个模板，因此模板印刷数不能直接相加。正数家族／模板数分别计为两个 distinct 值；零值表示本次无候选。
- `reviewReasonPrintCounts` 按拒绝原因统计印刷。同一印刷的同一原因只计一次，不同原因可以重叠。未收录的原因使用统一的
  `other_review_reason`，不输出动态字段路径。
- `pin` 固定确认版本、材料版本、来源快照、清单、确认记录和 09 矩阵摘要；`scope` 指示来源、资料集、地区、语言、范围种类及生效点。
  不输出印刷编号、卡名、私有文本、源路径、复核人或逐卡参数。

## 2. Windows 或无仓库环境执行

在已经构建成功的仓库中，生成**新的**便携目录；目录不能已存在：

```powershell
pnpm --silent card-recipes-coverage-bundle --out-dir artifacts/recipe-coverage-portable
```

只复制生成的 `card-recipes-coverage.mjs` 到需要检查来源的电脑，并使用该电脑已有仓库中的
`docs/specs/battle-rules/data/09-rule-coverage.json`（可单独复制已有的公开矩阵）。构建工具不打包或提取原文矩阵。
不需要仓库、pnpm、编译步骤或 node_modules，也无需把私有数据发给任何服务。目标电脑须有 Node.js 24 或更新版本。
矩阵来自已审查的公开规范文件，运行时核验固定 canonical SHA-256；改动文件内容不会被接受。

```powershell
node .\card-recipes-coverage.mjs --store $out --confirmed-batch $batch --manifest-sha256 $digest --matrix .\09-rule-coverage.json
```

同一输入的独立进程输出确定。若重定向到 JSON 文件，只在成功退出后使用报告。
只读冻结批次与冻结 SQLite 的访问权限由本地维护者控制；无需提交报告、资料、数据库或便携产物到 Git。

## 3. 未确认时的两个诊断

只有矩阵时可查看下一批候选模板的**线索分布**：

```powershell
node .\card-recipes-coverage.mjs --matrix .\09-rule-coverage.json --matrix-only
```

有冻结的独立 SQLite 副本但尚无确认批次时可预检：

```powershell
node .\card-recipes-coverage.mjs --matrix .\09-rule-coverage.json --raw-sqlite $env:OPD_SOURCE_SQLITE
```

第一种输出 `recipe_matrix_lead_diagnostic`，仅统计固定规范矩阵。
第二种输出 `unconfirmed_recipe_source_diagnostic`，以只读 validation-only 流程检查原件、计数、原件摘要和矩阵对照。
不声称范围完整，不使用修订决定，不伪造确认记录或候选判断，不创建文件或草稿。
两种诊断均不能当成已确认的候选覆盖率。实际候选报告必须使用第 1 节。

## 4. 本轮公开基准与限制

固定 09 矩阵共索引 21,696 张印刷、34,689 个槽引用。直接 E 主表模板线索分布如下：

| 模板 | 不同直接主表行 | 涉及印刷 | 槽引用 |
| ---- | -------------: | -------: | -----: |
| L07  |            293 |      917 |    920 |
| L14  |             76 |      367 |    367 |
| L21  |             64 |      177 |    183 |

三个模板的并集涉及 1,452 张印刷，其中 590 张为宝可梦、无矩阵规则信号、且所有索引槽为上述直接 E 槽或 D 槽。
590 仍不是候选数量：没有检查基础阶段、原文的整句语法、有效字段、费用、伤害、异常或已核定决定，也不能证明真实原件的成员顺序。

独立四印刷合成测试确认批次中，3 张资料可编制、1 张受限；2 张整印刷候选（基本能量、无效果固定伤害各一张），2 张需审。
全部 4 个原槽引用均被统计。非候选不会贡献模板匹配数。切换为每批 1 张、2 张仍获得相同结果。
测试的批次只用于验收工具，没有发布权限。

新增效果模板的独立合成确认批次包含 15 张印刷、22 个槽引用。其中 10 张（13 槽）通过整张候选检查，
5 张（9 槽）仍需审。L07@1 为 5 张／6 个匹配招式槽，L14@1 为 2 张／2 槽，L21@1 为 3 张／3 槽。
同一印刷两个相同模板槽只计一张印刷；含一个匹配槽及另一个不支持槽的印刷不会贡献候选模板数。
同一卡多次出现的拒绝原因也只计一次。这些是合成测试结果，不是全量卡牌规则编制率。

维护者须在真实冻结来源的已确认批次上运行第 1 节才能报告完整原件的实际整印刷候选数量。
