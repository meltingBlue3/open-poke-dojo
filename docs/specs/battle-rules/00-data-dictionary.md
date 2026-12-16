# 卡牌数据字典（cards.sqlite3）

数据快照：`server/data/cards.sqlite3`（SQLite，约 49 MB；2026-12-08 最后写入）。
本目录所有分析都是**只读查询**，未修改数据库。

## 1. 总览

| 项 | 值 |
|---|---:|
| `cards` 行数（卡牌印刷版本） | 21,696 |
| 去重 `name` | 2,736 |
| 去重 `commodity_code` | 231 |
| 去重 `yoren_code` | 2,729 |
| 宝可梦 / 训练家 / 能量 | 16,544 / 4,585 / 567 |

> 语义：`cards` 的一行是「卡牌印刷版本（Card Print）」，不是「构筑卡牌（Gameplay Card）」。同名同规则的不同版本会各占一行；判断构筑卡牌要按对战规则内容归并（见 `server/src/lib/cardCatalog.ts`）。

## 2. `cards` 表列

| 列 | 类型 | 说明 |
|---|---|---:|
| `id` | INTEGER PK | 卡牌 ID，也是 `/api/cards/:id` 的 id 和卡图文件名 |
| `name` | TEXT | 卡名（= detail_json.cardName） |
| `yoren_code` | TEXT | 官方编号（如 `P005`、`Y2`） |
| `card_type` | TEXT | `"1"` 宝可梦 / `"2"` 训练家 / `"3"` 能量（与 detail_json.cardType 一致） |
| `commodity_code` | TEXT | 所属商品/系列代码（如 `CSM1aC`） |
| `image_url` | TEXT | 上游 OSS 卡图 URL |
| `cdn_image_url` | TEXT | CDN 卡图 URL |
| `local_image_path` | TEXT | 本地卡图相对路径（如 `data\images\1.png`） |
| `list_json` | TEXT (JSON) | 列表接口原始 JSON（摘要，见 §3） |
| `detail_json` | TEXT (JSON) | 详情接口原始 JSON（完整字段，见 §4） |
| `updated_at` | TEXT | 同步时间戳 |

全部列 21,696 行均非空（`local_image_path` 有少数绝对路径，属数据问题）。

### 同库其他表

- `commodity_products`（52 行）：`id, parent_id, commodity_code, series, name, sales_date, environment_override, image_url, code_pic_url, description, link_type, raw_json, updated_at`。商品/系列名、发售日、简介。用 `commodity_code` 关联 `cards.commodity_code`。
- `commodity_parents`（48 行）：`id, name, goods_type, image_url, code_pic_url, link_type, raw_json, updated_at`。商品父项。
- 内部表：`crawl_state`、`schema_migrations`、`sync_data_revision`（非卡牌内容）。

## 3. `list_json`（列表摘要）

覆盖 21,696 行全部有。字段：

| 字段 | 说明 |
|---|---|
| `id` | 卡牌 ID |
| `name` | 卡名 |
| `yorenCode` | 官方编号 |
| `imgUrl` / `cdnImgUrl` | 卡图 URL |
| `cardType` | `1`/`2`/`3` |
| `commodityCode` | 商品代码 |
| `nameSamePokemonId` | 同名宝可梦 ID（21,655 行有） |
| `pokemonType` | 宝可梦类型码（2,689 行有，多值用 `|`） |
| `specialCard` | 特殊卡标记码（1,417 行有，多值用 `,`） |
| `energyType` | 能量分类码（567 行有，只在能量卡） |

## 4. `detail_json` 字段（21,696 行全部有 detail_json）

以「非空出现次数 / 21,696」列覆盖（`null`、空串、`[]` 视为空；`"none"` 是上游的「无」哨兵）。

### 4.1 基础与收藏

| 字段 | 非空 | 说明 / 示例 |
|---|---:|---|
| `id` | 21,696 | 卡牌 ID |
| `cardName` | 21,696 | `火恐龙` |
| `cardType` / `cardTypeText` | 21,696 | `"1"` / `宝可梦`；`"2"`/`训练家`；`"3"`/`能量` |
| `yorenCode` | 21,696 | `P005` |
| `collectionNumber` | 21,696 | 收藏编号，如 `003/151` |
| `commodityCode` | 21,696 | 商品/系列代码 |
| `commodityCodeImgUrl` | 21,696 | 系列 logo URL |
| `commodityList` | 21,696 | `[{commodityName, commodityCode}]`，收录该卡的所有商品 |
| `rarity` / `rarityText` | 21,696 | 稀有度代码/文本（U、SR、SAR、ACE、无标记…） |
| `regulationMarkText` | 21,653 | 规则标记（A–J、无标记） |
| `regulationMark` | 3,947 | 规则标记的另一种数字/文本字段（大部分为空） |
| `illustratorName` | 21,136 | 画师数组，如 `["kodama"]` |
| `collectionFlag` | 21,696 | 0/1（1 仅 2 行） |
| `anniversaryCode` | 30 | 周年编号（皮卡丘 30 张：01/30…） |

