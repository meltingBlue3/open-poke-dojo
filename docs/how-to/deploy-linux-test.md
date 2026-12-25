---
owner: maintainers
status: active
last_reviewed: 2026-12-25
---

# 在隔离的 Linux 测试机上安装与回退

适用于 Ubuntu 24.04 x86-64、Node.js 24、Python 3.12、宿主 PostgreSQL 和 Caddy 的单实例。测试机不需要 Docker、pnpm、编译器或源码。本文示例路径、用户、地址与证书都是占位值。仅操作专用测试目录和数据库，不要复用玩家库、已有应用目录或覆盖整份 Caddy 配置。

## 取得可信构建

1. 在 Actions → **Linux test release** → **Run workflow** 选择已评审且包含本工作流的提交所在分支，内容版本留空则按该提交的 `content/source/release.json` 确定性现编现验；填写历史冻结版本号则选用该提交 `content/packages/` 中对应的包。核对运行的 commit SHA。PR 构建使用临时合并提交，仅用于验收；部署请使用已审查分支的手动运行。
2. 从成功运行下载 `opd-linux-x64-…` artifact 并解开外层 ZIP。内有以 Git SHA 和内容版本命名的 tar.gz、SHA-256 文件和 `install.py`。在运行摘要中独立核对 **tar.gz 摘要**（不是 GitHub 外层 ZIP 的 digest）；同包的摘要文件不是签名。未发布 GitHub Release，也不会连接测试机。Actions 产物保留 7 天，需要长期保留的版本请自行妥善归档。
3. 在 Linux 构建机复现时，用 [Node 版本文件](../../deploy/linux/node-version) 中的精确版本和 pnpm 10.34.5 运行 `bash scripts/release/build.sh`（指定历史版本可加第一个参数，留空默认当前源码版）。发布直接从唯一入库真相源 `content/source/` 校验锁并编译为只读索引：`content/manifest.json` 加一个以 SHA-256 命名的 SQLite 规则文件（不包含私有源库或清洗数据）。日常使用 `pnpm content:check`、`pnpm content:build` 核对源码，九个历史测试包冻结不变。显式指定历史冻结版本时仍打包原始 JSON。构建只读取 `git archive HEAD`，不会打入未提交修改。包内 `release.json` 记录提交、清单摘要、索引文件摘要、逻辑规则包摘要、锁文件摘要和工具版本；安装器在 stage 与 activate 时核对内容完整性。运行依赖含相对链接，请用 tarball 传输，不要单独复制 node_modules 或只拷贝 dist。

## 首次安装

请管理员先准备独立的非登录服务账号（示例 `opd-test`）、由部署账号控制且服务账号只读的 `/srv/opd-test`，以及独立空 PostgreSQL 数据库与仅拥有该库建表/修改权限的角色。不要使用超级用户。启动会自动核对并应用随包 SQL，旧演练库可能不兼容。先确认 9443 和回环 3001 空闲，Node 二进制可由服务账号执行；准备覆盖访问名称或 IP 的有效证书，客户端需信任其签发方。

在外层 ZIP 解压目录，按实际文件名和可信运行摘要替换下面两个值。这两个步骤只写专用发布目录，不改系统服务或数据库；stage 不改变当前版本。

```bash
umask 022
archive='opd-<完整提交 SHA>-cn-multi-7.3-d-linux-x64.tar.gz'
digest='<该运行摘要中的 64 位 SHA-256>'
root=/srv/opd-test
rid=$(python3 install.py stage "$archive" "$digest" "$root") || exit 1
python3 install.py activate "$rid" "$root"
cat "$root/current/release.json"
```

