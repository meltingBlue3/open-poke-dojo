---
owner: card-data
status: active
last_reviewed: 2026-12-21
---

# 冻结、独立验证并检查两副卡表

Stage 7.1 当前支持离线编制、独立复验和双边准入。以下命令在仓库根目录用 PowerShell 执行。准备 Node.js 24、pnpm 10，先运行 `pnpm install --frozen-lockfile` 和 `pnpm build`。日常使用验证卡池见[运行模式](#modes)。

## 1. 用随仓样本复现三张卡

无需源库。每次选择一个尚不存在的输出目录。保留第一次结果以便比较。

```powershell
$out = Join-Path "artifacts/stage-7.1" ("validation-" + [guid]::NewGuid().ToString("N"))
pnpm card-content freeze --fixture tools/card-content/examples/source.json --authoring tools/card-content/examples/authoring.json --out $out
pnpm card-content check --dir $out
```

两个命令都应输出 `purpose=validation_only`、`prints=3` 和相同的四项摘要。随仓[来源](../../tools/card-content/examples/source.json)与[底稿](../../tools/card-content/examples/authoring.json)对应的 `candidateDigest` 为 `2392db53a176f8ed019da6a421a5763e144bb5f9081497c112cd0f51c4fda25f`。这个值只对应本版样本与编译器。

| 文件                     | 要核对的内容                                                                |
| ------------------------ | --------------------------------------------------------------------------- |
| `ledger/index.json`      | 印刷 1、209、881 各自的原槽、精确成员 B01、D0033、T0297.2，及编制和复核依据 |
| `execution/content.json` | 规则、操作顺序、版本、依赖和可回查的步骤位置                                |
| `execution/plan.json`    | CP19–24 共七个分支，CP21 的选零与选一分别存在                               |
| `candidate.json`         | 来源、用途、范围、兼容版本、依赖与清单摘要                                  |

`freeze` 在同一父目录写临时文件，按实际字节复读成功后才改名。已有目标目录会被拒绝。保留原文件，重新冻结时另选新目录。不要在目录内添加报告、修改换行或用格式化工具重写 JSON。诊断在标准错误流，失败时进程返回非零。

`check` 独立复读这四个文件，校验规范字节、引用、执行展开和摘要。它不访问源库，也不认证档案来源、签发人或赛制资格。收到别人提供的目录时，另用受信渠道给出的候选摘要对照。运行下面的测试可复查[单局手算与恢复](../../tools/card-content/test/engine.test.ts)和[破坏性反例](../../tools/card-content/test/freeze.test.ts)。

```powershell
pnpm exec vitest run tools/card-content/test packages/cards/test/content-codec.test.ts
```

<a id="independent"></a>

### 1.1 复验七个分支并检查双方卡表

沿用上一步的 `$out`。以下命令仅用于随仓隔离样本。验证器需要仓库内冻结的 09、10、12 材料。候选、证据、私有诊断各用不同的同级目录。保留输出的两个摘要，以便在另一进程复验。

```powershell
$digest = "2392db53a176f8ed019da6a421a5763e144bb5f9081497c112cd0f51c4fda25f"
$run = "review-" + [guid]::NewGuid().ToString("N")
$evidence = Join-Path "artifacts/stage-7.1" ("evidence-" + $run)
$pairOut = Join-Path "artifacts/stage-7.1" ("pair-" + $run)
$report = pnpm --silent card-content verify --dir $out --candidate-digest $digest --run-id $run --operator "local-review" --out $evidence | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$report.allPassed) { throw "请先检查验证报告" }
$pin = $report.evidenceDigest
pnpm --silent card-content check-evidence --dir $out --candidate-digest $digest --evidence $evidence --evidence-digest $pin
if ($LASTEXITCODE -ne 0) { throw "复验未通过" }
pnpm --silent card-content assess-pair --dir $out --candidate-digest $digest --evidence $evidence --evidence-digest $pin --decks tools/card-content/examples/pair.json --out $pairOut
if ($LASTEXITCODE -ne 0) { throw "请检查双边准入结果" }
```

1. 查看 `$report`。样本应为 `planned=7`、`passed=7`、`verifiedSlots=3`，旧局样本为 0。报告及附件结构见[证据清单](../reference/content-package-format.md#offline-evidence)。另一个人复验时应事先独立取得两个摘要。命令不验证签发身份。
2. `check-evidence` 重新执行计划，逐字节核对原始输入、结果、报告和附件。重新运行 `verify` 会产生另一份带运行时间的报告。复验既有证据时应沿用原运行编号与摘要。
3. [两席样本](../../tools/card-content/examples/pair.json)各用一张 209 与 59 张 1。预期 `eligible=true`、`code=ELIGIBLE`、`authorization=not_checked`。检查 `$pairOut/assessment.json` 中的 120 个实体来源、取得路径、最小定义、位置及摘要。候选中的 881 没有进入本局集合。

`verify`、`check-evidence` 和 `assess-pair` 返回 0 表示本次检查通过，2 表示报告有未通过项或组合被拒，1 表示参数、输入完整性或执行错误。先查 `evidence.json` 的 `firstDifference` 和四维判定。组合拒绝只向标准输出写 `PAIR_UNAVAILABLE` 等通用字段。私有文件保留内部原因且不给出可开局材料。**附件、文件清单和诊断只供受信复核人查看**，其中可包含双方卡表、隐藏实体、选择和验证随机输入。不要把离线工具当成玩家接口。

```powershell
pnpm exec vitest run packages/rules/test/admission.test.ts tools/card-content/test/verification.test.ts tools/card-content/test/verification-faults.test.ts
```

## 2. 从指定资料回执检查原槽

只在已有[第 13 份规范的确认记录](verify-card-import.md)时走此路径。把本地交接目录、所选历史回执的 `batchId` 与已留存的 `manifestSha256` 分别放入下面三个变量。回退后使用本次确认号，材料号由回执给出。不要把 01 文件所在的子目录、源数据库路径或最新目录名当成交接目录。

```powershell
$store = Read-Host "交接目录，含 handoffs.sqlite3 和 candidates"
$batch = Read-Host "确认回执的 batchId"
$manifest = Read-Host "已核对的 01 清单 SHA-256"
pnpm card-content inspect-source --store $store --confirmed-batch $batch --manifest-sha256 $manifest --prints 1,209,881,13927
```

先核对回执、全批分母和 01–07 的完整性，再查看指定印刷。读者不会追随活动指针或补建缺失的库。给出的编号必须都在该批次内。对已存在但不能采用的印刷，查看 `availability`、`blockers`、原字段与 `reason`。例如缺少撤退值的 13927 应保留缺失状态，`sourceRecordSha256` 为空，不能按零费用编制。该输出含受限的原始资料，只供离线复核。

## 3. 冻结已确认资料的编制结果

先独立核定目标印刷、规则与期限，再准备符合[输入结构](../../packages/cards/src/package/schema.ts)的 UTF-8 底稿。对每条 `entries` 复核原槽、成员、采用字段与 `sourceRecordSha256`，同时核定身份、限制组、计划分支及独立预期。确认资料走 `formal` 分支，隔离样本只能走 `validation_only` 分支。两种来源的原文、摘要和用途各自保留。

```powershell
$authoring = Read-Host "已复核底稿的 JSON 路径"
$target = Join-Path "artifacts/stage-7.1" ("candidate-" + [guid]::NewGuid().ToString("N"))
pnpm card-content freeze --store $store --confirmed-batch $batch --manifest-sha256 $manifest --authoring $authoring --out $target
pnpm card-content check --dir $target
```

[starter.v1](../../packages/cards/src/package/profile.ts) 只支持单个原生槽的基本能量、简单数值招式和已核对措辞的 T0297.2 检索。多槽、借入、授予、需要校正或同名归并的条目仍须单独处理。确认资料分支的完整命令用[临时合成批次](../../tools/card-content/test/confirmed.test.ts)测试，示例底稿不能直接当作真实批次的复核凭据。

对 `formal` 候选使用[同一组验证命令](#independent)时，改用 `$target` 及其独立取得的摘要，三条命令都追加 `--store $store --confirmed-batch $batch --manifest-sha256 $manifest`。每次重新核对指定回执和原始材料。两席输入使用当前来源的命名空间、有效时间和核准的模式。不能沿用示例的 `fixture/starter`。如缺少已确认原件，应停止该路径。

`formal` 只标记候选用途。离线复验不签发批准。直接装入测试引擎的 `materializeVerificationBundle` 仍只接受隔离样本。库接口 `parseEvidence` 和 `parseRelease` 校验报告、决定和候选的对应关系，后者始终返回 `authorization=not_checked`。新旧候选可[按摘要比较](rehearse-card-releases.md#audit)。下一步可[在隔离环境演练登记、批准与换版](rehearse-card-releases.md)。[开局绑定与恢复](rehearse-card-releases.md#bound)目前只在隔离环境演练。

<a id="modes"></a>

## 4. 选择运行模式

| 场景         | 操作与结果                                                                                                                                                       |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 本地演示     | 分别运行 `pnpm --filter @open-poke-dojo/server dev` 与 `pnpm --filter @open-poke-dojo/web dev`。使用旧验证池，服务端开发命令自带 `--verification`                |
| 本地验证构建 | `pnpm --filter @open-poke-dojo/web build:verification` 写入独立的 `apps/web/dist-verification`。用 `pnpm --filter @open-poke-dojo/web preview:verification` 预览 |
| 隔离演练     | 按[浏览器演练步骤](rehearse-card-releases.md#browser)使用专用库、服务入口和演练版客户端。与旧验证模式分开启动                                                    |
| 正式默认     | `pnpm build` 生成的 Web 入口提示尚无已批准内容。服务端 `pnpm --filter @open-poke-dojo/server start` 默认在连接数据库前以 `NO_APPROVED_CONTENT` 退出              |

`OPD_CONTENT_MODE` 只接受 `formal` 或 `verification`，环境变量优先于服务端命令行开关。程序化创建本地验证服务须显式传 `contentMode: "verification"`。仅在隔离的开发或测试环境使用验证开关。旧分享码与历史测试数据继续按原目录解释，冻结新候选不会替换它们。
