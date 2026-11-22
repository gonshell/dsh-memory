# T16 部署与验证手册（在 dsh-harness-proxy 容器执行）

> 目标：把 `dsh-memory-0.0.3.tgz` 装入 dsh web profile，验证 add/remove、dump-config、HMR、fail-open、0600。
> 背景：本机因沙箱 + pnpm 卡死（僵尸进程）无法完成装机，改在 dsh-harness-proxy 容器验证。
> 本手册的命令全部在该容器内执行；路径按该容器实际环境调整（下方标 `⚠️ 确认` 的地方先确认）。

## 0. 前置确认（在 proxy 容器）

```bash
node -v                    # 需 >= 24.9（默认 v22 不满足）
command -v dsh             # dsh CLI 路径；若不在 PATH，用 waveform 安装目录下的 .bin/dsh
dsh --version              # 应为 0.2.2-rc.1（与本插件 peerDeps 一致）
echo $DSH_HOME             # ⚠️ 确认 profile 根目录，默认 ~/.dsh
ls ~/.dsh/profiles/        # 应看到 web
```

若 node 不是 v24：
```bash
export PATH="$HOME/.local/share/dsh-ssh-workspaces/node-v24.12.0-linux-x64/bin:$PATH"
node -v
```

## 1. 传入 tgz 并校验完整性

从本机传到 proxy（在本机执行；`<proxy>` 换成容器地址）：
```bash
scp /root/dev/dsh-memory/dsh-memory-0.0.3.tgz <proxy>:/tmp/
```

在 proxy 校验：
```bash
sha256sum /tmp/dsh-memory-0.0.3.tgz
# 期望：0180a7ddc60ca4d5f3b462d45b58fd8e59c15dc9c6124b057ae64a54d46f5687
tar tzf /tmp/dsh-memory-0.0.3.tgz
# 期望 7 个文件：package.json, AGENTS.md, README.md, cordis.patch.yml,
#   dist/index.mjs, dist/index.d.mts, cordis.example.yml
```

## 2. 备份 profile（重要：dump-config 会写盘）

DSH-01 已核实 `--dump-config*` 会 prepareProfile 重写 cordis.yml；先备份：
```bash
cp -a ~/.dsh/profiles/web/cordis.patch.yml /tmp/cordis.patch.yml.bak-T16
cp -a ~/.dsh/profiles/web/package.json     /tmp/package.json.bak-T16
cp -a ~/.dsh/profiles/web/pnpm-lock.yaml   /tmp/pnpm-lock.yaml.bak-T16
```

## 3. 安装插件

```bash
dsh plugin --profile web add /tmp/dsh-memory-0.0.3.tgz
```

> 若卡住 > 2 分钟：本机曾出现 pnpm add 卡死（僵尸进程）。在 proxy 上先试：
> ```bash
> # 另开终端看 pnpm 是否在跑
> ps aux | grep -E 'pnpm add|dsh plugin' | grep -v grep
> tail -f ~/.dsh/profiles/web/.plugin-manager/logs/operation-*/pnpm.log
> ```
> peerDeps 均可在 registry 解析（已在 registry 实测：cordis 4.1.0、dsh-tools/llm/session/system-prompt 0.2.2-rc.1 全部可下载），卡死应是本机特定环境问题。

## 4. 验证清单（逐条核对，结果回填禅道 T16）

### 4.1 add 成功 + patch 行可见
```bash
grep -n -A6 -i 'dsh-memory' ~/.dsh/profiles/web/cordis.patch.yml
```
期望：出现 `id: dsh-memory` 的 patch 行，config 含 `enabled: true`、`topK: 4`、`injectBudgetChars: 4000`、`forgetThreshold: 0.2`。

### 4.2 dump-config 可见（⚠️ 会写盘，已备份）
```bash
dsh --profile web --dump-config | grep -i -A4 memory
```
期望：dump 输出里有 dsh-memory 插件行、配置项。

