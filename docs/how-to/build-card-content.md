---
owner: card-data
status: active
last_reviewed: 2026-12-25
---

# 构建与使用卡牌内容包

在仓库根目录运行 `pnpm install --frozen-lockfile` 和 `pnpm build`。以下命令使用 PowerShell。

## 构建、检查与回退

```powershell
pnpm card-content build --input tools/card-content/examples/starter.json
pnpm card-content check --input artifacts/packages/sample-1.json
pnpm card-content play --input artifacts/packages/sample-1.json
```

样本只覆盖基础能量、伊布和高级球。构建默认将产物写到 Git 忽略的 `artifacts/packages/<version>.json`（可用 `--out` 显式指定），相同字节重复构建成功，已有路径内容不同时拒绝覆盖。修改规则或展示内容时使用新版本，提交源文件、锁文件及对应回归测试；评审时核对 [JSON 格式](../reference/content-package-format.md) 和卡文。现有九个历史兼容测试夹具冻结于 [content/packages](../../content/packages)，不可增删或改动；新版和全卡池产物不得提交到 Git。回退时可使用保留的历史产物或以前的源码提交重建对应版本。

## 构建服务器只读规则索引

在构建机上创建全新的输出目录；不要直接在运行中的目录上写入或刷新。下面的命令读取同一份已锁定的编制源，只有核对通过后才会发布清单。

```powershell
New-Item -ItemType Directory -Force artifacts/packages | Out-Null
pnpm card-content build-indexed --input content/source --out artifacts/packages/current-index
$env:OPD_CONTENT_PACKAGE = (Resolve-Path artifacts/packages/current-index/manifest.json).Path
```

`manifest.json` 指向同目录中以文件摘要命名的只读 SQLite；将两者作为一个整体保留或复制。清单里的 `packageSha256` 是规范 v2 逻辑包摘要，`artifactSha256` 是具体 SQLite 文件的摘要。服务启动会核对产物完整性；这不能证明发布方身份，清单和归档仍须来自可信构建。临时练习与既有冻结夹具可继续传入显式 JSON 路径，原大小与嵌套限制不变。正式归档的安装、环境变量及回退见[Linux 测试部署](deploy-linux-test.md)。

## 按卡编制与换边试跑

[content/source](../../content/source) 及其中的 `authoring.lock.json` 是正式内容的唯一入库真相源。运行 `pnpm content:check` 重新派生赛制成员与修订，核对锁和逻辑包的规范摘要，并逐个赛制审计（不写文件，失败返回非零）；运行 `pnpm content:build` 显式导出当前小型 JSON，或运行 `build-indexed` 生成只读索引。Linux 发版默认在干净 Git 提交中确定性现编现验，详见[部署指南](deploy-linux-test.md)。

多人编制使用[分卡目录](../../content/source)。先找到自己要改的内容：

