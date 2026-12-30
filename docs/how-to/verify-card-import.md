---
owner: card-data
status: active
last_reviewed: 2026-12-24
---

# 验证与恢复离线卡牌资料批次

在仓库根目录使用 Node.js 24 和 pnpm 10，先运行 `pnpm install --frozen-lockfile` 和 `pnpm build`。下文使用 PowerShell。将 `OPD_SOURCE_SQLITE` 指向**已冻结的独立 SQLite 副本**，不要直接复制仍有未合并 WAL 的数据库。导入器只读打开来源。

[清洗流程](../explanation/card-data-pipeline.md)说明资料用途，[验收约定](../specs/battle-rules/13-pipeline-acceptance.md#handoff)规定第 12 份规范接收时须核对的证据。本文所有确认只修改指定的本地输出目录。导入不生成可执行规则包，也不授权线上对局。

## 1. 选择检查范围

- `pnpm test` 在未设置 `OPD_SOURCE_SQLITE` 时运行可移植测试，跳过真实快照套件。配置了非空路径后，路径错误、源表损坏或基线不符都会失败。
- `pnpm test:baseline` 要求配置真实基线，包含三份摘要、逐成员 09、195 个印刷的独立清单、撤回 E0766 及九项变化的全量对照。只在内存中构造变更。
- `pnpm card-import --help` 列出导入和恢复参数。相对路径按启动命令的目录解释。不同来源或环境使用不同的 `--out`。

先生成隔离验证材料。没有外部范围凭据时，仅使用这一路径检查非空来源。未提供范围文件时，命令沿用冻结参考环境的地区、语言和生效点，输出中可查 `effectiveAt`。

```powershell
$out = "artifacts/card-batches"
$db = $env:OPD_SOURCE_SQLITE
$matrix = "docs/specs/battle-rules/data/09-rule-coverage.json"
pnpm card-import --db $db --validation-only --out $out
```

验证材料位于 `validation/<batchId>/`，不能直接晋升。只有通过七关的候选才写材料。未通过七关时，错误输出的 `reportPath` 指向独立的 `diagnostics/` 诊断记录，可查看首处差异和完整的矩阵差异明细，原指针保持不变。

缺少招式费用时默认阻塞。只有印刷身份、原槽、招式名、伤害、卡文与缺失类型全部匹配，才可按已核定的 `confirm_zero_cost` 记录采纳零费。示例为印刷 19600 的「痒痒花粉」，依据见[简中官方对战方式](https://www.pokemon.cn/tcg-rules-howtoplay?pageName=basic_rules05%2F)。撤回记录后该槽重新阻塞。

道具的授予招式若缺少完整标题，仅在 `confirm_granted_attack` 匹配印刷身份、槽位、原始全文和授予结构时采纳。22164 对照同一 `Y1347` 的其余 10 个印刷，补为「进化」和 1 个无色能量。`inspect-source` 中的 `grants[].adoptedAttack` 给出核定值，原文范围仍为 `null`。原文变化或撤回决定后重新审查。

## 2. 确认冻结参考批次

初始确认只在没有现行记录的目录执行。下列命令会写入本地交接记录。只有源码中固定的[来源摘要](../../tools/card-import/src/scope.ts)和[矩阵摘要](../../tools/card-import/src/matrix.ts)均匹配时，才可省略独立的范围凭据。

```powershell
pnpm card-import --db $db --verify-09 $matrix --out $out --handoff-id reference-01
pnpm card-import --status --out $out
```

读 `currentBatchId` 确定当前资料版本，读 `history` 取得 `handoffId`、前驱、审批依据、材料版本、清单摘要和变化成员。不要按目录名或时间推断当前版本。没有确认记录的历史目录仍可留作旧版证据，须从可核原件重建才可进入新流程。

- 目录 `candidates/<materialBatchId>/` 中的 02 至 07 保存原始行、印刷档案、来源片段、反向关系、问题和决定、对账与限制。最后写入 01 清单，其中列出其余六份文件各自的 SHA-256。
- 07 中的 `confirmedBatchId` 始终为空。确认时才在 `handoffs.sqlite3` 中一并写入清单摘要、前驱和待通知责任。即使文件已齐全，缺少该记录的候选也不可作为前驱。
- `--read` 按指定版本重验全部文件、原件和派生摘要。将下例中的 `$batch` 设为状态输出中的批次编号。缺件时拒绝读取，不从别版借用缺失文件。

```powershell
pnpm card-import --read $batch --out $out
```

## 3. 更新来源或决定

正式更新同时提供当前批次编号和完整目标快照。执行计划绑定前驱的清单摘要。导入会重建独立全量结果，与增量侧的档案、问题、矩阵成员和反向关系逐项对照。新增或撤出成员等影响范围无法限定的变化会触发全量重算。若前驱曾核对 09，后继也必须核对 09。当前拒绝未还原成完整快照的 `delta_changeset`。

外部来源的 `--scope` 参数指向 UTF-8 JSON 文件。下例为字段示意，须由数据责任人提供真实修订、核验人、数量和摘要。两个摘要必须来自独立清单，计算口径见[来源与快照](../specs/battle-rules/13-source-snapshot.md)。输入校验不会核实签名或操作者身份，输出目录权限和审批凭据由本地维护者负责。

```json
{
  "sourceSystem": "wishlab-sqlite",
  "dataset": "cards",
  "region": "CN",
  "language": "zh-CN",
  "scopeKind": "full_snapshot",
  "completeCredential": true,
  "effectiveAt": "2026-12-16T00:00:00Z",
  "attestation": {
    "sourceRevision": "由来源方指定的修订",
    "reviewedBy": "复核责任人",
    "printCount": 21696,
    "printIdsSha256": "9616cf3989d7efc2e970893944c7741885d5aac168b3aae2ff0bb67001ac292b",
    "sevenColumnSha256": "ee423321b07620891d9b6336c661d1e2974b6d8a44a24a2f5c6cff1d8552d4df"
  }
}
```

- 有分片时列出 `expectedSliceIds` 和 `receivedSliceIds`。存在明确撤出时用 `withdrawnPrintIds` 逐一声明，须与同范围已确认前驱的实际差集一致。`parentSnapshotId` 若提供，填写前驱的来源快照标识。
- 新快照与冻结 09 对照时，先检查诊断中的变化与 `matrixDiffSha256`。复核人批准后才可在 `attestation.approvedMatrixDiffSha256` 填入该摘要。摘要绑定来源快照，未映射的槽仍保留待核线索。不得用一次数量相等替代成员核验。
- `--decisions` 接收[完整决定数组](../../tools/card-import/src/decision-input.ts)，首次导入省略时使用[内置决定集](../../tools/card-import/src/decisions.ts)。后续导入省略时沿用已确认前驱的决定集。空数组撤回全部决定。历史决定和本次应用结果分别保留在相应版本的 06。
- 首次全量可加 `--checkpoint-dir artifacts/checkpoints`。恢复时使用相同输入与计划，只复用已完成且成员和校验和一致的分段。增量的独立全量对照不读保存点。

```powershell
pnpm card-import --db $db --scope $scopeFile --verify-09 $matrix --decisions $decisionsFile --predecessor $batch --handoff-id update-02 --out $out
```

## 4. 恢复、补送与回退

1. 丢失响应时先查 `--status`。同一交接编号及同一请求重试会返回 `idempotent_replay`。同号异内容拒绝。若其他计划先完成，请用新前驱重新生成差异并申请新的交接编号。
2. 在 `pending` 中查看尚未送达的交接。**仅在下游确实收到该版本后**执行 `pnpm card-import --ack update-02 --out $out`。此命令只登记送达，不会自动向任何服务发送数据。
3. 回退前重核旧版仍满足当前依据和限制。以 `--status` 中现行编号作为 `$current`，将恢复目标编号和对应清单摘要分别赋给 `$target` 和 `$digest`。填写真实复核人及理由。回退会在现行决定集和生效点下复核相关印刷。已失效的旧校正不能借回退重新生效。通过后新增一条记录，保留原材料、既有绑定和未完通知。

```powershell
pnpm card-import --rollback $target --predecessor $current --target-digest $digest --reviewer $reviewer --reason $reason --handoff-id restore-03 --out $out
pnpm card-import --status --out $out
```

本地资料交接使用单个 SQLite 日志和同卷目录改名。备份时保留日志与对应的全部材料。进程中断恢复测试不覆盖操作系统断电或网络文件系统故障。

## 5. 盘点已确认的资料

完成构建后，使用第 2 节取得的资料目录、确认编号和清单摘要。工具只读指定批次，不追随当前指针。默认统计单位是该快照中的印刷，不是卡名、定义或比赛可用卡。

```powershell
pnpm --silent card-inventory summary --store $out --confirmed-batch $batch --manifest-sha256 $digest
pnpm --silent card-inventory prints --store $out --confirmed-batch $batch --manifest-sha256 $digest --ids cn:1,cn:209
pnpm --silent card-inventory prints --store $out --confirmed-batch $batch --manifest-sha256 $digest --all
```

输出为 UTF-8 JSON Lines。首行始终是整批摘要及来源标识；指定印刷不会改变分母。后续每行一张印刷，按印刷编号升序排列。若要保存，请重定向到本地文件，仅在命令成功退出后使用结果。无需提交报告、卡图或原始资料。

- `currentSnapshot` 是本批的印刷数、不同原始卡名数、原槽引用数及可编制／待核数量。撤出的印刷只计入相对前驱的 `withdrawnFromPredecessor`，不加进当前印刷数。诊断按未关闭问题组及其代码统计，一个问题组可能涉及多张印刷；弱点字段不完整和缺撤退另按印刷统计。
- 印刷行给出编号、原卡名、商品、收录编号、原赛制标记、印刷类别、原槽数量及资料阻塞原因。缺值保留为空，来源标记不自动转换为参赛资格。需要核对正文、费用和校正时，再使用[内容构建指南](build-card-content.md)中的 `inspect-source`。
- 报告不读取赛制策略或引擎实现。所有行的资格为 `unknown`，实现状态为 `not_reviewed`，两项总数为 `null`（未评估，不能解读为零）。后续如叠加资格或支持率，需要按来源与印刷编号连接独立的、注明生效版本的政策判定及行为验证证据。当前工具不能据此发布卡片或开放对局。

## 从已确认资料生成图鉴索引并验证分页

用 `--status` 获取已确认的批次和 manifest 摘要。准备一个资料库外的私有输出目录，目标文件必须尚不存在。请勿将全量索引、原始 SQLite 或图片提交到 Git。输出统计中的「可编制」仅指资料可供写规则，不代表此印刷可加入某赛制的卡组。

```powershell
pnpm card-browse-project --store $out --confirmed-batch $batch --manifest-sha256 $digest --out $indexPath
pnpm card-browse-bench --package content/packages/cn-multi-7.3-d.json --index $indexPath
```

投影器只输出印刷编号、名称、类型、属性、系列代码、收藏编号和标记，按印刷编号去重校验并排序。投影包含资料尚受限的印刷，不包含卡文、图片、规则定义或赛事资格。只有服务端独立载入的规则包才能开放构筑和对局。

没有私有源库时运行 `pnpm card-browse-bench --package content/packages/cn-multi-7.3-d.json --synthetic`。此模式使用明确标记的合成资料，不代表真实印刷测量。在两个模式中，基准均在独立 Node 进程测量 500、2,000 和全量印刷；保留已实现的印刷，仅对余量抽样。它运行生产图鉴查询，逐页验证集合无重无漏，比较未变化的预组冻结材料，并报告索引和单页的原始及 gzip 大小、查询 p50/p95、冷启动分项和进程峰值 RSS。测试不计入网络、浏览器、PostgreSQL 或带活跃对局的完整服务进程，不能据此保证部署内存上限。
