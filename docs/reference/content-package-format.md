---
owner: card-data
status: active
last_reviewed: 2026-12-23
---

# 内容包 JSON 格式

编制示例见 [starter.json](../../tools/card-content/examples/starter.json)。[读取器与编译器](../../packages/cards/src/package/content.ts)共用严格的 [CardDefinition 字段校验](../../packages/cards/src/package/definition.ts)。[操作指南](../how-to/build-card-content.md)列出检查命令。

| 输入字段                 | 含义                                                                                                                                                                                                    |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`                | 唯一版本名，保留 `verification` 给开发卡池                                                                                                                                                              |
| `format`                 | 单赛制快捷字段（兼容旧包，如 `standard`）；当未提供 `formats` 时对包内全部印刷生效                                                                                                                      |
| `formats[]`              | 多赛制清单，可用 `toolsAreItems: true` 冻结前朱紫道具分类；每项含 `id`（`standard`、`expanded` 或 `era-*`）、`name` 及可选 `shortName`、`eraId`、`startsOn`、`legalMarks`（支持合并当前标准与历史环境） |
| `cards[]`                | 每条含 `definition`、至少一个 `prints[]`，以及可选 `formats[]`（默认继承全包赛制；单个印刷也可按需覆写自身 `formats[]`）                                                                                |
| `presets[]`              | 每套含 `id`、`name`、`accentHex`、`format` 和有序的 `cards: [{ printId, count }]`。允许暂时没有预组                                                                                                     |
| `unresolvedCombinations` | 每项是非空、无重复的 `definitionId` 数组，全部出现在双方卡表并集即拦截。单个 ID 可隔离一张卡                                                                                                            |

`prints[]` 中必须给出 `printId`，可附系列、商品别名 `productAliases`、编号、配色、卡面文字和可选 `formats[]`。卡面、起手资格和构筑提示由定义投影。同一张卡的招式、特性和赋予槽位共用一组唯一 ID。训练家卡的强制费用放在效果开头。编译和加载时检查效果的展开量，计入重复、分支、空序列和可能重投的硬币，每段效果上限为 4096。

编译器按印刷编号排序，保留效果、攻击、选项和卡表顺序。产物包含 `schemaVersion: 1` 和 `sha256`。摘要输入是移除 `sha256` 后的整个对象，包含版本号。使用 [UTF-8 规范 JSON](../../packages/cards/src/package/codec.ts)，对象键按 UTF-16 排序，拒绝重复键、非安全整数与多余字节。保留构建原字节，勿对产物执行格式化。
