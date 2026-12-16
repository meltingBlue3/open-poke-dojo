# 03 · 特性（Abilities）专题

> 卡牌对战系统 · 规则数据专题 03　|　数据源：`server/data/cards.sqlite3` → `cards` 表（21,696 行，一行 = 一个卡牌印刷版本）
> 分析：Python 3 `sqlite3` 只读查询（`file:...?mode=ro`），未修改数据库。全量 JSON：`data/03-abilities.json`。

**边界先说清（别把招式当特性）**：`detail_json.cardFeatureItemList` 是**特性**（客户端 `client/src/pages/CardDetail.tsx:125` 的 kicker 就写「特性」，`server/src/lib/cardDetail.ts:165` 的 `features: parseFeatures(raw?.cardFeatureItemList)`）；`detail_json.abilityItemList` 是**招式**（`CardDetail.tsx:131-148` 的 `d.attacks` 区块，`cardDetail.ts:166` `attacks: parseAttacks(raw?.abilityItemList)`），**不是特性，本专题一律不统计它**（16,544 张 / 25,835 条，只列此边界说明）。`detail_json.skills` 是另一个独立的 VSTAR 力量家族，见第 4 节。

## 1. 核心盘点

| 指标 | 值 | 依据 |
|---|---:|---|
| `cards` 总行数（卡牌印刷版本） | 21,696 | Q01 |
| 有 `cardFeatureItemList` 的印刷版本数 | **3,598** | Q02；占 21,696 的 **16.58%** |
| `cardFeatureItemList` 条目总数 | **3,606** | Q03；平均 1.0022 条/有特性卡 |
| 去重 `featureName` 数 | **946** | Q04 |
| 去重 `featureDesc` 数 | **889** | Q05 |
| 去重 `(featureName, featureDesc)` 对 | **993** | Q06 |
| 有多个特性的卡 | **4** | Q07/Q08（3 条×4 张，其余 3,594 个有特性卡各 1 条） |
| 每卡特性数最大值 | 3 | Q07（0 条:18,098；1 条:3,594；3 条:4） |
| 空 featureName / 空 featureDesc | **0 / 0** | Q09 及 `quality` |

> 一句话：21,696 个印刷版本里 **3,598 张（16.58%）有特性**，共 **3,606 条**；去重后 **946 个特性名、889 段描述、993 个名+述对**。

### 1.1 有多个特性的卡（全部 4 张）

| id | name | 特性数 | featureName（数组顺序） |
|---|---|---:|---|
| 7566 | 甲贺忍蛙V-UNION | 3 | 忍之身躯、解毒术、足步探索 |
| 7567 | 甲贺忍蛙V-UNION | 3 | 忍之身躯、解毒术、足步探索 |
| 7568 | 甲贺忍蛙V-UNION | 3 | 忍之身躯、解毒术、足步探索 |
| 7569 | 甲贺忍蛙V-UNION | 3 | 忍之身躯、解毒术、足步探索 |

4 张是同一卡名「甲贺忍蛙V-UNION」的 4 个印刷版本，3 条特性内容完全相同（忍之身躯 / 解毒术 / 足步探索）。除此以外没有 2 条特性的卡。

### 1.2 质量问题（逐项）

