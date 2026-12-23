---
owner: card-data
status: active
last_reviewed: 2026-12-23
---

# 构建与使用卡牌内容包

在仓库根目录运行 `pnpm install --frozen-lockfile` 和 `pnpm build`。以下命令使用 PowerShell。

## 构建、检查与回退

```powershell
pnpm card-content build --input tools/card-content/examples/starter.json --out content/packages/sample-1.json
pnpm card-content check --input content/packages/sample-1.json
pnpm card-content play --input content/packages/sample-1.json
```

样本只覆盖基础能量、伊布和高级球。重复构建相同字节可成功，已有路径内容不同时拒绝覆盖。修改规则或展示内容时使用新版本和新文件名。提交源文件、对应回归测试与构建结果，评审时核对 [JSON 格式](../reference/content-package-format.md) 和卡文。回退时让服务指向 Git 中上一份包并重启。

## 按卡编制与换边试跑

多人编制时也可把输入拆成目录。`decks.json` 保存[输入字段](../reference/content-package-format.md)中除 `cards` 外的所有内容。每个 `cards/*.json` 存放一项 `{ prints, definition }`。编译器自动收集文件，按印刷编号排序，无需列文件清单。两种输入用同一个编译器，内容相同时输出字节一致。

随仓[分卡源文件](../../content/source/cards)和[预组](../../content/source/decks.json)已合并为多赛制统一包，包含当前标准（多龙巴鲁托 ex、沙奈朵 ex、玛俐的长毛巨魔 ex）与历史环境 `era-csv3c`（无畏太晶 CSV3C：沙奈朵、Lost Zone Box）共 5 套预组，可直接试跑同赛制跨套换边对战（传入相同 `--a`/`--b` 可测镜像内战）。

```powershell
$package = "content/packages/cn-multi-7.3-a.json"
pnpm card-content build --input content/source --out $package
pnpm card-content check --input $package
foreach ($seed in 1, 42, 72, 2026) {
  pnpm card-content play --input $package --a gardevoir-csv3c --b lost-zone-box-csv3c --seed $seed
  if ($LASTEXITCODE -ne 0) { throw "试跑失败，种子 $seed" }
}
```

恰好两套预组时可以省略 `--a` 和 `--b`。种子为 0 到 4294967295 的整数，默认 42。命令检查包和构筑，按服务器的双边准入规则裁剪定义，运行两场模拟对局。回程保持引擎种子不变，双方卡组和各自的策略随机流一起换边。每场返回座位、回合、提交数、胜方、终局原因和重演结果。选中待核组合、500 次提交内未结束、不变量失败或重演不一致时以非零状态退出。换种子可覆盖不同的发牌与选择。

<a id="modes"></a>

## 启动应用

新建本地开发库时只应用 `0000_initial.sql` 和 `0001_content_packages.sql`。旧演练库与新迁移历史不兼容，请使用空库或新的 `PGLITE_DATA_DIR`。不设置数据库连接和数据目录时使用进程内临时库。需要跨进程保留对局时指定持久目录或独立 PostgreSQL 数据库。

```powershell
$env:OPD_CONTENT_PACKAGE = (Resolve-Path content/packages/cn-multi-7.3-a.json).Path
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

导入使用当前赛制的目录，按首次出现顺序合并重复印刷，最多 60 张。编号可省略前导零和分母。若同一编号有多个同规则印刷，选当前包中印刷 ID 最小的一个。卡名或编号不符时按行提示，整份卡表暂不导入。当前冻结来源缺少 CSVE1C；基本能量（如 `CSVE1C DAR` / `PSY` / `WAT` / `LIG`）会自动改用当前赛制下已核对的同名基本能量印刷并给出替换提示。构筑合法性仍由服务器校验。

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
