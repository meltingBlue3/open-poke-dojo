---
owner: card-data
status: active
last_reviewed: 2026-12-30
---

# 用两个工作树并行扩卡

从工作树根目录运行。先使用 Node 24、安装锁定的依赖并运行 `pnpm build`。脚手架和同步器复用构建完成的导入器、包 schema 和制卡 CLI。重印、分桶与候选生成共用 `--silver <silver-cards.sqlite3>`，与兼容冻结库的 `--db` 互斥。所有输入都应是已完成写入、已检查点的只读快照。对局运行时不需要 SQLite。

## 使用正式玩法编号

采用 Silver 时，分桶、补印、脚手架都以永久的 `GC-XXXXXX` 标识玩法，分片文件名为 `GC-XXXXXX.json`，首个定义为 `GC-XXXXXX.v1`。`yoren_code` 是印刷来源的家族编号，不是正式分片键。迁移前的旧键仅用于辨认历史输入；不要用旧键或印刷号拼装新玩法身份。临时身份只能生成仓外待审草稿。

## 校验 Silver v2 输入

在仓外用同一份冻结 Bronze 和同一版 `ptcg-silver` 构建、校验。下面的 PowerShell 示例假定上游工作树干净，已安装依赖。保留上游提交和清单中的 SQLite 摘要，数据库与报告均留在仓外。

```powershell
$up = Resolve-Path '../../Data/ptcg-silver'
$bronze = Resolve-Path 'artifacts/source/cards-frozen.sqlite3'
$out = Join-Path $env:TEMP ('opd-silver-' + [guid]::NewGuid())
$commit = git -C $up rev-parse HEAD
pnpm --dir $up silver:build --bronze-cn $bronze --out-dir $out --allow-provisional
if ($LASTEXITCODE) { throw 'Silver build failed' }
pnpm --dir $up silver:verify --bronze-cn $bronze --silver-dir $out --allow-provisional
if ($LASTEXITCODE) { throw 'Silver verification failed' }
$silver = Join-Path $out 'silver-cards.sqlite3'
$hash = (Get-Content -Raw (Join-Path $out 'manifest.json') | ConvertFrom-Json).outputSha256.'silver-cards.sqlite3'
if ((Get-FileHash $silver).Hash -ne $hash) { throw 'Silver digest mismatch' }
(Get-Item $silver).IsReadOnly = $true
```

[只读适配器](../../scripts/card-batch-silver.mjs)以 `readOnly` 和 `query_only` 读取，要求 `user_version` 与 `silver_meta.schemaVersion` 都为 2，检查身份、旧编号别名、语言变体、代表印刷与镜面表。默认语言为 `zh-CN`。重印和分桶的默认标记为 G/H/I，扫描当前标准须显式传入 `--regs 'G,H,I,J'`。

## 找出可复用印刷

### 按正式 GC 补印

```powershell
$plan = Join-Path $out 'reprints.json'
$scan = @('--silver', $silver, '--regs', 'G,H,I,J')
node scripts/card-batch-reprints.mjs @scan --dry-run --out-report $plan
```

逐分片用完整 `gameplayId` 查主表和别名表。只有 `is_provisional = 0` 的正式 GC 主分片可接收印刷。先处理 `alias_shards_detected` 中的旧分片，核实预组、历史包及证据引用，保留原 `printId` 和卡面编号。脚本不会自动删除旧分片或向别名再写一份。旧编号迁移与新增印刷分开复核，迁移后先复算锁，核对预组和各历史赛制，再重新预演。

候选仅来自 `silver_prints`，按标记筛选并排除已登记的印刷号。镜面由上游划分，同商品同号仍可能有不同代表印刷。单修订分片须通过品类、子类、名称、HP、阶段、属性、弱抗、撤退及槽位结构核对。玩法匹配使用规范字段，展示保留各印刷的 `raw_text` 与 `raw_slots_json` 中的原文。写入前统一预检，既有修订区字节须保持不变。

核对报告的 `silver_sha256`、`mode`、`new_prints`、`affected_cards`，逐项检查 `items` 的 GC、印刷号、商品、编号、标记、`source_row_sha256` 以及所有 `skipped` 原因。用 `--gids` 和 `--exclude-gids` 选择完整玩法编号或其点号前的组。若[同号伙伴的资格证据不全](check-format-eligibility.md)，先在内容副本验证历史锁，逐张暂缓需复核的印刷。将已复核的暂缓编号用逗号连接传给 `--exclude-prints`，保留同一玩法的其他印刷。显式暂缓会列为 `excluded_print`。

若规范槽位缺少可比较的费用序列，`items[].unchecked_costs` 会列出相关招式名。这类印刷仍计入同 GC 的结构匹配数。空序列表示明确零费，缺失序列则需在应用前核对卡面与已有定义。