| 检查项 | 结果 |
|---|---|
| `cardFeatureItemList` 元素形态 | 3,606/3,606 全是 dict，全部恰好 2 个键 `featureName`, `featureDesc`；非 dict 0，多键 0 |
| featureName：缺失键 / null / 空白 / 非字符串 | 0 / 0 / 0 / 0 |
| featureDesc：缺失键 / null / 空白 / 非字符串 | 0 / 0 / 0 / 0 |
| 长度范围 | featureName 2–11 字；featureDesc 14–115 字（均值 53.51） |
| 前后空白 / 连续空格 / 零宽字符 | 0 / 0 / 0 |
| 含换行 | 23 条（10 个去重对）：19 条字面 `\n` + 4 条真换行 |
| 完全重复 | 3,606 条只落在 993 个完全相同的 (`featureName`,`featureDesc`) 对；871 对重复(≥2)覆盖 3,484 条（96.62%），最高重复 32 次：`祭典乐舞`；同卡内重复 0 |
| 同名不同描述冲突 | **41 个名 / 348 条**（见 §2.1） |
| 同描述不同名冲突 | **65 段描述 / 606 条**（见 §2.1） |
| 两类冲突并集 | 848 条（23.52%），同时属两类 106 条 |
| 空白归一后 | 去重 featureName 仍 946、featureDesc 884（少 5）、去重对 988（少 5）——冲突绝大多数不是空白差异 |

**结论：没有空名/空描述、缺失、非字符串。真正的质量问题是重复和冲突**（下表、JSON 全量 `conflicts`）。

## 2. 全量特性目录（去重，993 条）

全量在 `data/03-abilities.json` → `catalog`（**993 个对象**，按 `printVersionCount` 降序再按名、述排序）。字段：`featureName`、`featureDesc`、`printVersionCount`（出现次数 = 含该精确对的印刷版本 id 数，已核对无同卡重复）、`representativeCardId`、`representativeCardName`（代表卡 = 该对中最小 id 的印刷版本）。

前 20 条预览：

| # | featureName | printVersionCount | 代表卡 id / 名 |
|---:|---|---:|---|
| 1 | 祭典乐舞 | 32 | 17401 裹蜜虫 |
| 2 | 反击 | 19 | 4256 象征鸟 |
| 3 | 瞬步 | 18 | 8257 水君V |
| 4 | 亢奋脑力 | 17 | 17471 愿增猿 |
| 5 | 湿气 | 15 | 19994 可达鸭 |
| 6 | 亢奋力量 | 14 | 17497 够赞狗 |
| 7 | 亢奋费洛蒙 | 14 | 17472 吉雉鸡 |
| 8 | 冻结帷幕 | 14 | 16225 雪妖女 |
| 9 | 揽客 | 14 | 17537 米立龙 |
| 10 | 暗夜振翼 | 14 | 16275 振翼发 |
| 11 | 洛托引擎 | 14 | 121 加热洛托姆 |
| 12 | 神秘守护 | 14 | 13225 谜拟丘 |
| 13 | 藏隐 | 14 | 18589 斯魔茶 |
| 14 | 准备工作 | 13 | 17436 好胜毛蟹 |
| 15 | 深潜回忆 | 13 | 16284 古空棘鱼 |
| 16 | 空腹冲刺 | 13 | 13249 莫鲁贝可 |
| 17 | 精炼 | 13 | 10925 沙奈朵 |
| 18 | 过量放电 | 13 | 18381 三合一磁怪 |
| 19 | 以太感知 | 12 | 14711 天然鸟 |
| 20 | 充能 | 12 | 19970 火箭队的操陷蛛 |

重复次数分布：出现 1 次 122 对；≥2 次 871 对（3,484 条，96.62%）；最高 32 次 `祭典乐舞`（代表卡 17401 裹蜜虫）。完整分布见 JSON `quality.duplicates`。

### 2.1 冲突清单（必须按 name+desc 成对看，不能按名字合并）

**同名不同描述（sameNameDifferentDesc）：41 组 / 348 条。** 前 15 组：

| featureName | 变体数 | 总条数 | 各变体 printVersionCount |
|---|---:|---:|---|
| 反击 | 2 | 21 | 19/2 |
| 坚硬甲壳 | 2 | 20 | 8/12 |
| 神秘守护 | 2 | 17 | 3/14 |
| 咒怨炸弹 | 2 | 16 | 8/8 |
| 坚硬身躯 | 2 | 15 | 7/8 |
| 电气发电机 | 2 | 15 | 4/11 |
| 充能 | 2 | 14 | 2/12 |
| 双重属性 | 4 | 14 | 1/2/8/3 |
| 急步 | 2 | 13 | 10/3 |
| 交易 | 3 | 12 | 4/5/3 |
| 毒刺 | 3 | 12 | 4/6/2 |
| 旺盛斗气 | 2 | 10 | 4/6 |
| 适应进化 | 2 | 10 | 4/6 |
| 再构筑 | 2 | 9 | 3/6 |
| 结实 | 3 | 9 | 3/2/4 |