### 4.2 宝可梦数值（仅宝可梦卡）

| 字段 | 非空 | 说明 |
|---|---:|---|
| `hp` | 16,560 | HP 数字 |
| `attribute` | 16,643 | 属性码 1–11：1 草 2 火 3 水 4 雷 5 超 6 斗 7 恶 8 钢 9 妖 10 龙 11 无色 |
| `evolveText` | 16,544 | `基础` / `1阶进化` / `2阶进化` / `V进化` / `V-UNION` / `M进化` / `BREAK进化` / `LV.X` / `传说` |
| `pokemonCategory` | 14,131 | 宝可梦分类，如 `火焰宝可梦` |
| `pokedexCode` / `pokedexText` | 14,158 / 14,445（非空 14,129） | 图鉴编号 / 图鉴描述 |
| `height` / `weight` | 14,131 | 身高 / 体重 |
| `retreatCost` | 16,543 | 撤退费用（无色能量个数） |
| `weaknessType` / `weaknessFormula` | 16,106 / 16,092 | 弱点属性码 + `×2` |
| `resistanceType` / `resistanceFormula` | 4,063 / 4,064 | 抵抗属性码 + `-20` |
| `pokemonType` | 2,689 | 宝可梦特殊类型码（多值 `|`）：1=V、2=VMAX、3=VSTAR、4=GX、7=光辉、11=ex、1|8=V-UNION，另有地域/究极异兽码（5=究极异兽、6=阿罗拉、9=伽勒尔、10=洗翠、12=帕底亚） |
| `specialCard` | 1,417 | 特殊卡标记码（稀疏、多值 `,`）：4=◇棱镜之星、5=TAG TEAM、6=宝可梦ex、7=古代、8=未来、9=ACE SPEC；1/2/3 未逐一确认，不要用作规则判定 |
| `featureFlag` | 17,072 | 特性标记：`1` 与 `cardFeatureItemList` 非空完全吻合（3,598），`2`=12,987、`0`=487，其余 null |
| `ruleText` | 8,071（非空 7,209） | 规则盒文本。宝可梦的「昏厥拿奖赏卡」规则、光辉/◇ 卡组限制、回合使用限制等都在此；`|` 分隔多条，可能含 `\n\n` 和零宽字符 |
| `cardFeatureItemList` | 3,598 | **特性**数组：`{featureName, featureDesc}`（3,606 条） |
| `abilityItemList` | 16,544 | **招式**数组：`{abilityName, abilityText, abilityCost, abilityDamage}`（25,835 条） |
| `skills` | 1,122 有该键，96 非空 | VSTAR 力量对象数组（`related: "vstar"`, `type: "feature"|"ability"`, `name`, `desc`, `cost`, `damage`） |

### 4.3 训练家 / 能量专属

| 字段 | 非空 | 说明 |
|---|---:|---|
| `trainerType` / `trainerTypeText` | 4,585 | 1=物品、2=支援者、3=竞技场、4=宝可梦道具、99=1 条异常 |
| `energyType` / `energyTypeText` | 567 | 1=基本能量（366）、2=特殊能量（201） |

### 4.4 招式的子字段（`abilityItemList[]`）

| 字段 | 说明 | 空/哨兵 |
|---|---|---:|
| `abilityName` | 招式名 | 16 条为空 |
| `abilityText` | 招式效果文本 | `"none"`/空共 8,632 条（即纯数值招式） |
| `abilityCost` | 能量费用：逗号分隔的能量码（同属性码），如 `"2,2,11"` = 火火无色；无费用时省略该键 | 缺键 217 条 |
| `abilityDamage` | 伤害文本，如 `"80"`、`"50+"`、`"100×"`；`"none"` 表示无伤害 | `"none"` 4,792 条 |

### 4.5 特性的子字段（`cardFeatureItemList[]`）

- `featureName`：特性名
- `featureDesc`：特性说明

### 4.6 已知坑

- 上游大量使用字符串 `"none"` 表示无值；不能当文本。
- 文本中有 `\u200c`（零宽非连接符）等 Unicode 控制字符和多余空格。
- `ruleText` 不只有「规则盒」：训练家卡的 ruleText 还包含效果正文并用 `|` 追加使用规则句（如 `在自己的回合只可以使用1张支援者卡。`）。做规则判定前要按 `|` 拆行并规范化。
- 同一卡名（或同卡印刷）在数据中有多个 `id`，全文统计请同时报印刷版本数与去重卡名数。
- 关键规则字段并非所有卡都有（`ruleText` 只有 7,209 条非空）；判断「拥有规则的宝可梦」要综合 `ruleText`、`pokemonType`、`specialCard`（见 01-rules.md）。
- 原始字段名有误导性：`abilityItemList` = 招式；`cardFeatureItemList` = 特性；`skills` = VSTAR 力量专用补充。
