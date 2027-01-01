---
owner: maintainers
status: active
last_reviewed: 2027-01-01
---

# 在隔离的 Linux 测试机上安装与回退

适用于 Ubuntu 24.04 x86-64、Node.js 24、Python 3.12、宿主 PostgreSQL 和 Caddy 的单实例。测试机不需要 Docker、pnpm、编译器或源码。本文示例路径、用户、地址与证书都是占位值。仅操作专用测试目录和数据库，不要复用玩家库、已有应用目录或覆盖整份 Caddy 配置。

## 取得可信构建

1. 在 Actions → **Linux test release** → **Run workflow** 选择已评审且包含本工作流的提交所在分支，内容版本留空则按该提交的 `content/source/release.json` 确定性现编现验；填写历史冻结版本号则选用该提交 `content/packages/` 中对应的包。核对运行的 commit SHA。PR 构建使用临时合并提交，仅用于验收；部署请使用已审查分支的手动运行。
2. 从成功运行下载 `opd-linux-x64-…` artifact 并解开外层 ZIP。内有以 Git SHA 和内容版本命名的 tar.gz、SHA-256 文件和 `install.py`。在运行摘要中独立核对 **tar.gz 摘要**（不是 GitHub 外层 ZIP 的 digest）；同包的摘要文件不是签名。未发布 GitHub Release，也不会连接测试机。Actions 产物保留 7 天，需要长期保留的版本请自行妥善归档。
3. 在 Linux 构建机复现时，用 [Node 版本文件](../../deploy/linux/node-version) 中的精确版本和 pnpm 10.34.5 运行 `bash scripts/release/build.sh`（指定历史版本可加第一个参数，留空默认当前源码版）。发布直接从唯一入库真相源 `content/source/` 校验锁并编译，无需提交新版编译产物；日常本地使用 `pnpm content:check`、`pnpm content:build`，产物落到 Git 忽略的 `artifacts/packages/<version>.json`，九个历史测试包冻结不变。构建只读取 `git archive HEAD`，不会打入未提交修改，并通过 `VITE_GIT_COMMIT` 将当前提交 SHA 注入前端产物与首页 `<meta name="app-commit">`。包内 `release.json` 记录提交、内容文件摘要、锁文件摘要和工具版本。运行依赖含相对链接，请用 tarball 传输，不要单独复制 node_modules 或只拷贝 dist。

## 首次安装

请管理员先准备独立的非登录服务账号（示例 `opd-test`）、由部署账号控制且服务账号只读的 `/srv/opd-test`，以及独立空 PostgreSQL 数据库与仅拥有该库建表/修改权限的角色。不要使用超级用户。启动会自动核对并应用随包 SQL，旧演练库可能不兼容。先确认 9443 和回环 3001 空闲，Node 二进制可由服务账号执行；准备覆盖访问名称或 IP 的有效证书，客户端需信任其签发方。

在外层 ZIP 解压目录，按实际文件名和可信运行摘要替换下面两个值。这两个步骤只写专用发布目录，不改系统服务或数据库；stage 不改变当前版本。

```bash
umask 022
archive='opd-<完整提交 SHA>-cn-multi-7.6-m7.15-linux-x64.tar.gz'
digest='<该运行摘要中的 64 位 SHA-256>'
root=/srv/opd-test
rid=$(python3 install.py stage "$archive" "$digest" "$root") || exit 1
python3 install.py activate "$rid" "$root"
cat "$root/current/release.json"
```

