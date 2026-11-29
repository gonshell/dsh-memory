# 测试数据集 Seed 脚本

## 用途
为 dsh-memory 测试提供**独立、可重置、可复现**的数据集，替代长期累积的随机测试库。

## 层级
| 层 | 脚本 | 库 | 用途 |
|---|---|---|---|
| L1 功能 | `seed-feature.mjs` | `$DSH_MEMORY_DB` 指定 | 画像/噪声/合并/锚定/边界单场景 |
| L2 场景 | `seed-scenario.mjs` | 同上 | 原文校验(活跃会话)/项目画像/自动整理阈值 |

## 用法
```bash
# 在开发机（Node v24）
export PATH="$HOME/.local/share/dsh-ssh-workspaces/node-v24.12.0-linux-x64/bin:$PATH"
export DSH_MEMORY_DB=/tmp/dsh-test-feature/memory.db
node test/seed/seed-feature.mjs        # 重置并写入 L1
export DSH_MEMORY_DB=/tmp/dsh-test-scenario/memory.db
node test/seed/seed-scenario.mjs       # 重置并写入 L2
```

## 样本带期望
每条样本在脚本中标注 scenario/expect，便于测试脚本按场景取数。

## 注意
- 脚本会**清空目标库**（rm -f DB），只用于测试库，勿指向生产库。
- L2 的原文校验样本需要真实会话配套，脚本会创建会话并写入记忆。
