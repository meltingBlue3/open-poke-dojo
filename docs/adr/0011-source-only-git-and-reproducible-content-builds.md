---
status: accepted
date: 2026-12-25
---

# 0011 · 仅将内容源入库并确定性构建产物

M2.2 决定将 [content/source/](../../content/source)（含 `authoring.lock.json`）作为正式卡牌内容唯一的 Git 入库真相源。评审与回退面向源文件和锁文件。保留 [content/packages/](../../content/packages) 中九个不超过 200 KiB 的冻结历史兼容测试夹具，禁止增删改动；由 [冻结包检查](../../scripts/check-frozen-content-packages.mjs)、`pnpm health:check` 及 CI 守护。新版与全卡池的编译 JSON 输出到 Git 忽略的 `artifacts/packages/`，发布流程由干净提交的 `content/source/` 现编现验。

将整包及其多版编译 JSON 提交 Git 虽然方便直接回退，但全卡池持续扩张会永久累积体积和重复内容。只入库源文件减少历史污染，但必须保证构建可复现：`authoring.lock.json` 固定输入，[canonicalBytes](../../packages/cards/src/package/codec.ts) 规范化输出，`pnpm content:check` 校验锁、重新确定性编译并审计。同一提交的输入据此可逐字节复现；构建流程见[构建与使用卡牌内容包](../how-to/build-card-content.md)。

旧局恢复不依赖运行时重编旧包。开局时已在 PostgreSQL 持久化冻结的可达规则定义与私有开局材料，恢复从该独立快照与操作日志确定性重放（见[开局与恢复](../explanation/stage-7-1-content-packages.md#开局与恢复)），引擎语义兼容仍需验证。