- 把包内 `deploy/opd-test.env.example` 作为新建 `/etc/opd-test/service.env` 的模板。只在服务器填写 `DATABASE_URL`，按 URL 规则编码特殊字符；该文件仅供管理员及 systemd 读取，不要记录其内容。配置实际 `OPD_NODE` 和 `CORS_ORIGIN`（例如 `https://example.test:9443`）。保留 `HOST=127.0.0.1`、`NODE_ENV=production` 和包内相对路径 `OPD_CONTENT_PACKAGE=content/package.json`。
- 可选：按[全量图鉴操作指南](browse-card-index.md)生成只读投影，在 Web 根以外独立安装版本文件，以 `OPD_BROWSE_INDEX` 指定。保留文件摘要及旧版本；未配置时只展示规则包印刷。不要将私有源库或投影文件放进发布 tarball。
- 由管理员检查并单独安装包内的 `deploy/opd-test.service` 为新的测试单元，不覆盖已有单元。调整用户及路径后，用 `systemd-analyze verify /etc/systemd/system/opd-test.service`、`systemctl daemon-reload`、`systemctl start opd-test.service`。通过 `systemctl status opd-test.service` 和 `journalctl -u opd-test.service -n 50` 确认正常；是否随机器开机启动由管理员决定。
- `deploy/Caddyfile` 是独立站点块，内置 `X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy`、`Permissions-Policy`、`Strict-Transport-Security` 与面向 SPA 的 `Content-Security-Policy` 安全响应头（Fastify API 层同样默认附加防嗅探/禁嵌套响应头及登录、注册、账号修改与好友申请的速率限制）。默认仅绑定回环；按需填入专用监听 IP、访问名称或 IP、证书及密钥路径、静态资源根和后端回环地址。Caddy 的变量与应用环境文件分开配置，也可在新站点块中直接替换占位值。现有 Caddy 实例请在其已约定的站点目录引入一个新块，先验证**完整配置**再由管理员决定是否 reload。不要覆盖原文件，也不要启动会争用 80/443 或管理端口的第二个实例。
- Caddy 只需读取 `current/web`、`shared/previous-web/assets` 和 `shared/card-art`。不要把 `current` 或 `runtime` 暴露为站点根。API、Socket.IO（含 WebSocket 升级）、静态 Web 和卡图均走同一 HTTPS 源。证书私钥在发布目录之外且仅允许 Caddy 读取。配置 CORS 白名单不等于身份验证；对外测试前确认应用构建已落实该白名单，并由管理员安排测试访问范围。
- 卡图不在 Git 包内。需要真实卡面时，仅放入有权使用的资产：`shared/card-art/{thumbs,webp}/<数字印刷编号>.webp`。该目录只放可公开的文件，不使用指向私有路径的软链接。用 `node current/deploy/check-art.mjs current/content/package.json shared/card-art` 在发布根核对当前卡包的两种尺寸及 WebP 文件头。没有卡图时仍可启动，图片路径返回 404，页面显示占位。

## 验收与资源观察

从测试客户端打开真实 HTTPS 地址，确认训练家入口、前端展示的提交短哈希（登录页底部、关于弹窗或首页 `<meta name="app-commit">`）与目标 `release.json` 一致，并检查卡图；刷新深链接，并检查浏览器没有跨域或混合内容请求。打开 `/api/health` 应得到 `{"ok":true,"driver":"pg"}`。这个成功响应本身不能证明每次请求检查了数据库；另用一次测试账号注册开局、重启新测试单元后重进同一局确认真实持久化。不要在共享库执行写入型烟测。

GitHub 工作流在临时目录解包，启动仅在随机回环端口监听、使用一次性密码的独立 PostgreSQL，再经临时 HTTPS Caddy 检查 SPA/JS、图片路径隔离、API、Socket.IO 轮询与 WSS，建立双边试牌，重启 Node 后检查同一会话、对局视角和幂等开局。停机期间还会[切换前端版本再回退](../../scripts/release/check-web-switch.sh)，检查旧脚本和样式、首页与深链接的缓存验证、缺失资源的 404。它不启动真正的 systemd 单元，不代表目标系统证书、权限、防火墙、真机浏览器或并发容量已验收。

### aliyun-test 单实例水位

- 按 1.7 GiB RAM、2.0 GiB Swap 规划。[启动脚本](../../deploy/linux/start.sh)把 V8 老生代限制在 256 MiB。新生代、原生分配和文件缓冲也消耗内存。[服务单元](../../deploy/linux/opd-test.service)设置 `MemoryHigh=384M` 作为回收和限速水位，`MemoryMax=512M` 作为硬上限。即使应用用满 512 MiB，物理内存预算仍给系统、PostgreSQL 18 和 Caddy 留约 1.2 GiB。Swap 只作应急缓冲。
- 本地用 `cn-multi-7.6-m7.15` 额外挂载 21,696 行合成图鉴，并行发起 8 次查询，分别演练 12 和 32 个双边试牌房间的开局与重启恢复。Node 进程峰值 RSS 约 295 MiB，出现在依赖导入阶段（Windows x64、Node 24.18、临时 PostgreSQL 17）。进程 RSS、[独立图鉴基准](browse-card-index.md)与 systemd 单元的内存统计口径不同。目标机请在冷启动、打开图鉴、并发开局和恢复旧局时分别采样。
- [外部连接池](../../packages/database/src/client.ts)每实例最多 10 条连接，空闲 30 秒后回收，建连超时 10 秒，开启 TCP keepalive。连接串中的 `sslmode` 等参数交给驱动处理。看到 `database_pool_error` 时按日志中的安全错误码排查，再用已登录的测试账号读取牌组列表（`GET /api/decks`），确认下一次数据库查询能恢复。不要粘贴连接串或直接重放结果未知的写事务。