- 把包内 `deploy/opd-test.env.example` 作为新建 `/etc/opd-test/service.env` 的模板。只在服务器填写 `DATABASE_URL`，按 URL 规则编码特殊字符；该文件仅供管理员及 systemd 读取，不要记录其内容。配置实际 `OPD_NODE` 和 `CORS_ORIGIN`（例如 `https://example.test:9443`）。保留 `HOST=127.0.0.1`、`NODE_ENV=production` 和稳定入口 `OPD_CONTENT_PACKAGE=content/package.json`。启动脚本按 `release.json` 声明的 schema 选择索引清单或旧 JSON，索引清单缺失/损坏直接失败，不会回退到另一规则包。
- 可选：按[全量图鉴操作指南](browse-card-index.md)生成只读投影，在 Web 根以外独立安装版本文件，以 `OPD_BROWSE_INDEX` 指定。保留文件摘要及旧版本；未配置时只展示规则包印刷。不要将私有源库或投影文件放进发布 tarball。
- 由管理员检查并单独安装包内的 `deploy/opd-test.service` 为新的测试单元，不覆盖已有单元。调整用户及路径后，用 `systemd-analyze verify /etc/systemd/system/opd-test.service`、`systemctl daemon-reload`、`systemctl start opd-test.service`。通过 `systemctl status opd-test.service` 和 `journalctl -u opd-test.service -n 50` 确认正常；是否随机器开机启动由管理员决定。
- `deploy/Caddyfile` 是独立站点块。默认仅绑定回环；按需填入专用监听 IP、访问名称或 IP、证书及密钥路径、静态资源根和后端回环地址。Caddy 的变量与应用环境文件分开配置，也可在新站点块中直接替换占位值。现有 Caddy 实例请在其已约定的站点目录引入一个新块，先验证**完整配置**再由管理员决定是否 reload。不要覆盖原文件，也不要启动会争用 80/443 或管理端口的第二个实例。
- Caddy 仅读取 `current/web` 和 `shared/card-art`，不要把 `current` 或 `runtime` 暴露为站点根。API、Socket.IO（含 WebSocket 升级）、静态 Web 和卡图均走同一 HTTPS 源。证书私钥在发布目录之外且仅允许 Caddy 读取。配置 CORS 白名单不等于身份验证；对外测试前确认应用构建已落实该白名单，并由管理员安排测试访问范围。
- 卡图不在 Git 包内。需要真实卡面时，仅放入有权使用的资产：`shared/card-art/{thumbs,webp}/<数字印刷编号>.webp`。该目录只放可公开的文件，不使用指向私有路径的软链接。用 `node current/deploy/check-art.mjs current/content/manifest.json shared/card-art` 在发布根核对索引中的每个印刷编号、两种尺寸及 WebP 文件头；旧 JSON 发布改用 `current/content/package.json`。没有卡图时仍可启动，图片路径返回 404，页面显示占位。

## 验收与资源观察

从测试客户端打开真实 HTTPS 地址，确认训练家入口和卡图；刷新深链接，并检查浏览器没有跨域或混合内容请求。打开 `/api/health` 应得到 `{"ok":true,"driver":"pg"}`。这个成功响应本身不能证明每次请求检查了数据库；另用一次游客开局、重启新测试单元后重进同一局确认真实持久化。不要在共享库执行写入型烟测。

GitHub 工作流在临时目录解包，启动仅在随机回环端口监听、使用一次性密码的独立 PostgreSQL，再经临时 HTTPS Caddy 检查 SPA/JS、图片路径隔离、API、Socket.IO 轮询与 WSS，建立双边试牌，提交真实中局操作并重启 Node，检查同一会话、双方对局视角、幂等命令和开局。源码版本 CI 另用固定历史种子生成明确标记的 9,378 定义、21,696 印刷、36 赛制压力样本，不上传该产物。通过同一安装器切换至压力索引、开局并使用合成基本能量实际发动伤害招式，在 PostgreSQL 冻结合成印刷后重启恢复，再原子回退至不含该赛制或印刷的正式规则包；核对确定性终局回放、数据库开局/状态/命令/事件摘要与两套索引的文件摘要。它不启动真正的 systemd 单元，不代表目标系统证书、权限、防火墙、真机浏览器或并发容量已验收。

示例 Node 堆上限 192 MiB，服务软/硬限制 320/384 MiB；V8 堆不包含所有原生分配。烟测读取各 Node 进程的 Linux VmHWM/RSS，超过 384 MiB 失败，超过 320 MiB 输出提示；不等同于 systemd cgroup 峰值或 PostgreSQL/Caddy/整机内存。测试机有约 1.7 GiB 内存时，也要为系统、PG 与 Caddy 留余量。用 `systemctl show opd-test.service -p MemoryCurrent -p MemoryPeak -p NRestarts` 配合 `free -h` 和 PG 进程观察。健康检查成功不代表并发负载可承受；如出现重启、OOM 或频繁换页，先减少并发，核实余量后再调整。

## 升级与回退

1. 在切换前保存 `readlink /srv/opd-test/current` 的旧目标；先将新的 tarball **stage** 到新目录，检查新清单、迁移与内容兼容。备份专用数据库并在隔离空库验证可恢复。不同提交/内容有不同目录；同一标识拒绝覆盖。
2. 计划短暂停机，先停止测试单元，再 `activate` 新标识并启动。切换是原子替换符号链接；Web 与后台非无中断更新，避免切换窗口中新客户端连接旧进程。重复首次验收。
3. 旧程序与现有数据库迁移历史、冻结对局/引擎版本都兼容时，停止单元，`python3 install.py activate <旧标识> /srv/opd-test` 后重新启动。脚本不会反向执行 SQL。若不兼容，保留现状，先把备份恢复到另一个隔离库并验证，再决定是否切换；不要自动清库或覆盖当前库。保留旧产物、原始版本信息与管理员管理的卡图。
