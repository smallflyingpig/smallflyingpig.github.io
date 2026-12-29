---
title: Scaling Managed Agents: Decoupling the Brain from the Hands
date: 2026-02-01
category: note
tags: [智能体, 工程架构]
excerpt: 托管 Agent 把容器启动推迟到第一次工具调用后，用户为何更早看到输出？沿着同一条测试请求，区分会话恢复、沙箱重建与任务完成时间。
cover: ../assets/covers/managed-agents.webp
cover_alt: 紫色轨道和蓝色执行单元分置两侧，金色双线上的方块表示跨边界传递的消息。
cover_width: 1774
cover_height: 887
---

# Scaling Managed Agents: Decoupling the Brain from the Hands

## 基本信息
- **标题**: Scaling Managed Agents: Decoupling the Brain from the Hands
- **作者**: Lance Martin, Gabe Cemaj, Michael Cohen
- **机构**: Anthropic
- 本站日期按旧笔记的归档月份保留。Anthropic [工程原文](https://www.anthropic.com/research/managed-agents)发布于 2026 年 4 月 8 日。
- 2026 年 12 月 29 日复核了原文日期、凭证隔离的范围和首 token 延迟的口径。下文的接口写法沿用工程文章中的示意，具体调用请查文末的产品文档。

## 一、研究背景与动机

Agent 系统设计中存在一个反复出现的核心问题：**Harness（控制框架）会编码关于模型能力局限性的假设，而这些假设随着模型能力提升而过时（go stale）**。

典型案例：Claude Sonnet 4.5 表现出"上下文焦虑"——在接近上下文窗口限制时过早结束任务。为此，Harness 中加入了上下文重置机制。但当同一个 Harness 用于 Claude Opus 4.5 时，这种行为已完全消失，重置机制反而成了不必要的开销。

这引出了一个更深层的架构问题：如何设计一个能超越特定模型实现、适应未来模型能力演化的 Agent 系统？

## 二、核心贡献

1. **提出"脑手分离"架构范式**：将 Agent 的 Brain（推理）、Hands（执行）、Session（状态）解耦为独立接口，各组件可独立替换和故障恢复
2. **设计面向未来的稳定接口**：借鉴操作系统虚拟化硬件的思路（process、file 抽象），定义了 Session、Harness、Sandbox 三大抽象，使其能适应未知模型的未来需求
3. **实现凭证隔离的安全边界**：通过 Auth-bundled-with-resources 和 Vault-stored credentials 两种模式，让 Git 与 MCP 的调用路径不必把长期访问令牌交给模型
4. **将 Session 作为外部上下文对象**：把历史事件保存在模型窗口之外，按位置检索当前需要的片段
5. **报告首 token 延迟变化**：解耦后 p50 TTFT 降低约 60%，p95 TTFT 降低超过 90%

## 三、方法详解

### 3.1 设计哲学：为未知的程序而设计

核心类比来自操作系统设计：操作系统通过将硬件虚拟化为 *process* 和 *file* 等抽象，使 `read()` 命令在 1970 年的磁盘和现代 SSD 上工作方式完全一致。

Managed Agents 将同样的模式应用于 Agent 组件虚拟化：

| 抽象 | 定义 | 关键特性 |
|------|------|----------|
| **Session** | 发生的一切的追加日志 | 持久化、可恢复 |
| **Harness** | 调用 Claude 并路由工具调用的循环 | 无状态、可重启 |
| **Sandbox** | 代码和文件编辑的执行环境 | 可替换、可扩展 |

**核心原则**：对接口形状保持固执（opinionated），对接口背后的实现保持开放。

### 3.2 从"宠物"到"牲畜"的架构演进

**初始架构（单容器耦合）**：Session、Harness、Sandbox 全部运行在一个容器中。优势是直接系统调用，无需服务边界设计；但形成了"宠物"——一个不可丢失的手工照料实例。

**问题**：
- 会话依赖原容器存活，无响应容器可能需要人工修复
- 调试几乎不可能——只有 WebSocket 事件流，无法定位故障位置
- 基础设施锁定——需要访问 VPC 的客户必须网络对等或自行运行 Harness

**解耦架构**：将 Brain、Hands、Session 分离为独立接口，各自可独立故障和替换。

### 3.3 Harness 离开容器

Harness 不再驻留在容器内，而是将容器当作工具调用：`execute(name, input) → string`。

容器变成"牲畜"——如果容器死亡，Harness 将失败作为工具调用错误捕获并返回给 Claude，新容器可通过 `provision({resources})` 初始化。

### 3.4 Harness 自身的故障恢复

Harness 本身也变成了"牲畜"。由于 Session Log 驻留在 Harness 之外，Harness 内部不需要任何可存活状态。恢复机制：
- `wake(sessionId)` — 重启一个新的 Harness
- `getSession(id)` — 检索事件日志
- `emitEvent(id, event)` — 在 Agent 循环中持久记录事件

新的 Harness 依据已持久化的事件重新构造上下文。如果上一条命令已经执行但结果没有写入日志，恢复时仍需核实文件和外部系统的状态。

### 3.5 安全边界：凭证隔离

耦合设计中，Claude 生成的不可信代码与凭证运行在同一容器中。Prompt 注入可诱导 Claude 读取自身环境变量，提取 Token 来生成无限制会话。

**两种凭证隔离模式**：

1. **Auth 捆绑于资源**：以 Git 为例，每个仓库的访问 Token 在 Sandbox 初始化时用于 clone 仓库并配置本地 git remote，`push`/`pull` 无需 Agent 接触 Token
2. **Vault 存储凭证**：对于通过 MCP 的自定义工具，OAuth Token 存储在安全 Vault 中。Claude 通过专用代理调用 MCP 工具，代理使用 Session Token 从 Vault 获取凭证进行外部调用，Harness 永远看不到凭证

### 3.6 Session 不是 Claude 的上下文窗口

长时任务经常超出上下文窗口长度。传统方法（压缩/记忆工具/上下文裁剪）都涉及关于保留什么内容的不可逆决策，且难以预测未来回合需要哪些 Token。

Managed Agents 中，**Session Log 作为持久化的上下文对象存在于上下文窗口之外**。`getEvents()` 接口允许 Brain 灵活查询事件流的位置切片：
- 从上次停止阅读的位置继续
- 回退查看特定时刻前的上下文
- 重新阅读特定动作前的上下文

获取的事件可在 Harness 中转换后再传入 Claude 的上下文窗口，支持 prompt cache 优化、上下文工程等操作。分离确保了 Session 中的持久化可恢复上下文存储，同时将任意的上下文管理推入 Harness——因为未来模型的具体需求是不可预测的。

### 3.7 多脑多手

**多脑（Many Brains）**：
- 解耦解决了客户 VPC 访问问题——不再需要网络对等
- 性能提升显著：推理在拉取待处理事件后立即开始，容器按需供给
  - p50 TTFT 降低约 **60%**
  - p95 TTFT 降低超过 **90%**
- 扩展到多脑 = 启动多个无状态 Harness，按需连接 Hands

**多手（Many Hands）**：
- 每个 Brain 可连接多个 Hands，Claude 推理多个执行环境并决定工作路由
- 早期模型无法处理，单容器即可；随智能提升，单容器成为瓶颈
- 统一接口 `execute(name, input) → string` 支持任何自定义工具、MCP Server 或 Anthropic 自有工具
- Harness 不知道 Sandbox 是"容器、手机还是 Pokémon 模拟器"
- Brain 之间可互相转移 Hands

## 四、原文报告的延迟和架构变化

### 性能优化结果

| 指标 | 改善幅度 |
|------|----------|
| p50 TTFT（首 Token 时间） | 降低约 60% |
| p95 TTFT | 降低超过 90% |

### 架构对比

| 维度 | 耦合架构（单容器） | 解耦架构 |
|------|-------------------|----------|
| 故障恢复 | 手工修复容器 | 自动捕获错误、重新供给 |
| 调试能力 | 仅 WebSocket 事件流 | 组件独立可观测 |
| VPC 访问 | 需网络对等 | 直接连接 |
| 凭证安全 | 同容器运行风险 | Vault 代理隔离 |
| 扩展模式 | 单实例瓶颈 | 多脑多手弹性扩展 |
| TTFT 开销 | 全量容器启动成本 | 按需供给、即时推理 |

## 五、换成独立组件后，哪些问题还在？

- **故障恢复。** 替换执行进程依赖会话日志可读。存储服务故障、事件漏写和重复执行仍要各自处理。
- **上下文容量。** 历史可以比窗口长，本次推理仍受模型容量约束。能否从日志里取回关键事件，会直接影响后续决策。
- **凭证隔离。** 代理保管令牌可以降低凭证直接泄露的风险。已授权的操作仍可能被误用，具体工具还需要权限和审批检查。

## 六、局限性与未来工作

### 文章未深入讨论的局限

1. **多脑协调的复杂性**：多个 Brain 之间如何协调共享状态、避免冲突，文章仅提到"可转移 Hands"但未详述协调机制
2. **Session Log 的查询效率**：长时间任务的 Session Log 可能非常庞大，`getEvents()` 的性能特征和优化策略未讨论
3. **多手场景的认知负荷**：Claude 需要推理多个执行环境并决定工作路由，这对模型能力的更高要求可能成为新的瓶颈
4. **安全边界的新风险**：Vault proxy 本身成为新的攻击面，其安全性假设未深入分析

### 未来方向

1. 适应更智能模型的多脑多手编排策略
2. 更精细的上下文工程和 Prompt Cache 优化
3. 支持 Claude Code 和特定领域 Agent Harness 的多样化接入

## 七、个人思考

### 核心洞见
用同一套 Harness 换模型时，我会先列出为了旧模型增加的补偿措施。比如为控制上下文长度而强制重置，对照一次重置前后的完成率、重复读取量和错误恢复情况，就能判断这段逻辑是否值得保留。

### 与相关工作的联系
- 与微服务架构的"数据库每服务一个"原则类似，解耦的本质是消除共享状态带来的耦合
- Session Log 作为外部上下文对象的设计，与 Event Sourcing 模式异曲同工——用事件序列替代可变状态
- 安全边界的 Vault 代理模式，与零信任架构中的"永不信任，始终验证"原则一致

### 对 Agent 系统设计的启示
1. **接口优于实现**：定义稳定的接口形状，允许实现自由演化
2. **无状态优先**：将状态外置到持久化存储，使计算组件可随时替换
3. **安全从架构入手**：凭证隔离应作为架构约束而非补丁
4. **面向扩展设计**：假设未来的模型比现在更强，系统不应因模型能力提升而产生冗余开销

## 首个 token 提前了，交付时间呢？

比较同一条“解释需求，如果有必要就运行测试”的请求。下表按[原文对按需启动容器的说明](https://www.anthropic.com/research/managed-agents)重排两条时序。

| 观察点 | 先启动容器 | 按需准备沙箱 |
|---|---|---|
| 开始推理之前 | 等待包含控制循环的环境可用 | 拉取会话事件后可以开始推理 |
| 发出第一段解释 | 已承担环境启动开销 | 可能还没有申请执行环境 |
| 需要运行测试时 | 环境已经可用 | 此时可能需要等待容器 |
| 完成请求 | 等待工具与模型后续处理 | 也要等待工具与模型后续处理 |

文中 p50 和 p95 的下降指首 token 等待时间。要判断交付是否更快，可以把无需工具、立即调用工具、推理多轮后才调用工具的请求分开，同时记录首 token、首次工具结果和任务完成三个时间点。原文报告了两个分位数的相对变化，无法据此还原每条请求的耗时。

## 相关论文

- [Constitutional AI: Harmlessness from AI Feedback](https://arxiv.org/abs/2212.08073) — Anthropic 对齐方法论，Agent 安全的基础
- [Toolformer](https://arxiv.org/abs/2302.04761) — LLM 自学使用工具，Agent 工具使用的早期探索
- [ReAct](https://arxiv.org/abs/2210.03629) — 推理+行动的 Agent 范式，Harness 设计的理论基础
- [Reflexion](https://arxiv.org/abs/2303.11366) — Agent 自我反思，Session Log 设计的相关思路
- [MCP (Model Context Protocol)](https://modelcontextprotocol.io/) — Anthropic 提出的工具接入协议，与本文 MCP 工具集成直接相关

## 参考文献

- [Operating Systems: Three Easy Pieces](https://pages.cs.wisc.edu/~remzi/OSTEP/) — 操作系统虚拟化设计的经典参考
- [Event Sourcing Pattern](https://martinfowler.com/eaaDev/EventSourcing.html) — 与 Session Log 设计思路一致
- [Managed Agents Documentation](https://platform.claude.com/docs/en/managed-agents/overview) — Anthropic 官方文档