```bash
systemctl show opd-test.service -p MemoryHigh -p MemoryMax -p MemoryCurrent -p MemoryPeak -p NRestarts
free -h
vmstat 1 5
```

结合 PostgreSQL 占用与换页情况判断余量。若持续接近限速水位、频繁换页或出现 OOM 重启，先减少并发并检查日志，再复测。健康检查和本地演练都无法证明目标机的并发上限。

## 升级与回退

升级和回退都使用新版发布包附带的 `install.py`。每次切换前，`activate` 会把当前版本的 `web/assets/` 增量复制到 `shared/previous-web/assets/`，成功后才切换 `current`。旧标签页可能延迟加载脚本，因此缓存跨版本累积，清理旧发布目录时请保留它。定期检查磁盘占用。

首次升级旧站点时，将新包 `deploy/Caddyfile` 中的 `/assets/*` 和 SPA 两个处理块同步到现有站点，保留本机监听、证书和后端设置。自定义路径时让 `OPD_WEB` 指向 `current/web`，`OPD_PREVIOUS_WEB` 指向同一安装根下的 `shared/previous-web`。验证完整配置并重载 Caddy 后再切换。首页与深链接每次获取最新 HTML，避免同大小、同时间戳的构建误命中旧缓存。静态资源先查当前版本，缺失时再查历史目录。

1. 在切换前保存 `readlink /srv/opd-test/current` 的旧目标。先将新的 tarball **stage** 到新目录，检查新清单、迁移与内容兼容。不同提交/内容有不同目录，同一标识拒绝覆盖。
2. **升级前备份 `opd_test` 数据库**。安排停写，停止测试单元，确认连接指向专用测试库。用 PostgreSQL 18 的 [pg_dump](https://www.postgresql.org/docs/18/app-pgdump.html) 将自定义格式备份写入受限的发布目录外路径，例如 `pg_dump -Fc -d opd_test -f "$backup"`（`backup` 指向新文件）。在另一隔离空库用 `pg_restore --exit-on-error -d "$restore_db" "$backup"` 验证可恢复后再继续。备份或恢复失败时保留旧版本，勿启动新版本的自动迁移。
3. 核对已安装单元与新包模板。切换符号链接不会更新 `/etc/systemd/system/opd-test.service`，如需同步内存限制，保留本机用户和路径配置，验证后执行 `systemctl daemon-reload`。先记录旧首页的 JS 和 CSS 地址。运行 `python3 install.py activate "$rid" "$root"` 成功后启动服务，重复首次验收，确认实际生效的水位和重启次数。用原浏览器普通刷新首页和深链接，确认加载新版，旧版与新版 JS、CSS 均返回 200，缺失的 `/assets/missing.js` 仍返回 404。
4. 旧程序与现有数据库迁移历史、冻结对局/引擎版本都兼容时，停止单元，`python3 install.py activate <旧标识> /srv/opd-test` 后重新启动。脚本不会反向执行 SQL。若不兼容，保留现状，先把备份恢复到另一个隔离库并验证，再决定是否切换，不要自动清库或覆盖当前库。保留旧产物、原始版本信息与管理员管理的卡图。

### M3b 切换（仅测试环境）

新发布的 `card-art/{thumbs,webp}/{cn,en,ja}/<slug>.webp` 不含冒号。先在独立资产目录准备两个尺寸的 `cn/` 子目录并从旧平铺目录复制简中图片；外文图片只放自己的语种目录。用发布的 `check-art.mjs` 检查两个尺寸的文件头后再切换 Caddy 配置。只有本地 Vite 才会在简中子目录文件不存在时读旧路径，部署端没有回退。

`aliyun-test` 如要清除旧测试卡组/对局，应先停服并备份数据库、验证恢复演练，再由管理员确认目标是专用测试库后，在隔离的新库初始化既有迁移、验证内容包和对局后切换；保留旧库作回退。不要对生产执行清库、不要改写历史对局 JSON 或冻结内容包。M3b 本身不执行部署或清库。