全部 41 个冲突名：反击、坚硬甲壳、神秘守护、咒怨炸弹、坚硬身躯、电气发电机、充能、双重属性、急步、交易、毒刺、旺盛斗气、适应进化、再构筑、结实、刺激进化、抢先进化、梦中赠礼、飞散炸弹、反击针刺、毅力、不屈之盾、威吓之牙、摘花、暗度陈仓、暗影移行、初始化、加强毒性、哼唱治愈、大晴天、威吓长嚎、爆炸头防守、绿叶之息、冻结水流、叶之襁褓、太阳启示、掠空寻踪、磁力回路、许愿星、诱饵玩偶、伤害。

**同描述不同名（sameDescDifferentName）：65 组 / 606 条。** 前 15 组（描述截 80 字）：

| featureDesc | 名数 | 总条数 | featureName |
|---|---:|---:|---|
| 这只宝可梦所受到的招式的伤害「-30」。 | 18 | 78 | 健壮之躯, 叶之襁褓, 坚硬甲壳, 坚硬膜, 坚硬身躯, 密林之躯, 战斗盔甲, 柔软羊毛, 沙之防壁, 沙囊, 泥巴膜, 爆炸头防守, 特厚冰, 甲壳铠甲, 硬壳盔甲, 装甲, 超大尺寸, 青铜之躯 |
| 当这只宝可梦，在战斗场上受到对手宝可梦的招式的伤害时，将3个伤害指示物放置于使用了招式的宝可梦身上。 | 5 | 33 | 反击, 反击针刺, 尖刺防守, 粗糙皮肤, 自动还击 |
| 只要这只宝可梦，处于备战区，就不会受到招式的伤害。 | 5 | 24 | 下潜, 毫不在意, 水隐, 瑜伽防守, 雪藏 |
| 这只宝可梦，不受到对手「宝可梦【ex】・【V】」的招式的伤害。 | 2 | 24 | 神秘之盾, 神秘守护 |
| 这只宝可梦所受到的招式的伤害「-20」。 | 5 | 23 | 刚强之盾, 坚硬甲壳, 坚硬身躯, 毛皮大衣, 爆炸头防守 |
| 这只宝可梦，不会受到对手宝可梦所使用招式的效果影响。 | 6 | 23 | 光子屏障, 始源法则, 守护鳞片, 无畏脂肪, 活泼果实, 纯朴 |
| 当这只宝可梦受到招式的伤害时，自己抛掷1次硬币。如果为正面，则这只宝可梦不受到该伤害。 | 2 | 21 | 变隐高手, 轻飘躲避 |
| 在自己的回合可以使用1次。从牌库上方抽取卡牌，直到自己的手牌变为3张为止。 | 2 | 15 | 再起动, 号令 |
| 在自己的回合可以使用1次。将自己的战斗宝可梦与备战宝可梦互换。 | 2 | 15 | 暗夜之门, 究极之路 |
| 如果这只宝可梦身上没有附着任何能量的话，则这只宝可梦【撤退】所需能量，全部消除。 | 2 | 15 | 空腹冲刺, 自由飞行 |
| 只要这只宝可梦在场上，自己所有已经进化的宝可梦，可以使用其所有进化前拥有的招式。[需要满足使用招式所需能量。] | 2 | 14 | 时间回溯, 深潜回忆 |
| 只要这只宝可梦在战斗场上，对手的战斗宝可梦，无法撤退。 | 4 | 11 | 原始触手, 咒缚漩涡, 挡道, 沙之迷宫 |
| 当这只宝可梦的HP为全满的状态下，这只宝可梦受到招式的伤害而【昏厥】时，这只宝可梦不会【昏厥】，而是以剩余HP为「10」的状态留在场上。 | 2 | 11 | 结实, 顽强之心 |
| 在自己的回合可以使用1次。从牌库上方抽取卡牌，直到自己的手牌变为5张为止。 | 2 | 10 | 勤奋门牙, 磁碟重载 |
| 在自己的回合，当将这张卡牌从手牌使出放于备战区时，可使用1次。将场上的竞技场放于弃牌区。 | 2 | 10 | 南瓜洞穴, 埋入雪中 |

