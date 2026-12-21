---
owner: card-data
status: active
last_reviewed: 2026-12-21
---

# 构建与使用卡牌内容包

在仓库根目录运行 `pnpm install --frozen-lockfile` 和 `pnpm build`。以下命令使用 PowerShell。

## 构建、检查与回退

```powershell
pnpm card-content build --input tools/card-content/examples/starter.json --out content/packages/sample-1.json
pnpm card-content check --input content/packages/sample-1.json
```

样本只覆盖基础能量、伊布和高级球。重复构建相同字节可成功，已有路径内容不同时拒绝覆盖。修改规则或展示内容时使用新版本和新文件名。提交源文件、对应回归测试与构建结果，评审时核对 [JSON 格式](../reference/content-package-format.md) 和卡文。回退时让服务指向 Git 中上一份包并重启。

<a id="modes"></a>

## 启动应用

新建本地开发库时只应用 `0000_initial.sql` 和 `0001_content_packages.sql`。旧演练库与新迁移历史不兼容，请使用空库或新的 `PGLITE_DATA_DIR`。不设置数据库连接和数据目录时使用进程内临时库。需要跨进程保留对局时指定持久目录或独立 PostgreSQL 数据库。

```powershell
$env:OPD_CONTENT_PACKAGE = (Resolve-Path content/packages/sample-1.json).Path
pnpm --filter @open-poke-dojo/server start
```

另开一个终端运行 `pnpm --filter @open-poke-dojo/web dev`。使用验证卡池时在未设置 `OPD_CONTENT_PACKAGE` 的终端运行 `pnpm --filter @open-poke-dojo/server dev`。两种方式均加载主应用，未指定内容时服务端拒绝启动。详见[旧局恢复机制](../explanation/stage-7-1-content-packages.md)。

## 核对源资料

按[导入指南](verify-card-import.md)准备独立冻结副本和本地确认回执。将回执中的批次、摘要与资料目录传给检查命令。

```powershell
pnpm card-content inspect-source --store $store --confirmed-batch $batchId --manifest-sha256 $digest --prints 1,209,881
```

检查 `availability`、缺失字段、校正、原槽和对应成员。资料缺失先回到清洗层，原始资料只在本地使用。[单卡编制](author-card-rules.md)从可编制的印刷记录开始。
