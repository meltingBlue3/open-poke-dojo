---
owner: card-data
status: active
last_reviewed: 2026-12-21
---

# 在隔离环境演练内容包发布

第三批验证从[指定资料回执](build-card-content.md)到[按范围选版](../reference/content-package-runtime.md#registry)的路径。**演练不会开放正式入口**。目前只有 `isolated.starter.v1` 验证配置，适用于演练库的标准赛制双边试牌。第四批可在同一演练范围验证[开局绑定与恢复](#bound)。第五批支持在[客户端](#browser)构筑卡组、试牌、观战和复盘。第六批支持[比较候选与追溯历史对局](#audit)。真实赛制认定与正式签发另行验收。

## 1. 在本机复现

准备 Node.js 24、pnpm 10 和可执行的 PostgreSQL `initdb`、`pg_ctl`。本地验收使用 PostgreSQL 17。在仓库根目录执行以下命令。

```powershell
pnpm install --frozen-lockfile
pnpm build
pnpm exec vitest run packages/database/test tools/card-content/test/registration.test.ts tools/card-content/test/decisions.test.ts tools/card-content/test/release-request.test.ts tools/card-content/test/release-cli.test.ts
pnpm test:release:pg
```

- 第一组用 PGlite、临时合成批次和临时密钥，检查迁移、授权、登记、重复受理、多模式切换、归档损坏和通知回滚。
- 第二组自行创建只听本机回环地址的临时 PostgreSQL 实例。使用随机密码，结束后停库并移除测试数据。无需启动现有数据库、传入连接串或提供私有源库。请在允许 `initdb` 的普通用户环境运行。
- [完整演练](../../tests/content-release.pg.ts)按顺序生成两个修订。检查批准后仍未启用、切换到第二版、缺档回退受阻、补回原件、重新选用第一版、撤回第二版、停止新建。最终移开归档及资料批次，验证独立读取历史版本和单版损坏隔离。[锁竞争测试](../../packages/database/test/releases.pg.ts)另用不同连接观测实际等待。

这两组测试可以独立重复执行。[验收记录](../reference/content-package-acceptance.md#batch-three)区分真实存储、合成卡牌和未覆盖场景。

## 2. 配置单独的演练库

手动演练时使用自己的临时库和专用密钥。执行顺序与[集成测试](../../tests/content-release.pg.ts)一致。不要对业务库运行测试脚本。

1. 库所有者在空库或受控副本上调用 [`createDatabase(...).ensureSchema()`](../../packages/database/src/client.ts)。迁移只建表，八个范围均为第 0 代且没有活动决定。基线或已记录的迁移摘要不符时先查原始结构和版本，禁止改摘要跳过检查。
2. 所有者在 `content_registry` 只写入一行，使用独立的小写 UUID 和 `rehearsal`。按[权限示例](../../tools/card-content/test/release-credentials.ts)把每把 Ed25519 公钥的 SPKI PEM、独立 `key_id` 和操作人登记到 `content_operators`。通过 `content_grants` 为每个范围单独授予 `register`、`approve`、`publish` 或 `revoke`。移除授权时保留公钥和事件。
3. 分开数据库所有者、受信离线适配器、对战读取者。参考[最小测试授权](../../tests/content-release.pg.ts)授予适配器必要的读写权限。签名人无需数据库凭据。对战读取者只读 `content_runtime_versions`，最终锁检查另授权执行 `opd_lock_selection`。不能给对战进程表所有者权限、操作人私钥、归档路径或发布写入凭据。
4. 预建互不嵌套的交接、导入和受限归档目录。由操作者按[证据清单](../reference/content-package-format.md#offline-evidence)准备固定材料。导入根目录下以候选摘要命名候选目录，以证据摘要命名证据目录。使用 `formal` 分支的模拟确认批次。`validation_only` 卡牌和旧验证池不能签发批准。

每个进程按职责配置环境。禁止把数据库口令或私钥写入请求、Git、终端参数、截图或玩家日志。

| 进程       | 环境变量                           | 用途                                                                     |
| ---------- | ---------------------------------- | ------------------------------------------------------------------------ |
| 离线签名人 | `OPD_RELEASE_KEY_FILE`             | 受保护的 Ed25519 私钥文件路径。测试使用 PKCS#8 PEM                       |
| 受信适配器 | `OPD_REHEARSAL_DATABASE_URL`       | 专用 PostgreSQL 连接。不会读取应用的 `DATABASE_URL` 作为替代             |
| 受信适配器 | `OPD_REHEARSAL_SOURCE_STORE`       | 只读确认资料目录，含回执和原件                                           |
| 受信适配器 | `OPD_REHEARSAL_INBOX`              | 仅登记时读取                                                             |
| 受信适配器 | `OPD_REHEARSAL_ARCHIVE`            | 受限封存目录。按 `候选摘要/证据摘要/candidate` 和同级 `evidence` 取回    |
| 历史复核人 | `OPD_REHEARSAL_AUDIT_DATABASE_URL` | 独立的只读 PostgreSQL 连接。反查原槽时另需只读访问上述归档和确认资料目录 |

发布程序只验证预置的公钥和授权。签名、登记或启动对战服务都不会创建授权。生产入口使用独立的 `production` 库身份和 `OPD_PRODUCTION_` 配置，当前没有可供生产登记的验证配置。

## 3. 签名并执行一次操作

[请求结构](../../tools/card-content/src/release/request.ts)中每个操作有独立的 `operationId`。以下是首次激活的格式示意。替换为已复核的库号、密钥号、决定摘要、前驱和理由。不要把示意值作为凭据。

```json
{
  "schemaVersion": "opd.release.v1",
  "registryId": "2083a876-d9c5-4083-95a2-22fb92cb0f95",
  "realm": "rehearsal",
  "operationId": "switch-001",
  "keyId": "publisher-01",
  "reason": "隔离演练首次选版",
  "command": {
    "action": "activate",
    "region": "CN",
    "language": "zh-CN",
    "format": "standard",
    "decisionDigest": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "expected": [{ "mode": "solo_mirror", "epoch": 0, "decisionDigest": null }]
  }
}
```

| `command.action`    | 必须签名的其余字段                                    | 所需授权与效果                                                  |
| ------------------- | ----------------------------------------------------- | --------------------------------------------------------------- |
| `register`          | `candidateDigest`、`evidenceDigest`、完整 `scope`     | `register`。核对确认批次并重跑计划，归档后才登记                |
| `approve`、`reject` | 同上并加 `predecessorDecision`，无前驱时显式为 `null` | `approve`。按已存原件独立复验，追加决定。只有批准新增可启用授权 |
| `activate`          | 如上例。目标为要启用的批准                            | `publish`。切换所有指定范围。回退也用此操作                     |
| `stop`              | 同上。目标为正在使用的批准                            | `publish`。停止所选范围，不撤回批准                             |
| `revoke`            | 同上。列出该批准覆盖的全部模式并提供各自实际前驱      | `revoke`。永久撤回该决定，仅清空仍指向它的范围                  |

材料类请求的 `scope` 必须与 `candidate.json` 中的 `body.scope` 完整相等。切换类请求的 `expected` 按模式标识升序排列，每个模式只出现一次。预期代次和预期决定都须相等。每次操作都要重新核准理由和意图。

在签名人环境预先准备 `request.json`，签名结果写入尚不存在的路径。受信适配器只接收签名产物和已核对的操作名。以下命令依次示范签名、执行和查证。

```powershell
pnpm --silent card-content sign-release --request request.json --out signed.json
pnpm --silent card-content activate --realm rehearsal --request signed.json
pnpm --silent card-content receipt --realm rehearsal --request signed.json
```

保留签名原件和回执里的 `requestDigest`、`operationId`、`decisionDigest`、`changes`。登记和批准的 `changes` 为空。激活、停止和撤回的 `changes` 只列实际变化的范围。停止、撤回与查证不依赖离线文件目录可用。

## 4. 处理失败和重试

- **`INVALID_RELEASE_REQUEST` 或 `SIGNATURE_WRITE_FAILED`**。检查请求结构、参数和签名输出位置。签名文件只允许新建，写入或复读失败时保留原文件供核查。
- **提交结果未知**。保持操作号和签名原件不变。先用 `receipt` 查证。查不到时须确认先前事务已经结束，再按原请求重试。不要发反向切换来猜测提交结果。
- **`OPERATION_CONFLICT` 或 `CHANNEL_STALE`**。前者表示操作号已用于其他意图。后者要求重新核对当前代次和前驱，再决定是否签发新请求。
- **`ARCHIVE_UNAVAILABLE` 或其他材料读取失败**。暂停登记、批准和启用，核对原批次与原摘要。封存后事务失败可能留下尚未引用的材料，不据此认定已登记。发现风险时仍可停止或撤回。
- **`APPROVAL_REVOKED`**。该决定不能重新启用。另选仍有效的批准，或重新核验证据并取得独立决定。历史读取只使用原激活身份。

<a id="bound"></a>

## 5. 演练开局绑定和旧局恢复

在仓库根目录构建后，可单独运行[第四批测试](../../tests/bound-matches.pg.ts)。它会新建临时 PostgreSQL 集群，创建权限受限的对战角色，并在结束时停库。故障注入只在测试库执行。

```powershell
pnpm build
pnpm exec vitest run --config vitest.postgres.config.ts tests/bound-matches.pg.ts
```

1. 先用[合成资料](../../tests/bound-fixture.ts)取得两个印刷目录一致的修订。卡组记录保存确切目录命名空间，预留传入各自的数据库修订号。验证卡组不能原地改名进入演练。
2. [宿主接口](../../apps/server/src/content/coordinator.ts)只在库身份为 `rehearsal` 时使用。调用方提供已认证主体和稳定请求号。双边试牌的两个卡组属于同一主体，按席位分别读取投影。不要向玩家转发请求表、绑定表、数据库异常或随机初始材料。
3. 第一次开局由两个连接同时提交。检查只生成一个对局号和一份绑定。故意在写入快照后中断，确认没有半局。提交后丢失响应时保留同一个请求号、卡组引用和原修订，直接重试。不要重新读取今日卡组来更改意图。
4. 在密封首答后切版，再在已支付的检索题停机。验证旧版损坏只暂停相应对局，计时和已付事实保留。补回同摘要原件后调用 `resume` 复验。另起 Node.js 进程执行 `recoverAllActive`，按原命令号重投支付，核对没有重复弃牌。
5. `START_CONFLICT` 表示同号意图不同。`START_CANCELLED` 和 `START_STALE` 表示原预留已经终止。重新确认后才能使用新号。`PAIR_UNAVAILABLE` 不暴露具体卡组或限制原因。收到 `START_UNCONFIRMED` 时保留原号查证。

完整运行范围见[第四批记录](../reference/content-package-acceptance.md#batch-four)。[对战角色的测试授权](../../tests/bound-fixture.ts)仅允许读取指定的档案字段和卡组，通过 `opd_lock_start_participants` 锁定已预留的玩家和卡组。另由卡组写入角色获得 `deck_revision_seq` 的使用权限。测试用的固定随机输入在临时库中准备，宿主请求不接受随机种子。

<a id="browser"></a>

## 6. 演练公开目录与双边试牌

先运行第 1 节的构建命令，确保 Chromium 可供 Playwright 使用。本机端口 3097 和 4174 应空闲。

```powershell
pnpm exec vitest run packages/protocol/test/catalog.test.ts apps/server/test/rehearsal.test.ts
pnpm --filter @open-poke-dojo/web build:rehearsal
pnpm --filter @open-poke-dojo/web test
pnpm --filter @open-poke-dojo/web test:e2e:rehearsal
```

[演练环境](../../tests/rehearsal-browser.ts)自行启动临时 PostgreSQL、隔离发布进程与受限对战服务。它不读取现有数据库地址。浏览器运行[独立测试](../../apps/web/e2e-rehearsal/catalog.spec.ts)，与原验证版的 `test:e2e` 分开计数。主动中断服务时 Vite 可能报告 WebSocket 连接重置。以新服务启动后能否按原目录复原对局、观战和复盘为准。

手动复核使用已按第 2–4 节配置的专用演练库。请先由库所有者完成迁移，按演练环境示例为对战角色配置会话、卡组和对局权限。只向服务端提供该角色的 `OPD_REHEARSAL_RUNTIME_DATABASE_URL` 和对应的 `OPD_REHEARSAL_REGISTRY_ID`。请勿沿用发布连接或向 Web 传递凭据。分别在两个终端运行以下命令。

```powershell
pnpm --filter @open-poke-dojo/server start:rehearsal
pnpm --filter @open-poke-dojo/web dev:rehearsal
```

1. 在浏览器进入演练，按标准赛制创建一副 1 张伊布和 59 张基本草能量的卡组。检查草稿、试抽、分享和导入。使用旧验证分享码时应拒绝导入。
2. 选择两席卡组，按需允许观战。若选中的卡组修订发生变化，请重新确认两席选择。需要观战时，暂离并从「我的对局」复制对局号，在独立浏览器会话中输入。双方由同一账号切席操作。仅获观战许可的账号不能代答。
3. 刷新页面或重启服务，再读原局。若开局响应丢失，刷新后核对原请求的目录、两席卡组修订和观战选项，再选择「确认原开局请求」。已修改或删除的卡组按原修订显示。换版后刷新目录，打开待复验的卡组并核对后保存。旧局复盘应保留原目录。

临时账号、待确认请求保存在当前标签页的会话存储，关闭标签页可能无法再取回该账号。演练模式未开放发布、签名或解除暂停的玩家接口。字段和权限见[第五批协议](../reference/content-package-runtime.md#batch-five)。

<a id="audit"></a>

## 7. 比较候选与追溯历史对局

在仓库根目录执行以下命令，复现[首次发布演练](../reference/content-package-acceptance.md#batch-six)。测试自己准备合成回执、独立操作身份与临时 PostgreSQL。故障注入仅在临时库执行，结束时移除测试材料。

```powershell
pnpm build
pnpm exec vitest run tools/card-content/test/compare.test.ts tools/card-content/test/confirmed.test.ts
pnpm exec vitest run --config vitest.postgres.config.ts tests/release-audit.pg.ts
```

手动复核时，在受限目录下为每份报告指定一个尚不存在的输出目录。与候选、交接、导入和归档目录分开。保存命令返回的 `reportSha256`，按文件原字节核对 SHA-256。报告只供授权人员复核，不放入静态资源、玩家响应或 Git。

### 7.1 离线比较

将 `$fromDir`、`$toDir` 指向两份冻结候选的根目录。从各自的独立交接记录取得 `$fromDigest` 和 `$toDigest`。此命令无需数据库连接。

```powershell
pnpm --silent card-content compare --from-dir $fromDir --from-digest $fromDigest --to-dir $toDir --to-digest $toDigest --out $comparisonDir
```

查看 `comparison.json` 中的 `differences` 和 `changes`，逐项核对新旧值、原槽及步骤。即使 `sameExecution` 为真，也要按 `review` 检查计划与旧局兼容性。不同来源命名空间下的相同编号按移除和新增分别列出。按[变更与回归约定](../reference/content-package-format.md#impact)处理，旧局引用另查。

### 7.2 查引用与反查原槽

由演练库所有者完成迁移，单独创建只读登录角色。以下以 `opd_auditor` 为例。仅查引用时只授予第一条权限。不要给该账号原始对局、卡组、签名请求或发布写权限。

```sql
GRANT SELECT ON content_audit_releases, content_audit_reservations, content_audit_matches TO opd_auditor;
GRANT SELECT ON content_audit_uses, content_runtime_versions TO opd_auditor;
```

配置上表的历史复核连接。使用该演练库的 `$registryId`、待核候选的 `$candidateDigest` 和保留对局的 `$matchId`。库号与对局号均为小写 UUID，候选摘要为 64 位小写十六进制串。反查前配置 `OPD_REHEARSAL_ARCHIVE` 和 `OPD_REHEARSAL_SOURCE_STORE`。

```powershell
pnpm --silent card-content impact --realm rehearsal --registry-id $registryId --candidate-digest $candidateDigest --out $impactDir
pnpm --silent card-content explain-match --realm rehearsal --registry-id $registryId --match-id $matchId --out $traceDir
```

1. 在 `impact.json` 中检查直接引用该候选的后继修订、预留、对局、批准、归档与程序版本。该清单可在归档离线时生成。保留 `cleanup.blockers` 指向的材料，命令不会批准清理。
2. 将 `explain-match.json` 的 `binding` 与清单中的原对局核对。以公开事件里的印刷号和槽号查全目录中的原始字段、定义修订和稳定步骤。两份清单各有自己的读取时间，复核期间若有新提交，重新导出到新目录。
3. 遇到 `AUDIT_FORBIDDEN` 时核对独立登录角色及授权范围。遇到 `AUDIT_ARCHIVE_UNAVAILABLE` 时核对原件、确认回执和证据附件。遇到 `AUDIT_INTEGRITY` 时保留原记录并检查版本引用。不要改用当前活动批准代替旧局批准。权限和字段边界见[只读复核契约](../reference/content-package-runtime.md#batch-six)。
