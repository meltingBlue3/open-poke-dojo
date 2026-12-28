---
owner: card-data
status: active
last_reviewed: 2026-12-27
---

# 用两个工作树并行扩卡

以下命令从工作树根目录运行。先使用 Node 24、安装锁定的依赖并运行 `pnpm build`；脚手架和同步器复用构建完成的导入器、包 schema 和制卡 CLI。三个读取 SQLite 的命令使用 `--db <文件>` 或环境变量 `OPD_BATCH_SQLITE`；源数据库应为已完成写入、已检查点的不可变快照。连接只读（`mode=ro&immutable=1`、`query_only`），对局运行时不需要 SQLite。

## 找出可复用印刷

```sh
pnpm card:batch-reprints --db cards.sqlite3 --regs G,H,I --out-report artifacts/reprints.json
pnpm card:batch-reprints --db cards.sqlite3 --gids P163,P206 --apply
```

默认只预演，可用 `--exclude-gids` 排除并行分配的原始编号。报告列出通过数量、样本、所有拒绝原因和通过印刷原始七列的 SHA-256（按印刷号升序）。印刷号相同不重复追加；同图鉴号异卡面、缺失来源、多个候选修订或签名歧义均跳过。同名不是相同玩法的证据。仅在工作树中复核报告后才应用。

备战目标招式的伤害有时只出现在卡文中。只有完整句式、数值和备战目标均匹配时才能重印。化石等可作为宝可梦登场的物品按印刷类别核对物品文本，按场上形态核对特性名称和槽位文本。进化审计会同时检查普通宝可梦和这些场上形态的名称与阶段。

少数印刷需以卡面复核缺失的底栏或嵌入正文的特性。`scripts/card-batch-reviewed.mjs` 只对匹配印刷号和七列 SHA-256 的 29 条记录应用复核结果。13927 的撤退费用为 1，18964–18970、19141–19147、19220、22858 的弱点栏为空。古老的根状化石、古老的背盖化石与古老的羽毛化石的 12 条记录将特性写入物品正文。按卡面拆出独立特性槽，删除同一特性的重复文本，保留物品规则与使用限制。校正只影响内存中的清洗、玩法分组和草稿，报告仍散列原始七列。来源变化时停止该印刷的自动准入，重新核对卡面。

## 分桶与领单

```sh
pnpm card:batch-cluster --db cards.sqlite3 --bucket bucket_vanilla_pokemon --limit 40 --split-workers 2
```

默认把五桶完整清单写入 `artifacts/batch-plan/std-ghi-clusters.json`。桶名为 `bucket_vanilla_pokemon`、`bucket_simple_dsl_pokemon`、`bucket_dsl_trainers`、`bucket_script_cards`、`bucket_likely_engine_gap`。同一玩法多个重印归为一项，排序优先看印刷数，其次看预组商品覆盖数，再以代表印刷号打破平局。预组覆盖只是优先级线索，不是比赛使用率。正则标签只用于排队，不代表裁定或正式准入。清单同目录的 `worker-a.json` 和 `worker-b.json` 不会交叉分配同一原始编号。

## 生成候选

```sh
pnpm card:batch-scaffold --db cards.sqlite3 --ids 14338
pnpm card:batch-scaffold --db cards.sqlite3 --manifest artifacts/batch-plan/worker-a.json --out artifacts/drafts-a --with-test artifacts/drafts-a/cards.test.ts --write
```

默认预览，不写文件；写入时拒绝覆盖。白板和可逐字匹配的硬币、反冲、异常、备战目标、公开后入手并洗牌的限定检索等模板生成候选，并校验印刷及修订 schema。缺进化前身、规则不明确或未能完整解释的文本产生带 `TODO_MANUAL` 的 `*.manual.json`，只供审阅，**不要放入正式内容源**。将合格候选移入各自工作树的卡文件，补齐真实操作、反例及断言后再启用表驱动测试。示例印刷号仅展示命令写法。

固定招式会按伤害栏和完整句式联合匹配。随机分支、指示物和能量计数、互换时序、备战伤害、回合限制、特性减伤及反击分别映射到已有 DSL 或已注册的规则脚本。招式按 D/E、特性按 F 对照覆盖表。匹配槽位时允许逗号宽度差异，印刷文本仍保留原字形。进化前身与跨阶进化起点均需复核，不能从图鉴号推断。

## 合流与刷新锁

1. 单仓按批复核并依次合入。并行编制时从同一基线划分互不重叠的卡文件，集中刷新共享准入清单、赛制和锁。
2. 完成人工卡文核对、场景测试和工作树差异检查。经负责人批准后，由总控合并两边改动。
3. 在合流工作树先预演，检查新增定义、印刷、目标赛制与锁变动，再应用：

```sh
pnpm card:batch-sync --dry-run
pnpm card:batch-sync --format formats/01-standard.json --add-prints 20662,20666 --apply
```

`--source` 可指定独立的测试内容树。新增定义按字典序追加，不删旧项。目标必须是显式选择的练习赛制；印刷参数接受逗号列表、闭区间（如 `10..12`）、文本文件或分工清单。同步在临时副本调用正式 `card-content refresh-lock`，通过后才回写。除明确扩充的滚动赛制外，旧赛制、预组锁记录必须保持一致；失败不落盘。最后检查 `git diff`，运行 `pnpm content:check`、`pnpm health:check` 和全量测试，不把 SQLite 或生成报告提交到 Git。

## 按完整句式扩展标准宝可梦

先用原始印刷核对整句与伤害栏，再编写模板；新增定式、相反语义和附加句都要进入 [标准模板测试](../../scripts/card-batch-standard.test.mjs)。空白能量费用不等于明示零费用。自己下回合禁用具名招式还须确认引号内名称就是本槽招式名；纯 `N×` 的计数以基础伤害零表示，重印不仅要匹配数值，还要核验整个计数表达式或精确脚本。进化卡另对照卡头，并递归确认前身在目标标准赛制可玩。见 [M7.12 账本](../archive/milestones/std-non-ex-templates-m712.md)。

补印的 `--gids` 按原始图鉴编号过滤，不是按新增修订过滤。同一编号可以拥有多份玩法；先预演，必要时将完整内容源复制到忽略目录，仅对副本运行 `--apply`。核对追加前缀、原始七列及全集合后，只将本批新文件的追加结果带回正式工作区，不能顺带改历史卡。PowerShell 应将标记引用为 `--regs 'G,H,I'`，避免逗号被拆成空格。