### 4.3 工具注册可见
**注意**：`dsh --dump-config-schema` dump 的是**配置 schema**（官方注释："without applying its plugins"），
而 `memory_*` 是运行时通过 `ctx.tools.register` 注册的**工具**，不出现在 config schema 里。
因此用 dump-config-schema grep 工具名得到空输出是**正常的**，不是失败。
工具注册的正确验证方式：
- 启动一个 dsh web 新会话，让 Agent 执行 `memory_add` / `memory_search`（见 §5 运行时冒烟）；
- 或用 §4.5 的 node 单测直接验证插件 apply 注册了 6 个工具。

### 4.4 HMR 生效（如 proxy 跑着 dsh web）
- 若已有 web 进程在跑：改 plugin 配置后观察是否热重载，日志无报错。
- 若没有：启动一个新会话让 profile 重新 compose。

### 4.5 断网可用 + fail-open
```bash
# 断网模拟：临时改 DNS 或用防火墙阻止出站，然后启动 dsh web 新会话
# 验证：Agent 正常工作，不因记忆插件报错而中断
```
更简单的 fail-open 单测（不依赖 dsh 运行，在本机已做过）：
```bash
# 在 proxy 上若有 node + tgz 解包：
cd /tmp && mkdir -p mem-unpack && tar xzf dsh-memory-0.0.3.tgz -C mem-unpack
node --input-type=module -e "
const {default:apply} = await import('/tmp/mem-unpack/package/dist/index.mjs');
const defs={}; const ctx={tools:{register:d=>defs[d.name]=d}};
const r=apply(ctx,{});
console.log('enabled:',r.enabled,'tools:',Object.keys(defs).join(','));
"
```
期望：输出 6 个工具名，不抛异常。

### 4.6 文件权限 0600
```bash
DSH_HOME=${DSH_HOME:-~/.dsh}
find "$DSH_HOME/memory" -name 'memory.db' -exec stat -c '%a %n' {} \;
```
期望：`600 .../memory/memory.db`（首次实际写入记忆后才生成；若未生成属正常，说明还没写入）。

## 5. 运行时冒烟（可选，装好后在新会话里）

手动调用工具（任何会话里让 Agent 执行）：
1. `memory_add(text="测试：决定用 SQLite 存记忆", kind="semantic")` → 返回 id
2. `memory_search(query="SQLite")` → 应召回刚加的条目
3. `memory_explain(id=<上一步id>, query="SQLite")` → 返回 score 分解
4. `memory_pin(id=...)` → 成功
5. `memory_forget(id=...)` → 成功；再 search 应查不到该条

## 6. 卸载与清理（验证 add/remove 无残留）

```bash
dsh plugin --profile web remove dsh-memory
grep -c -i 'dsh-memory' ~/.dsh/profiles/web/cordis.patch.yml   # 期望 0
```
若需要回滚 profile：
```bash
cp /tmp/cordis.patch.yml.bak-T16 ~/.dsh/profiles/web/cordis.patch.yml
cp /tmp/package.json.bak-T16 ~/.dsh/profiles/web/package.json
cp /tmp/pnpm-lock.yaml.bak-T16 ~/.dsh/profiles/web/pnpm-lock.yaml
```

## 7. 结果回填禅道（部署完成后）

把每项验证结果（通过/失败 + 现象）回填到禅道 T16（在本机执行）：
```bash
zentao --format json task update 16 --task-id 16 \
  --desc "<原描述 + ✅4.1 patch可见 / ✅4.2 dump-config / ... >"
# 全部通过则：
zentao --format json task finish 16 --task-id 16 \
  --current-consumed 4 --real-started '2026-11-18 19:45:00' \
  --finished-date '<实际时间>' --comment 'proxy 容器验证通过'
```
若验证中发现问题 → 按 AGENTS.md 闭环提 bug：
```bash
zentao bug create --product-id 1 --title '<现象>' --opened-build trunk \
  --execution 4 --steps '<复现命令 + 期望/实际>' --severity 3 --story 13
```

## 附：文件位置速查
- tgz：`/tmp/dsh-memory-0.0.3.tgz`（sha256 见 §1）
- 备份：`/tmp/cordis.patch.yml.bak-T16` 等
- 插件源码（本机）：`/root/dev/dsh-memory/`，commit `bfbcf1b`（v0.0.3）