```powershell
# 有暂缓项时，将已复核的逗号列表追加到 $scan，重新预演。
# $scan += @('--exclude-prints', $held)
node scripts/card-batch-reprints.mjs @scan --dry-run --out-report $plan
# 复核通过后使用完全相同的筛选条件，保留原预演单。
node scripts/card-batch-reprints.mjs @scan --apply --out-report (Join-Path $out 'applied.json')
```

### 重放旧 Bronze 批次

`--db` 或环境变量 `OPD_BATCH_SQLITE` 指定原始冻结库。此路径使用 `mode=ro&immutable=1` 和 `query_only`。以下签名、七列证据与临时纠偏只用于 Bronze 路径。

```sh
pnpm card:batch-reprints --db cards.sqlite3 --regs 'G,H,I,J' --out-report artifacts/reprints.json
pnpm card:batch-reprints --db cards.sqlite3 --gids P163,P206 --apply
```

默认只预演，可用 `--exclude-gids` 排除并行分配的原始编号。报告列出通过数量、样本、所有拒绝原因和通过印刷原始七列的 SHA-256（按印刷号升序）。印刷号相同不重复追加；同图鉴号异卡面、缺失来源、多个候选修订或签名歧义均跳过。同名不是相同玩法的证据。仅在工作树中复核报告后才应用。

备战目标招式的伤害有时只出现在卡文中。只有完整句式、数值和备战目标均匹配时才能重印。化石等可作为宝可梦登场的物品按印刷类别核对物品文本，按场上形态核对特性名称和槽位文本。进化审计会同时检查普通宝可梦和这些场上形态的名称与阶段。

少数印刷需以卡面复核缺失的底栏或嵌入正文的特性。`scripts/card-batch-reviewed.mjs` 只对匹配印刷号和七列 SHA-256 的 33 条记录应用复核结果。13927 的撤退费用为 1，18964–18970、19141–19147、19220、22858 的弱点栏为空。古老的根状化石、古老的背盖化石与古老的羽毛化石的 12 条记录将特性写入物品正文。按卡面拆出独立特性槽，删除同一特性的重复文本，保留物品规则与使用限制。另按卡面补齐 16870 的未来、16908 的古代、16936 的太晶标记和 19337 的 ex 规则。校正只影响内存中的清洗、玩法分组和草稿，报告仍散列原始七列。来源变化时停止该印刷的自动准入，重新核对卡面。

冻结取证测试复用 [assertFrozenSourceEvidence](../../packages/rules/test/helpers/frozen-source-evidence.ts)。每组传入 `unique` 和七列摘要 `sha`；有镜面时同时传入 `mirrors` 和两组并集摘要 `allSha`。示例见 [B0](../../packages/rules/test/m721-b0-evidence.test.ts) 和 [M7.20b](../../packages/rules/test/m720b-evidence.test.ts)。默认读 `artifacts/source/cards-frozen.sqlite3`，可用 `OPD_BATCH_SQLITE` 指定独立冻结副本。

## 只读分析赛事卡表

先运行 `pnpm content:check` 确认标准赛制与锁一致，再运行以下命令。省略参数时读取本机相邻项目的赛事库、标准赛制的 eraId 和前 20 项。缺库时提示后退出。

```sh
node scripts/card-batch-meta-priority.mjs --analytics analytics.sqlite3 --era CSV10.5C+CSV10.6C --top 10
```

以完整标准参赛记录为分母，同一卡表多次参赛按次数计。上游每个玩法编号至少有一张印刷在标准锁中，整副卡表才算覆盖。缺少玩法映射的记录计入 `unmapped`，不计为可玩。该指标只估算卡池覆盖，不验证组牌限制或对局行为。缺卡榜按涉及记录数排序；贪心曲线每步选立即解锁记录最多的玩法，并列时优先涉及记录多、编号小的玩法。

## 分桶与领单

```sh
pnpm card:batch-cluster --silver silver-cards.sqlite3 --regs 'G,H,I,J' --bucket bucket_vanilla_pokemon --limit 40 --split-workers 2
```

Silver 路径按 `canonical_id` 聚合，排除已实现的主身份及其别名。临时身份可进入待审清单，标记为 `provisional: true`。清单的 `silver_sha256` 应与补印预演一致。

默认把五桶完整清单写入 `artifacts/batch-plan/std-ghi-clusters.json`。桶名为 `bucket_vanilla_pokemon`、`bucket_simple_dsl_pokemon`、`bucket_dsl_trainers`、`bucket_script_cards`、`bucket_likely_engine_gap`。同一玩法多个重印归为一项，排序优先看印刷数，其次看预组商品覆盖数，再以代表印刷号打破平局。预组覆盖只是优先级线索，不是比赛使用率。正则标签只用于排队，不代表裁定或正式准入。清单同目录的 `worker-a.json` 和 `worker-b.json` 不会交叉分配同一原始编号。

## 生成候选

```sh
pnpm card:batch-scaffold --silver silver-cards.sqlite3 --ids cn:14338
pnpm card:batch-scaffold --silver silver-cards.sqlite3 --manifest artifacts/batch-plan/worker-a.json --out artifacts/drafts-a --with-test artifacts/drafts-a/cards.test.ts --write
```

