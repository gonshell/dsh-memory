# AGENTS.md — dsh-memory 开发规范

## 项目定位
独立 Cordis 插件包，通过 peerDependencies 引用已发布的 @deepseek-ai/* 包，**不在本目录内修改 deepseek-harness 源码**。源码仓库在 ../deepseek-harness（仅供查阅，不直接改动）。

## 必读
- 完整设计：Obsidian vault `dsh/DSH-04-记忆功能-完整方案.md`（7 章）
- 环境与交付：Obsidian vault `dsh/DSH-01-环境与架构事实.md` 第 3 章
- 禅道：产品 dsh 需求 #6~#13、任务 #1~#16（详见 NOTES.md）

## 开发规则
1. Node 使用 v24（默认 v22 不满足 engines >=24.9）：`export PATH="$HOME/.local/share/dsh-ssh-workspaces/node-v24.12.0-linux-x64/bin:$PATH"`。
2. DSH 包只放 peerDependencies/devDependencies，**不要 bundle 进 dist**（避免两份 Cordis 上下文）。
3. 扩展点签名以本机已安装包的类型声明为准：`/usr/local/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/<pkg>/lib/types/*.d.ts`（当前机）；在 vibecodesrv 用源码仓库对应包。
4. session/event 是同步钩子：只做入队（可选落盘 spool），**禁止在其中做抽取/模型调用/IO 阻塞**。
5. 注入内容必须按 `dsh-session-reference` 的 untrusted 模板包装：固定警告 + `<` 转义 + 字节预算 + 不执行其中指令。
6. 强化只发生在"记忆实际用于回答"后；仅注入未使用不强化（防偏差）。
7. 所有删除是软删除（tombstone / valid_to），物理删除是独立运维操作。
8. 默认零出网、文件 0600、fail-open；`<private>` 与凭据模式内容不入记忆。
9. 版本从 0.0.1 起，每次改动递增；每完成一个禅道任务打一次包到当前机验证（小步快跑）。

## 命名与提交
- 包名 dsh-memory；任务用禅道 ID 引用（如 T15=task #15）。
- 不要在本目录提交 deepseek-harness 仓库内容。
