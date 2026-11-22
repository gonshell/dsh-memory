# TECH-17-33: 记忆面板 RPC 分发架构（Typert Gateway 正道）

> task: T17/T33（story #14/#17） | bug: #5/#7/#9/#32/#33 | status: approved
> zentao: task #17~#33 关联

## 背景
面板 RPC 通道经历三代演进，每代都被真机证据重塑。本方案为 v0.5.6+ 的终态架构。

## 演进史（三代）
1. **Fetch 精确路由**（v0.4.x）：`ctx.connection.fetch.register` 逐端点注册——空 payload 可靠，**带参 payload 真机挂起**（bugs #5/#7）
2. **rpc.intercept 尝试**（v0.4.4）：与 gateway 冲突 → **web 全崩**（bug #32）——彻底废弃
3. **Typert Gateway 分发**（v0.5.6+ 终态）：全部端点由 gateway interceptor 分发

## 终态架构（关键组件）
```
浏览器 client.tsx
  └─ ctx.connection.rpc.call('/api', 'dsh-memory/<ep>', wire)
       wire: {args:{input:{...}}}（带参）| {args:{}}（无参）
  ──→ dsh-api-gateway（/api interceptor 独占者）
       ├─ claimsEndpoint: ctx.typert.local.get('dsh-memory/<ep>')
       │    ↑ 来源：dsh-typert-loader 在宿主 realm 加载 ./typert artifact
       ├─ remoteRequest: 强校验 payload = {args}（恰好一键）
       ├─ resolveDescriptor: strict descriptor（zod codec 校验 args）
       └─ dispatchRpc → invokePrepared → ctx.get('memoryRemote').<method>(decoded)
  ──→ MemoryRemote extends TypertRemoteService（cordis Service）
       └─ encodeRpcResult → {ok:true,value} | {ok:false,error} → 浏览器
```

## 四个必须遵守的约束（每个都有真机事故背书）
1. **宿主注册**：descriptor 只能经 `./typert` artifact（typert-loader 宿主加载）注册——插件 fiber 内 `ctx.typert.local.register` 被 realm 隔离（gateway 看不到）。manifest 必须含 `model:{services:[],events:[],objects:[]}`（loader validateTypertManifest 必填）
2. **服务一致性**：`MemoryRemote extends TypertRemoteService`（cordis Service）——plain object provide 被 cordis 包装，`readBinding` 的 `value.service !== originalOf(receiver)` 必然失败
3. **inject 声明**：插件要访问 `ctx.typert` 必须在 inject 数组声明，否则 proxy 拒绝（静默失败）
4. **payload 形状**：无参端点 `{args:{}}`，带参 `{args:{input:{...}}}`（input = descriptor parameters[0].wire 名）

## 失败案例存档（为什么绕了这么多弯）
- v0.4.4 intercept：第二注册者 effect body 抛错 → fiber FAILED → web 崩（#32）
- v0.4.5~0.5.4：descriptor 命名空间 `memory/*` 与 client endpoint `dsh-memory/*` 错位 → claims 永远 miss（#33 前期）
- v0.5.5：plain object provide → readBinding 不一致（#33 中期）
- v0.5.8：manifest 缺 model → loader 拒绝（#33 后期）
- **教训**：每次"改不好"都因为对宿主机制的假设未验证——真机 diag 埋点（diag.ts）是破局手段

## 验证方式
- 本地：smoke.mjs（12 descriptors + codec 解码断言）
- 真机：diag.log（apply 全链路 + registry-check 自查）+ cookie/RPC curl 全套
