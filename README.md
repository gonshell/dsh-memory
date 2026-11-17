# dsh-memory

DeepSeek Harness 的长期记忆插件（Cordis plugin）：短期/中期/长期三层记忆 + 基于遗忘曲线的衰减与巩固 + 记忆与知识的区分与转换。

## 状态

开发骨架（T15/T16 任务）。完整设计见 NOTES.md 中的 Obsidian 笔记链接。

## 开发（vibecodesrv01）

```bash
export PATH="$HOME/.local/share/dsh-ssh-workspaces/node-v24.12.0-linux-x64/bin:$PATH"  # 默认 v22 不满足 engines
corepack enable             # 首次，提供 pnpm
pnpm install
pnpm build                  # 产出 dist/
pnpm pack                   # 产出 dsh-memory-0.0.1.tgz
```

## 安装试用（当前 dsh web 所在机）

```bash
scp dsh-memory-0.0.1.tgz <当前机>:/tmp/
dsh plugin --profile web add /tmp/dsh-memory-0.0.1.tgz
dsh --profile web --dump-config | grep -i memory
# 重启 dsh web（或 HMR）→ 新会话试用
dsh plugin --profile web remove dsh-memory   # 卸载
```

## 架构

- 独立插件包（peerDependencies 引用已发布 dsh 包，不打包 DSH 库），不依赖 deepseek-harness 源码仓库。
- 扩展点：`system-prompt/assemble`（首轮召回注入）、`session/event`（轮末捕获入队）、`ctx.tools.register`（memory_* 工具）。
- 存储：本地 SQLite（0600）+ FTS5，路径 `$DSH_HOME/memory/`。
- 失败策略：fail-open，记忆服务异常不阻断 Agent。

## 交付边界

本轮禅道范围：8 条需求 + 16 个任务（迭代截止 2026-11-24）。详见 NOTES.md。
