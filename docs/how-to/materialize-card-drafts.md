---
owner: card-data
status: active
last_reviewed: 2026-12-25
---

# 从待审配方生成分卡草稿

先按[单卡编制](author-card-rules.md)运行只读配方报告。下面只处理已确认批次中的普通基本能量，以及整张卡均能用支持的招式模板解释的基础宝可梦。报告说 `candidate` 只是允许开始编制；资格、实现复核、卡池、构筑和运行时均不变。

## 给印刷指定规则身份

在仓库外创建 `mapping.json`。把以下两个占位值替换为同一份确认回执的数据；示例中的规则 ID 由编制者选择，仅供演示。不要从卡名、`yorenCode` 或矩阵成员自动推断 Gameplay Card ID、Card Definition ID 或招式 ID。

```json
{
  "confirmedBatchId": "替换为回执中的 batchId",
  "manifestSha256": "替换为回执中的 manifestSha256",
  "cards": [
    {
      "printId": 1,
      "gameplayId": "demo.grass",
      "definitionId": "demo.grass.v1",
      "attacks": []
    },
    {
      "printId": 209,
      "gameplayId": "demo.eevee",
      "definitionId": "demo.eevee.v1",
      "attacks": [{ "sourceSlot": "209:D:1", "id": "demo.bite" }]
    }
  ]
}
```

复核者须解释为何要复用或新建玩法身份。映射只允许准确的所选印刷和招式槽；一批中每个 Gameplay Card ID、Card Definition ID 仅编制一次。相同身份的多印刷，分别生成后再核对是否同一修订。已在当前仓库登记的印刷不能换绑玩法 ID；已登记的修订不能用同一个 ID 偷换内容。

## 生成并检查

运行目录为仓库根，`$SCRATCH` 是仓库、其他 Git 工作区和来源资料目录之外的已有目录。`run-01` 必须尚不存在。

```sh
pnpm build
pnpm --silent card-recipes --store "$STORE" --confirmed-batch "$BATCH" --manifest-sha256 "$DIGEST" --ids 1,209 --map "$SCRATCH/mapping.json" --draft-dir "$SCRATCH/run-01"
node --test "$SCRATCH/run-01/cases.test.mjs"
```

- `print-<ID>.draft.json` 是通过现有 v2 模式检查的分卡草稿：`prints` 与 `revisions`。只投影类别、短名、参数与印刷索引，不复制卡图或整段源记录。
- `review.json` 最后生成，列出来源批次、材料和回执摘要、复核矩阵摘要、映射文件字节摘要、每张草稿的规范化 JSON SHA-256、字段路径、槽成员、每个实际采用的 L 编号／修订及参数、采纳的校正和正反测试例。没有此文件视为输出未完成，换新目录重跑。
- `cases.test.mjs` 执行隔离的费用匹配和无修正伤害测试，不依赖外网。基本能量例如：一张草能可付一草，不可付两草或一火；招式例如：付足能量时输出固定伤害，少一个不能使用。对含 L07、L14、L21 的草稿，命令另写 `effect-cases.mjs`；同一测试入口以草稿作为真实引擎对局双方的测试材料，检查费用不足时不能宣告、付足后产生的伤害、状态或卡牌去向。它只验证这组隔离场景，不证明跨卡交互、历史勘误或赛制资格。
- 任一入选印刷需复核、身份歧义或与注册内容冲突时，先修映射或缩小选集。模板不会替你落库、覆写旧目录或修改复核记录。完成人工对照和[行为验收](author-card-rules.md)后，才按常规 PR 编制／评审分卡。

## 什么校正不用重复核对

`display_only` 展示提示不阻断候选。基本宝可梦缺撤退费用时，只复用固定批次中已核准、成功采纳且与清洗后事实一致的单条整数撤退值；上游已给出相同值也可复用。旧缺失 finding 必须已被这条校正解决。缺身份、缺槽、未识别收益字段、不受支持的招式或能力、勘误冲突、改动费用或条件、弱点 `+20` 等仍不得生成可用的部分定义。这里只验证模板样例；完整资料覆盖率和实际可玩数量请分别统计。
