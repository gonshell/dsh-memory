---
doc: DEPLOY-v0.14.66
zentao: build#38 / v0.14.66（REVIEW-2026-12-03-v0.14.66 approved；testtask#14 12 pass/0 fail/1 blocked）
version: v0.14.66
status: approved
updated: 2026-12-03
owner: AI-开发者
---

# 部署指南：dsh-memory v0.14.66（其他设备）

> 产物：`artifacts/dsh-memory-0.14.66.tgz`
> sha256：`d8d6aaee109d86443d99cddde1aa0dea68ae70a803f17c2c371a1d96aaf1c45b`
> 要求：目标机已装 DeepSeek Harness（`dsh --version` 能输出，0.2.2-rc.1 及以上；Docker 容器同样适用）。
> 每个设备一份独立 `~/.dsh/memory/memory.db`，**不要把测试机/其他设备的 memory.db 拷过来**（除非明确做数据迁移）。

## 0. 准备（在开发机）
```bash
cd /root/dev/dsh-memory
sha256sum artifacts/dsh-memory-0.14.66.tgz
# 期望：d8d6aaee109d86443d99cddde1aa0dea68ae70a803f17c2c371a1d96aaf1c45b
scp artifacts/dsh-memory-0.14.66.tgz <目标机或容器宿主机>:/tmp/
```

## 1. 目标机预检
```bash
dsh --version                       # 需 0.2.2-rc.1+
dsh plugin --profile web list       # 看是否已装旧版 dsh-memory
ls ~/.dsh/profiles/web/             # 应有 cordis.patch.yml / node_modules
```

## 2. 备份记忆库（已有旧版时强烈建议）
```bash
TS=$(date +%s)
mkdir -p /root/dsh-memory-backup-$TS
cp -a ~/.dsh/memory/memory.db* /root/dsh-memory-backup-$TS/ 2>/dev/null || true
ls -la /root/dsh-memory-backup-$TS/
```
> 新装设备没有 `~/.dsh/memory/` 可跳过；首次启动会自建空库。

## 3. 安装
```bash
# 已有旧版：先 remove 再 add（强制升级）
dsh plugin --profile web remove dsh-memory 2>/dev/null || true
dsh plugin --profile web add /tmp/dsh-memory-0.14.66.tgz
```
若目标机是 Docker 容器（容器内没有该 tgz）：
```bash
# 宿主机
docker cp ./dsh-memory-0.14.66.tgz <容器名>:/tmp/
docker exec -it <容器名> sh -c 'dsh plugin --profile web remove dsh-memory 2>/dev/null || true; dsh plugin --profile web add /tmp/dsh-memory-0.14.66.tgz'
```

## 4. 安装后校验（必做）
```bash
grep '"version"' ~/.dsh/profiles/web/node_modules/dsh-memory/package.json
# 期望 0.14.66

grep -n "dsh-memory" ~/.dsh/profiles/web/cordis.patch.yml
# 期望至少包含插件注入行（等价于）：
#   - insert:
#       - id: dsh-memory
#         name: dsh-memory
#         config:
#           extractMode: llm
```
> 已知坑（AGENTS 铁律 13）：`dsh plugin remove → add` 循环可能丢失 bundle patch 注入。
> 若 `grep -n "id: dsh-memory"` / `grep -n "name: dsh-memory"` 查不到，在 `cordis.patch.yml` 末尾追加：
> ```yaml
> - insert:
>     - id: dsh-memory
>       name: dsh-memory
>       config:
>         extractMode: llm
> ```
> 改完再重启 DSH。

## 5. 重启 DSH 使插件生效
- **Docker 容器**（推荐）：宿主机 `docker restart <容器名>`（entrypoint 会重新拉起 dsh web）。
- **裸机/前台运行**：停掉当前 `dsh web` 进程再启动（保持原来启动方式/端口）。
- **systemd/supervisor**：`systemctl restart <dsh-web 服务名>` 或对应 supervisor 命令。
- 只重启 DSH 进程不够时（旧进程残留），确认 `ps -ef | grep "dsh web"` 只有一个新进程。