典型冲突：`反击` 的 2 个描述只差「3 个/4 个伤害指示物」（19/2 条）；`坚硬甲壳` 的 `-30` 与 `-20`（12/8 条）；`坚硬身躯` 同理；`双重属性` 有 4 种属性组合。也有纯格式差异（`暗影移行` 的 `\n` 与真换行）。**完整 41 组与 65 组的所有变体、代表卡、出现次数在 JSON `conflicts` 的 `groups` 数组里**，不可只靠名字去重。

## 3. 启发式效果分类（非官方，关键词）

> **非官方声明**：本节只是按 `featureDesc` 的正则关键词粗筛的**多标签启发式**，不是官方分类，不做语义理解，会误判漏判。类别可重叠、数量不可相加。**只作主题索引，不是规则判定。** 精确正则、阈值与 examples 在 JSON `heuristicClassification`。

统计口径：`entryCount` 对 3,606 条印刷版本条目（重复计）；`pairCount` 对 993 个去重 (featureName, featureDesc) 对；`cardCount` 按卡 id 去重。

| 类别 | 条目数 | 去重对数 | 例子（featureName，代表卡） | 正则 |
|---|---:|---:|---|---|
| 增伤 | 138 | 40 | 亢奋力量（17497 够赞狗） | `伤害[^。]{0,12}[+＋]` |
| 减伤/耐久 | 655 | 175 | 亢奋力量（17497 够赞狗） | `伤害[^。]{0,12}[-−－]\|不受\|不会受到\|HP[^。]{0,6}[+＋]\|不会【昏厥】\|不会昏厥\|不会陷入` |
| 抽牌/检索 | 727 | 179 | 瞬步（8257 水君V） | `抽取\|加入手牌\|查看[^。]{0,8}牌库\|牌库上方` |
| 能量加速 | 768 | 196 | 亢奋脑力（17471 愿增猿） | `附着` |
| 状态异常 | 188 | 63 | 安抚之光（17395 灯罩夜菇） | `中毒\|麻痹\|睡眠\|灼伤\|混乱` |
| 回复 | 128 | 44 | 轻柔治愈（16189 风妖精） | `回复` |
| 换位 | 169 | 46 | 强力吹风机（15629 铁包袱） | `互换` |
| 回合限制 | 71 | 15 | 突进进化（18723 伊布） | `最初\|刚被放出\|刚出场` |
| PS（每回合一次） | 1685 | 456 | 瞬步（8257 水君V） | `在自己的回合.{0,20}可以使用1次\|可使用1次` |

9 个主类并集：2841 条（78.79%）、781 对（78.65%）；未命中 765 条 / 212 对。**多标签重叠，不能把各行数字相加。**

补充主题类（同样非官方，可选引用）：

| 类别 | 条目数 | 去重对数 | 例子 |
|---|---:|---:|---|
| 特性消除/压制 | 94 | 16 | 湿气（19994 可达鸭） |
| 掷硬币 | 148 | 46 | 亢奋费洛蒙（17472 吉雉鸡） |
| 撤退费用 | 138 | 47 | 空腹冲刺（13249 莫鲁贝可） |
| 伤害指示物 | 397 | 101 | 反击（4256 象征鸟） |
| 进化相关 | 431 | 120 | 深潜回忆（16284 古空棘鱼） |
| 奖赏卡 | 88 | 26 | 老练招式（17549 月月熊 赫月ex） |
| 弃牌区相关 | 635 | 169 | 洛托引擎（121 加热洛托姆） |