用生成分工清单时的同一快照。临时身份只生成 `TODO_MANUAL` 草稿，`PROV-*` 不得充当正式玩法编号。Silver 草稿与报告必须写在内容源之外。

默认预览，不写文件；写入时拒绝覆盖。白板和可逐字匹配的硬币、反冲、异常、备战目标、公开后入手并洗牌的限定检索等模板生成候选，并校验印刷及修订 schema。缺进化前身、规则不明确或未能完整解释的文本产生带 `TODO_MANUAL` 的 `*.manual.json`，只供审阅，**不要放入正式内容源**。将合格候选移入各自工作树的卡文件，补齐真实操作、反例及断言后再启用表驱动测试。示例印刷号仅展示命令写法。

固定招式会按伤害栏和完整句式联合匹配。随机分支、指示物和能量计数、互换时序、备战伤害、回合限制、特性减伤及反击分别映射到已有 DSL 或已注册的规则脚本。招式按 D/E、特性按 F 对照覆盖表。匹配槽位时允许逗号宽度差异，印刷文本仍保留原字形。进化前身与跨阶进化起点均需复核，不能从图鉴号推断。

## 合流与刷新锁

1. 单仓按批复核并依次合入。并行编制时从同一基线划分互不重叠的卡文件，集中刷新共享准入清单、赛制和锁。
2. 完成人工卡文核对、场景测试和工作树差异检查。经负责人批准后，由总控合并两边改动。
3. 在合流工作树先预演，检查新增定义、印刷、目标赛制与锁变动，再应用：

```sh
pnpm card:batch-sync --dry-run
pnpm card:batch-sync --format formats/01-standard.json --add-prints cn:16870,cn:16908,cn:16936,cn:19337 --source-key wishlab-std-reprints-m721-b0 --apply
```

同一商品有多个来源时，用 `--source-key` 按商品码和来源定位，缺组就新建。首次登记须同时给出 `--source-uri` 与 `--source-revision`，后续可省略，冲突时停止。省略来源键时沿用单组规则，多组会报错。

Silver 批次直接传入已复核的预演单，同步器只读取 `items` 中的印刷号。先核对预演与应用的 `items` 完全一致，再用本批唯一的来源键、上游提交和 SQLite SHA-256 登记。下例沿用上文 PowerShell 变量，`$sourceKey` 为本批选定的来源键。

```powershell
$sync = @('--format', 'formats/01-standard.json', '--add-prints', $plan,
          '--source-key', $sourceKey, '--source-uri', "urn:opd:ptcg-silver:$commit",
          '--source-revision', $hash)
node scripts/card-batch-sync.mjs @sync --dry-run
# 核对 addedPrints、changed 和历史锁后执行。
node scripts/card-batch-sync.mjs @sync --apply
```

`--source` 可指定独立的测试内容树。新增定义按字典序追加，不删旧项。目标必须是显式选择的练习赛制；印刷参数接受逗号列表、闭区间（如 `10..12`）、文本文件或分工清单。同步在临时副本调用正式 `card-content refresh-lock`，通过后才回写。除明确扩充的滚动赛制外，旧赛制、预组锁记录必须保持一致；失败不落盘。最后检查 `git diff`，运行 `pnpm content:check`、`pnpm health:check` 和全量测试，不把 SQLite 或生成报告提交到 Git。

## 按完整句式扩展标准宝可梦

先用原始印刷核对整句与伤害栏，再编写模板；新增定式、相反语义和附加句都要进入 [标准模板测试](../../scripts/card-batch-standard.test.mjs)。空白能量费用不等于明示零费用。自己下回合禁用具名招式还须确认引号内名称就是本槽招式名；纯 `N×` 的计数以基础伤害零表示，重印不仅要匹配数值，还要核验整个计数表达式或精确脚本。进化卡另对照卡头，并递归确认前身在目标标准赛制可玩。见 [M7.12 账本](../archive/milestones/std-non-ex-templates-m712.md)。

Bronze 补印的 `--gids` 按原始图鉴编号过滤。同一编号可以拥有多份玩法。先预演，必要时将完整内容源复制到忽略目录，仅对副本运行 `--apply`。核对追加前缀、原始七列及全集合后，只将本批新文件的追加结果带回正式工作区，不能顺带改历史卡。PowerShell 应将标记引用为 `--regs 'G,H,I,J'`，避免逗号被拆成空格。

### 跨语种印刷

Silver 路线直接读取 `silver_prints.print_uid`，不使用可空的 `source_print_id` 构造标识。`--locale en` 或 `--locale ja` 可选择对应语种；登记、清单、`--ids`、`--exclude-prints` 使用 `cn:123`、`en:sv9-045` 等规范字符串。Bronze 仍保留原始行号和七列签名，进入编制域时才映射为简中 `cn:` 印刷。