## 6. 首次启动验证
```bash
# 1) 版本生效
grep "apply/enter" ~/.dsh/memory/diag.log | tail -1
# 期望 {"version":"0.14.66"}

# 2) 旧库自动迁移（只发生一次，且自动备份）
ls ~/.dsh/memory/ | grep -E "\.pre-(a-difficulty|batchB)-"
# 旧库首次升级应出现 memory.db.pre-a-difficulty-<ts>；之后再重启不应新增

# 3) DB 结构与数据
node -e '
const {DatabaseSync}=require("node:sqlite");
const p=process.env.HOME+"/.dsh/memory/memory.db";
const d=new DatabaseSync(p);
const col=d.prepare("PRAGMA table_info(memories)").all().find(c=>c.name==="difficulty");
console.log("difficulty", col && {type:col.type,notnull:col.notnull,dflt:col.dflt_value});
console.log("rows", d.prepare("SELECT COUNT(*) n FROM memories").get());
console.log("integrity", d.prepare("PRAGMA integrity_check").get());
'
# 期望 difficulty notnull=0、integrity ok；旧记忆 difficulty=5 已迁移为 NULL（未评估）

# 4) 插件在列
dsh plugin --profile web list
```

## 7. 界面/功能验收（5 分钟）
- 打开 DSH Web GUI → 记忆面板：
  1. 「记忆库」：新增一条记忆（`+ 新增记忆`）→ 能搜到；
  2. 「认知」：用户画像/项目画像显示；有 active 记忆 ≥3 条后出现画像项；
     画像项「修改→确认」后应变「高可信」（手改不再「待确认」）；
  3. 「其他重要认知」→「详情」：应弹出「记忆详情 #id」抽屉（不白屏），含内容/基本信息/来源/使用情况/锚点/衰减曲线/命中历史/相关/操作；
  4. 记忆库「整理筛选」：默认列表/仅噪声/已删除/已归档口径正常；
  5. 断网可用：无 LLM 时画像降级为 6 槽位正则（结构完整、不报错）。
- 若浏览器沿用旧页面，**强刷（Ctrl+Shift+R）或重开 GUI**（插件前端 bundle 更新后需要刷新）。

## 8. 常见问题
| 现象 | 处理 |
|---|---|
| `plugin list` 仍显示旧版本 | 再走一次 `remove` → `add` → 重启；确认 tgz 路径正确 |
| 面板没有「记忆」入口 / 插件未加载 | 检查 `cordis.patch.yml` 是否有注入行（见 §4）；检查 `apply/enter` diag |
| 打开面板白屏 | 强刷 GUI；仍白屏看浏览器 Console 第一条报错 |
| 写入报 `NOT NULL constraint failed: memories.difficulty` | 旧库未完成迁移：确认 `apply/enter` 为 0.14.66、diag 有 `migrate/a-difficulty-nullable`；升级前不要跨版本回滚 |
| 画像一直空 | 画像只用 **active** 记忆（归档/删除行不算）；记忆 <3 条显示空态，属设计 |
| 迁移失败 | diag 有 `migrate/*-failed`；旧 schema 会保留，不影响启动；把 diag 发开发者 |
| 无 LLM / 无网络 | 画像降级、注入仍可用（fail-open、零出网默认） |

## 9. 回滚（谨慎）
```bash
# 1) 备份当前库（迁移后也建议保留）
cp -a ~/.dsh/memory/memory.db* /root/dsh-memory-pre-rollback-$(date +%s)/
# 2) 装回上一个可用版本（artifacts 里有 v0.14.65）
dsh plugin --profile web remove dsh-memory
dsh plugin --profile web add /tmp/dsh-memory-0.14.65.tgz
# 3) 重启 DSH
```
> 注意：DB 迁移（difficulty 可空）是单向的。回滚到 **v0.14.60 及更早** 可能不兼容当前库；回滚到 v0.14.61~v0.14.66 均安全。
> 更稳妥的回滚是「用 §2 的库备份 + 对应旧版本」。

## 10. 安全/多设备提醒
- 记忆库文件 0600；默认零出网；`<private>` 与凭据模式内容不入记忆。
- 插件数据不跨设备同步；每台设备独立画像/记忆/override。
- 如需迁移数据：停 DSH → 拷 `memory.db`（连同 -wal/-shm 或先 checkpoint）→ 启动新设备 DSH；不建议两机同时写同一库。
- LLM 路由使用目标机 DSH 的默认模型/面板「AI 模型」设置；未配置时自动降级（不影响基础记忆）。