- `release.json` 保存版本。`formats/*.json` 一赛制一文件；`presets/*.json` 一预组一文件。两个目录分别按文件名排序；数字前缀用于稳定展示次序，卡表内顺序按原样保留。
- `cards/*.json` 保存印刷与规则修订；[已复核定义](../../content/source/reviewed-definitions.json)只登记可执行且已核验的 `definitionId`。不要把草稿或只有资料的印刷加入此表。只有一个修订且它已复核时，无需在每个赛制再写绑定；存在多个修订时，准入它的每个赛制必须用 `definitionOverrides` 精确选版。
- `eligibility/policies.json` 和 `eligibility/facts.json` 分别保存正式政策与印刷事实。练习预组引用及有证据的额外印刷在各赛制的 `membership` 中维护。资格、规则就绪及[待核组合](check-format-eligibility.md#compile-memberships)分别判断。
- 改完后执行 `pnpm card-content refresh-lock --input content/source`，审查 `authoring.lock.json` 的 Git 差异，再运行下列构建检查。无需手算摘要、复制报错中的哈希或创建引用自己的旧提交链接。单文件示例也用同一命令，锁在源文件旁的 `<文件名>.lock.json`。只有显式刷新命令会写锁；它先验证运行包和预组，不会替你证明来源可靠或规则正确。

随仓[规则](../../content/source/cards)、[赛制](../../content/source/formats)与[预组](../../content/source/presets)生成多赛制统一包。当前标准 3 套、无畏太晶 CSV3C 2 套不变；另有[碧海暗影历史练习](#historic-df)的洛奇亚与汇流梦幻。不同历史环境保持独立。

```powershell
$package = "artifacts/packages/" + (Get-Content content/source/release.json | ConvertFrom-Json).version + ".json"
pnpm content:check
pnpm content:build
pnpm card-content check --input $package
foreach ($seed in 1, 42, 72, 2026) {
  pnpm card-content play --input $package --a lugia-vstar-historic --b fusion-mew-historic --seed $seed
  if ($LASTEXITCODE -ne 0) { throw "历史练习失败，种子 $seed" }
  pnpm card-content play --input $package --a gardevoir-csv3c --b lost-zone-box-csv3c --seed $seed
  if ($LASTEXITCODE -ne 0) { throw "试跑失败，种子 $seed" }
}
```

恰好两套预组时可以省略 `--a` 和 `--b`。种子为 0 到 4294967295 的整数，默认 42。命令检查包和构筑，按服务器的双边准入规则裁剪定义，运行两场模拟对局。回程保持引擎种子不变，双方卡组和各自的策略随机流一起换边。每场返回座位、回合、提交数、胜方、终局原因和重演结果。选中待核组合、500 次提交内未结束、不变量失败或重演不一致时以非零状态退出。换种子可覆盖不同的发牌与选择。

<a id="modes"></a>

## 启动应用

新建本地开发库时只应用 `0000_initial.sql` 和 `0001_content_packages.sql`。旧演练库与新迁移历史不兼容，请使用空库或新的 `PGLITE_DATA_DIR`。不设置数据库连接和数据目录时使用进程内临时库。需要跨进程保留对局时指定持久目录或独立 PostgreSQL 数据库。

```powershell
$env:OPD_CONTENT_PACKAGE = (Resolve-Path $package).Path
pnpm --filter @open-poke-dojo/server start
```

另开一个终端运行 `pnpm --filter @open-poke-dojo/web dev`。使用验证卡池时在未设置 `OPD_CONTENT_PACKAGE` 的终端运行 `pnpm --filter @open-poke-dojo/server dev`。两种方式均加载主应用，未指定内容时服务端拒绝启动。详见[旧局恢复机制](../explanation/stage-7-1-content-packages.md)。

## 导入 tcg.mik.moe 卡表

加载上面的标准包后，在「我的卡组」点「导入代码」，粘贴完整卡表并确认。每行从左读张数，从右读系列和收录编号，中间是允许含空格的卡名。空行及以 `#` 开头的注释会跳过。小程序卡组 ID 只作注释。以下片段可导入为草稿。

```text
# Created by: tcg.mik.moe
4 愿增猿 CSV8C 094
2 招式学习器 进化 CSV5C 119
9 基本恶能量 CSVE1C DAR
```

导入使用当前赛制的目录，按首次出现顺序合并重复印刷，最多 60 张。编号可省略前导零和分母。若同一编号有多个同规则印刷，选当前包中印刷 ID 最小的一个。卡名或编号不符时按行提示，整份卡表暂不导入。已核实的商品别名会优先解析为原印刷；只有当前赛制确实缺少该基本能量印刷时，才会回退到同名基本能量并显示替换提示。构筑合法性仍由服务器校验。

<a id="historic-df"></a>

## 碧海暗影历史练习

在「我的卡组」或「双边试牌」选「碧海暗影」。洛奇亚与汇流梦幻保留两份输入卡表的实际印刷与张数，双方共 47 个不同印刷，其中 36 个是新版包新增的卡图编号。卡图不在 Git 中；部署时按版本包生成的印刷清单补齐本地图片。无需覆盖旧包，旧局沿用开局快照。

本环境是[碧海暗影](https://www.pokemon.cn/tcg/product/15732.html)的 D/E/F 规则练习，允许使用卡表指定的后期同效果印刷，不宣称这些卡面能参加当年的线下赛事。[官方改规](https://www.pokemon.cn/tcg/other/17144.html)前道具仍属于物品，因此机器鹕可弃置讲究腰带，珠贝可将其作为物品检索；现行标准与 CSV3C 不适用此历史规则。卡表中的高级球、讲究腰带、裁判、博士的研究、老大的指令、宝可梦交替与朋友手册均有 D–F 时代的同效果见证印刷。

印刷编号、商品、卡名和成员依据[固定目录快照](https://github.com/duanxr/PTCG-CHS-Datasets/tree/5b507fb0ac457efb73f653095c63586ff7124581)与[仓内覆盖表](../specs/battle-rules/data/09-rule-coverage.json)核对；同编号同玩法不同闪面的输入未区分闪面，沿用最低精确印刷编号。基本超能量 12655 的目录主商品是 CSVH1C，同时在[共梦](https://www.pokemon.cn/tcg/product/15551.html)上下两组均有收录，故卡表的 `CSVE1C PSY` 直接识别为此印刷。`PSY` 是目录键，并非卡面上印有的收录序号。本地 12655 卡图使用目录代表图，左下为 PSY，并非共梦实体卡面左下的 CSVE1c 标识；玩法与商品映射不变。卡面、原始数据集和小程序分享码均不随本次更新分发。

## 离线查询历史环境目录（可选）

编制历史版本赛制时，可离线只读查询本地 WishLab `cards.sqlite3` 的发售时间线，获取标准化的 `eraId` 与建议赛制元数据（运行时不会访问源库）：

```powershell
pnpm card-content list-eras --source $cardsSqlite --era CSV3C
```

## 核对源资料

按[导入指南](verify-card-import.md)准备独立冻结副本和本地确认回执。将回执中的批次、摘要与资料目录传给检查命令。

```powershell
pnpm card-content inspect-source --store $store --confirmed-batch $batchId --manifest-sha256 $digest --prints "1,209,881"
```

核对 `yorenCode`、商品编号、收录编号、`availability`、校正和原槽成员。`slots[].cost` 是可确定的能量费用。缺失键仍保留在原槽，只有匹配已核准免能依据时才显示空数组。资料缺失先回到清洗层，原始资料只在本地使用。[单卡编制](author-card-rules.md)从可编制的印刷记录开始。

### 对练恶超梦与黑马

在卡组导入或双边试牌选择「九彩汇聚 · TAG TEAM 历史练习（含复刻）」。同一模拟交换两座位：

```sh
pnpm card-content play --input content/packages/cn-multi-7.3-d.json --a dark-mewtwo-historic --b shadow-rider-historic --seed 42
```

### 对练砰头小丑与 ADPZ

在卡组导入或双边试牌选择「剑盾早期 · 砰头小丑与 ADPZ 历史练习（含复刻）」。两份原表独立于九彩汇聚赛制；参见[日期、禁卡与印刷见证](../explanation/blacephalon-adpz.md)。

```sh
pnpm card-content play --input content/packages/cn-multi-7.3-d.json --a blacephalon-historic --b adpz-historic --seed 42
```
