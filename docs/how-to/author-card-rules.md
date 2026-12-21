---
owner: card-data
status: active
last_reviewed: 2026-12-21
---

# 单卡编制与两套卡组验收

第一批先定同一赛制的两份真实卡表，每份恰好 60 张。保留印刷编号、顺序和数量。取双方印刷编号的并集，按共用卡、各自的基础与进化线、其余专属卡依次实现。随仓[三张卡样本](../../tools/card-content/examples/starter.json)只演示格式与测试流程。

## 每张卡只写一份规则

1. 按[构建指南](build-card-content.md)用 `inspect-source` 从已确认批次核对印刷、勘误、原槽和清洗后的成员。资料缺失就回到[清洗管线](../explanation/card-data-pipeline.md)修复。按简体中文官方规则核对当期赛制和卡文，跨区依据注明适用范围。
2. 在 `cards/<gameplayId>.json` 写一个 `{ prints, definition }`。同规则异画共用定义。展示文字放在印刷记录，招式、特性、构筑限制、赋予效果与角色转换写在 [CardDefinition](../../packages/cards/src/package/definition.ts)。目录、构筑提示和开局校验直接读取这些事实。
3. 对照[规则编制实例](../specs/battle-rules/12-definition-examples.md)检查宣告条件、目标、费用、效果顺序和返回窗口。优先复用引擎已有的通用能力。若缺少能力，先为最小局面补失败测试，再在纯引擎中实现通用语义。卡号分支留在测试里。
4. 遇到会改变结算的待核交互，在 `decks.json` 的 `unresolvedCombinations` 写入最小的 `definitionId` 组合，附对应回归。仅该组合在双方并集中出现时拦截。整张卡未确定时可用单个 ID 隔离。裁定落实后用正反例替换拦截。

## 用行为验收

参考[费用、检索与终局测试](../../tools/card-content/test/engine.test.ts)，给新规则各写一个可用与不可用局面，核对状态、合法行动和可见结果。涉及等待、随机或延迟结算时，从中间状态恢复并核对同一输入的重演结果。涉及隐藏区时，对比有目标选零与无目标等局面，检查对手、观众和公开回放。详见[验证方法](../explanation/testing-and-verification.md)。

把两份卡表放进 `decks.json` 的 `presets`。按[构建、检查和对战](build-card-content.md)生成版本包，运行 `play`。两局交换座位后均须自然结束、逐步不变量通过、重演一致。再用主应用双边试牌，手动覆盖模拟器未选择的关键分支，刷新一次验证续局。模拟成功只能说明本次路径可走通。

同一个 Git PR 交付源定义、卡表、针对性测试和版本包，说明卡文依据与仍受限的组合。无需另交槽位复核表、审批记录或对局归档。完整裁定参考[卡牌内容规范](../specs/battle-rules/12-card-content.md)。