读法提醒：`能量加速` 只用「附着」粗筛，含「身上附着了能量」的条件句（会偏大）；`状态异常` 含「不会陷入…」的免疫向文本；`PS（每回合一次）` 是「在自己的回合…可以使用1次/可使用1次」的同句粗筛（1,685 条=46.7%），并非官方用语。

## 4. 特殊特性家族 与 featureFlag

### 4.1 VSTAR 力量：`detail_json.skills`，与 `cardFeatureItemList` 分开

`skills` 只出现在 96 张卡（1,122 行有该键，其中 96 行非空、每卡恰好 1 条）；`related` 全部=`vstar`，`type` 只有两种。**VSTAR 力量 96 条 = 特性型 47 条 + 招式型 49 条。**

| type | 条目数 | 卡数 | 去重 name | 去重 desc | 去重 pair |
|---|---:|---:|---:|---:|---:|
| feature（「特性」型） | 47 | 47 | 17 | 21 | 21 |
| ability（「招式」型） | 49 | 49 | 19 | 23 | 23 |

- **type=feature 47 条 / 47 卡**（即 VSTAR 力量里的「特性」型，属第 4 节，不在 cardFeatureItemList 的 3,606 条里）；`type=ability` 49 条 / 49 卡是 VSTAR 力量里的「招式」型，别混入。
- 在 96 张卡之外没有别的 skills：`skills` 总条目 96、总卡 96（每卡 1 条）。`related` 只有 vstar，无其他取值。与 `cardFeatureItemList` **0 张卡重叠**（互斥；可相加 3,606+47=3,653 条 / 3,598+47=3,645 卡）。
- type=feature 有 3 个同名不同描述：`星耀诞生`（3 变体）、`星耀空扉`（2）、`残月星耀`（2）。`skills` 不在 `CardDetailFields` 的返回里（`cardDetail.ts` 的 normalize 不输出 skills），只是 `detail_json` 的独立原始字段。
- 96 条 skills desc 都有「对战中，己方的VSTAR力量只能使用1次」的尾注（其中 1 条带空格排版，文字一致）。这只是 VSTAR 力量每次对战 1 次的限制，不是 1 副卡组限制。

### 4.2 「1副卡组限制」：有，但在 `ruleText`，不是特性

搜 `detail_json` 的「1副卡组」共 **49 张卡**，全部在 `ruleText` 字段；`cardFeatureItemList.featureDesc` 中 **0 条**（`featureName` 里也没有）。不是一个特性家族。3 句原文及卡数：

- `在1副卡组中只能放入1张同名的◇（棱镜之星）卡。这张卡牌不会被放入弃牌区，而会被放入放逐区。` —— 27 张
- `1副卡组中只能放入1张光辉宝可梦卡。` —— 21 张
- `1副卡组中只能放入最多1张「闪耀时拉比」。` —— 1 张

49 = ◇棱镜之星 27 + 光辉 21 + 闪耀时拉比 1。**别把它算进特性**：要做规则引擎，读 `ruleText`，不要挂 `features`。

### 4.3 `featureFlag` 取值分布

| 取值 | 行数 | 占 21,696 |
|---|---:|---:|
| `1` | 3,598 | 16.58% |
| `2` | 12,987 | 59.86% |
| `0` | 487 | 2.24% |
| 缺失（键不存在） | 4,624 | 21.31% |
| **合计** | **21,696** | **100%** |

