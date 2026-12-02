# SMOKE — 跨机打包/安装/验收清单

## 开发机 vibecodesrv01
```bash
export PATH="$HOME/.local/share/dsh-ssh-workspaces/node-v24.12.0-linux-x64/bin:$PATH"
node -v                 # v24.12.0
cd ~/dev/dsh-memory
corepack enable && pnpm install
pnpm build && pnpm pack    # -> dsh-memory-0.0.1.tgz
```

## 当前机（dsh web 所在机）
```bash
scp <vibecodesrv01>:~/dev/dsh-memory/dsh-memory-0.0.1.tgz /tmp/
dsh plugin --profile web add /tmp/dsh-memory-0.0.1.tgz
dsh --profile web --dump-config | grep -i memory   # 插件行可见
dsh plugin --profile web list                      # 确认已装
# 启动 dsh web → 新会话：显式 memory_add → 新会话首轮应注入记忆
```

## 验收要点（对齐禅道 T16）
- [ ] add/remove 成功，无残留
- [ ] dump-config 可见记忆插件行
- [ ] HMR 生效（如适用）
- [ ] 断网可用；记忆服务异常时 Agent 正常工作（fail-open）
- [ ] 记忆文件权限 0600


## 回归入口（v0.14.26+）
- `pnpm test`：smoke + render-xss（XSS 渲染守卫）
- `pnpm test:all`：再加 noise-gate + profile-aggregate


## 发布前检查（#150/#152）
```bash
pnpm build
npm pack --pack-destination artifacts
pnpm preflight artifacts/dsh-memory-<version>.tgz   # 期望输出 preflight: PASS
```
检查项：tgz 不含 .db/seed/wal、dist 完整、tgz 版本=仓库版本、src/scripts 无测试路径、全新临时库为空、当前库测试残留告警。