- 有该键 **17,072** 行（78.69%）；`featureFlag` 是字符串，无真正 null。
- **`featureFlag='1'` 恰好 = 有 `cardFeatureItemList` 的 3,598 张，双向 100% 一致**：both=3,598，`flag1NoList`=0，`listNoFlag1`=0（Q11）。`2`/`0`/缺失都 0 条有特性列表。
- 上游 API 文档只在示例中出现 `featureFlag:"1"`，没有定义 `0`/`2` 的语义——**不要推断**。`server/src/lib/cardCatalog.ts` 的 GAMEPLAY_FIELDS 不含 featureFlag，测试把它当 non-gameplay 元数据。

### 4.4 家族结论

- 全库没有名为「特殊特性」的字段或字样（detail_json 搜 `特殊特性` = 0 行）；可算「特殊特性家族」的只有：**普通特性 = cardFeatureItemList（3,598 卡 / 3,606 条）** 与 **VSTAR 力量特性型 = skills type=feature（47 条 / 47 卡）**；两者不重叠。
- **1副卡组限制** 存在（49 卡）但只在 ruleText，不是特性。`featureFlag` 只是「1=有特性列表」的标记（见 4.3）。

## 5. SQL 复算依据

全部为 Python 3 `sqlite3` 只读查询，一条条可复跑。结果跟在 SQL 后（`→`）。完整 20 条也存 JSON `sqlEvidence`。

```sql
-- Q01｜总行数（卡牌印刷版本）  → 21696
SELECT COUNT(*) FROM cards;

-- Q02｜有 cardFeatureItemList 的印刷版本数  → 3598
SELECT COUNT(*) FROM cards WHERE COALESCE(json_array_length(detail_json, '$.cardFeatureItemList'), 0) > 0;

-- Q03｜cardFeatureItemList 条目总数  → 3606
SELECT SUM(json_array_length(detail_json, '$.cardFeatureItemList')) FROM cards;

-- Q04｜去重 featureName 数  → 946
SELECT COUNT(DISTINCT json_extract(j.value, '$.featureName')) FROM cards c, json_each(c.detail_json, '$.cardFeatureItemList') j;

-- Q05｜去重 featureDesc 数  → 889
SELECT COUNT(DISTINCT json_extract(j.value, '$.featureDesc')) FROM cards c, json_each(c.detail_json, '$.cardFeatureItemList') j;

-- Q06｜去重 (featureName, featureDesc) 对数  → 993
SELECT COUNT(*) FROM (SELECT DISTINCT json_extract(j.value, '$.featureName') n, json_extract(j.value, '$.featureDesc') d FROM cards c, json_each(c.detail_json, '$.cardFeatureItemList') j);

-- Q07｜每卡特性数分布  → 0→18098, 1→3594, 3→4
SELECT json_array_length(detail_json, '$.cardFeatureItemList') len, COUNT(*) n FROM cards GROUP BY 1 ORDER BY 1;

-- Q08｜多特性卡（全部 4 张）  → 7566 甲贺忍蛙V-UNION 3; 7567 甲贺忍蛙V-UNION 3; 7568 甲贺忍蛙V-UNION 3; 7569 甲贺忍蛙V-UNION 3
SELECT id, name, json_array_length(detail_json, '$.cardFeatureItemList') n FROM cards WHERE json_array_length(detail_json, '$.cardFeatureItemList') > 1 ORDER BY id;

-- Q09｜featureName 空白条目数  → 0
SELECT COUNT(*) FROM cards c, json_each(c.detail_json, '$.cardFeatureItemList') j WHERE TRIM(COALESCE(json_extract(j.value, '$.featureName'), '')) = '';

-- Q10｜featureFlag 取值分布  → 2→12987, <missing>→4624, 1→3598, 0→487
SELECT COALESCE(json_extract(detail_json, '$.featureFlag'), '<missing>') v, COUNT(*) n FROM cards GROUP BY 1 ORDER BY 2 DESC;

-- Q11｜featureFlag='1' 与 cardFeatureItemList 非空不一致行数  → 0
SELECT COUNT(*) FROM cards WHERE (json_extract(detail_json, '$.featureFlag') = '1') <> (COALESCE(json_array_length(detail_json, '$.cardFeatureItemList'), 0) > 0);

-- Q12｜skills 的 related×type 分布  → vstar/ability→49条49卡; vstar/feature→47条47卡
SELECT json_extract(j.value, '$.related') rel, json_extract(j.value, '$.type') typ, COUNT(*) n, COUNT(DISTINCT c.id) cards FROM cards c, json_each(c.detail_json, '$.skills') j GROUP BY 1,2 ORDER BY 1,2;

-- Q13｜有非空 skills 的卡  → 96
SELECT COUNT(*) FROM cards WHERE json_array_length(detail_json, '$.skills') > 0;

-- Q14｜ruleText 含 1副卡组 的卡  → 49
SELECT COUNT(*) FROM cards WHERE detail_json LIKE '%1副卡组%';

-- Q15｜featureDesc 含 1副卡组 的条目  → 0
SELECT COUNT(*) FROM cards c, json_each(c.detail_json, '$.cardFeatureItemList') j WHERE json_extract(j.value, '$.featureDesc') LIKE '%1副卡组%';

-- Q16｜同名不同描述冲突组  → 41
WITH e AS (SELECT json_extract(j.value,'$.featureName') n, json_extract(j.value,'$.featureDesc') d FROM cards c, json_each(c.detail_json,'$.cardFeatureItemList') j), x AS (SELECT n, COUNT(DISTINCT d) c FROM e GROUP BY n) SELECT COUNT(*) FROM x WHERE c>1;

-- Q17｜同描述不同名冲突组  → 65
WITH e AS (SELECT json_extract(j.value,'$.featureName') n, json_extract(j.value,'$.featureDesc') d FROM cards c, json_each(c.detail_json,'$.cardFeatureItemList') j), x AS (SELECT d, COUNT(DISTINCT n) c FROM e GROUP BY d) SELECT COUNT(*) FROM x WHERE c>1;

-- Q18｜重复 (featureName,featureDesc) 对组数  → 871
SELECT COUNT(*) FROM (SELECT json_extract(j.value,'$.featureName') n, json_extract(j.value,'$.featureDesc') d, COUNT(*) c FROM cards c, json_each(c.detail_json,'$.cardFeatureItemList') j GROUP BY 1,2 HAVING c>1);

-- Q19｜边界：abilityItemList（招式）卡数、条目数（不是特性）  → 16544 张 / 25835 条
SELECT COUNT(*), COALESCE(SUM(json_array_length(detail_json,'$.abilityItemList')),0) FROM cards WHERE COALESCE(json_array_length(detail_json,'$.abilityItemList'),0)>0;

-- Q20｜skills 非空卡数、有 skills 键但为空的卡数  → 96（有键 1122 → 空 1026）
SELECT COUNT(*) FROM cards WHERE json_array_length(detail_json,'$.skills')>0;

```

补充口径：
- Q02 的 `json_array_length(...,'$.cardFeatureItemList')` 对 NULL 结果用 `COALESCE(...,0)`；Q03 用 SUM 即可（无 NULL 问题）。
- Q04–Q06 用 `json_each(c.detail_json, '$.cardFeatureItemList') j` 展开，`json_extract(j.value, '$.featureName')`（或 `$.featureDesc`）取字段。
- 冲突 SQL 的 `COUNT(DISTINCT ...)` 是原始精确文本，不先做空白归一；归一后数字见 §1.2。

---

**JSON 结构速查**：`meta` / `terminology` / `summary` / `quality` / `featureFlag` / `conflicts.sameNameDifferentDesc.groups[]` / `conflicts.sameDescDifferentName.groups[]` / `catalog[993]` / `heuristicClassification.mainCategories[]` / `specialFamilies` / `sqlEvidence[20]`。

