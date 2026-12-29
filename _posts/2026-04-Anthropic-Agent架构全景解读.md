---
title: Anthropic Agent 架构全景解读
date: 2026-04-01
category: longform
tags: [智能体, 工程架构]
excerpt: 在编辑代码后、运行测试前重启一个 Agent，哪些状态还能找回来？沿着一次仓库修改，区分 Claude API、Agent SDK、托管服务和应用各自的职责。
cover: ../assets/covers/agent-architecture.webp
cover_alt: 橙色事件序列穿过工具循环和两段分开的执行网格，延续到画面两端。
cover_width: 1774
cover_height: 887
---

# Anthropic Agent 架构全景解读

一次代码编辑任务中，模型提出读文件，应用决定能否执行，执行环境返回内容，下一轮模型才看见结果。要弄清任务中断后还能恢复什么，先把这几个边界分开。

| 讨论对象 | 负责的部分 | 要单独检查的条件 |
|---|---|---|
| [Claude API 的工具调用](https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview) | 传递工具定义、调用请求和结果 | 使用客户端工具时，应用负责实际执行 |
| [Claude Agent SDK](https://platform.claude.com/docs/en/agent-sdk/overview) | 提供运行循环、工具、权限与钩子等封装 | 版本、运行时、配置和工作目录 |
| [Managed Agents 的工程实现](https://www.anthropic.com/research/managed-agents) | 托管会话、控制循环与沙箱的解耦 | 文中描述的是 2026 年 4 月 8 日披露的系统设计 |
| 本文的示意实现 | 把日志、记忆和工具串成一个仓库编辑例子 | 函数名与流程图用于解释职责，实际接口以相应版本的文档为准 |

*2026-12-29 修订。区分托管服务、SDK 和客户端的职责，更新上下文与记忆的说明。*

---

## 一、从 LLM 到 Agent：到底多了什么？

一个裸 LLM 只能做一件事：**给定输入，生成输出**（`prompt → completion`）。

```
用户: "巴黎天气如何？"
LLM:  "巴黎今天15°C，多云转晴。"
```

Agent 在此基础上加了三样东西：

| 增量能力 | 作用 | 类比 |
|----------|------|------|
| **工具调用（Tool Use）** | LLM 不只是说话，还能"动手"——读写文件、执行命令、搜索网页 | 给盲人一根手杖 |
| **自主循环（Agentic Loop）** | 不再一问一答，而是"思考→选工具→执行→观察→再思考"反复迭代 | 从"问答模式"变成"项目经理模式" |
| **状态管理（Session）** | 跨轮次记忆执行历史、中间结果、用户偏好 | 从"无状态 HTTP"变成"有状态 Session" |

这三样东西不是独立拼装的，它们被**Harness** 统一管理。下面逐层展开。

---

## 二、Harness：到底什么意思？

### 2.1 一句话定义

**Harness 是把裸 LLM 包装成自主 Agent 的全部运行时代码。**

它不是一个函数或一个类，而是一整套基础设施的统称。类比：HTTP 服务器不是某个函数，而是监听端口、解析请求、路由分发、返回响应的整个运行时。

### 2.2 托管服务怎样组织控制循环

在 [Anthropic 的工程文章](https://www.anthropic.com/research/managed-agents) 中，Harness 负责调用模型、路由工具请求。团队将需要持久保存的状态放入独立的会话日志，这样控制循环可以重启。

### 2.3 Harness 包含哪些子模块？

```
┌─────────────────────────── Harness ───────────────────────────────────┐
│                                                                       │
│  ┌─────────────────────────────────────────────────────────────────┐ │
│  │                  Agentic Loop（智能体循环）                      │ │
│  │                                                                  │ │
│  │  ┌──────────┐    ┌──────────┐    ┌──────────┐    ┌──────────┐  │ │
│  │  │  Think   │ →  │  Select  │ →  │ Execute  │ →  │ Observe  │  │ │
│  │  │  推理    │    │  选工具   │    │  执行    │    │  观察结果 │  │ │
│  │  └──────────┘    └──────────┘    └──────────┘    └──────────┘  │ │
│  │       ↑                                                │        │ │
│  │       └──────────── 继续循环 / 结束 ────────────────────┘        │ │
│  └─────────────────────────────────────────────────────────────────┘ │
│                                                                       │
│  ┌────────────────┐  ┌──────────────┐  ┌──────────────────────────┐  │
│  │ Tool Registry   │  │ Permission    │  │ Hooks                    │  │
│  │ 工具注册与路由   │  │ 权限边界控制   │  │ 生命周期中间件           │  │
│  └────────────────┘  └──────────────┘  └──────────────────────────┘  │
│                                                                       │
│  ┌────────────────┐  ┌──────────────┐  ┌──────────────────────────┐  │
│  │ Context Mgmt    │  │ Subagent Mgmt │  │ Session I/O              │  │
│  │ 上下文管理       │  │ 子 Agent 调度  │  │ 会话日志读写             │  │
│  └────────────────┘  └──────────────┘  └──────────────────────────┘  │
│                                                                       │
│  ┌──────────────────────────────────────────────────────────────────┐│
│  │ Memory（记忆模块）                                                 ││
│  └──────────────────────────────────────────────────────────────────┘│
└───────────────────────────────────────────────────────────────────────┘
```

### 2.3.1 Agentic Loop（智能体循环）

下面用客户端文件工具演示一个同步循环。分支依据 [Messages API 的停止原因](https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons)选取，只列这次编辑常用的几种情况。

| 返回值 | 应用接下来做什么 |
|---|---|
| `tool_use` | 检查权限，执行相应客户端工具，按调用 ID 传回结果 |
| `pause_turn` | 服务端工具循环达到本轮上限，带回已收到的助手内容继续请求 |
| `max_tokens` | 检查是否截断了工具参数。缺少完整参数时先处理截断，再决定是否重试 |
| `end_turn` | 模型结束这轮回复。应用仍要核对任务验收结果，以及是否还有未完成的异步操作 |

例如，模型在最后一句说“测试已经运行”，日志却没有对应工具的退出码。此时只能确认回复结束，不能由停止原因推断出测试通过。

### 2.3.2 Tool Registry（工具注册与路由）

管理和路由所有可用工具。工具分为两类：

**内置工具（Built-in Tools）：**

| 工具 | 能力 | 执行位置 |
|------|------|----------|
| Read | 读取文件 | 客户端 |
| Write | 创建文件 | 客户端 |
| Edit | 精确编辑文件 | 客户端 |
| Bash | 执行 shell 命令 | 客户端 |
| Glob | 按模式查找文件 | 客户端 |
| Grep | 按内容搜索文件 | 客户端 |
| WebSearch | 搜索互联网 | 服务端 |
| WebFetch | 抓取网页内容 | 服务端 |
| Code Execution | 在沙箱中执行代码 | 服务端（Anthropic 容器） |
| Agent | 派生子 Agent | Harness 内部 |

**外部工具（MCP Tools）：**

通过 MCP（Model Context Protocol）协议接入的第三方工具，如 Playwright（浏览器自动化）、数据库连接器等。统一接口：

```
execute(name, input) → string
```

Harness 不知道工具背后的实现是什么——容器、手机、还是 Pokemon 模拟器，对它来说都只是一个 `name + input → output` 的调用。

### 2.3.3 Permission System（权限系统）

在 Agentic Loop 中插入安全检查点，防止 Agent 做出危险操作：

```
Agent 请求执行 "rm -rf /tmp/project"
      ↓
Permission System 检查
      ↓
  该操作是否在 allowed_tools 中？
      ├── 是 → 自动批准执行
      └── 否 → 根据 permission_mode 决定：
            ├── "default" → 弹窗让用户确认
            ├── "plan" → 拒绝（只规划不执行）
            └── "bypassPermissions" → 跳过（仅限可信环境）
```

工程文章中的安全设计更进一步：凭证与执行环境隔离，Agent 永远不直接接触敏感 Token。

### 2.3.4 Hooks（钩子 / 中间件）

在 Agentic Loop 的关键节点插入自定义逻辑，类似 Web 框架的 middleware：

```
用户提交 Prompt
    ↓
[UserPromptSubmit hook] ← 可以修改/拒绝用户输入
    ↓
Claude 推理中...
    ↓
Claude 决定调用工具
    ↓
[PreToolUse hook] ← 可以拦截/修改工具调用
    ↓
执行工具
    ↓
[PostToolUse hook] ← 可以记录审计日志
    ↓
工具结果返回给 Claude
    ↓
... 继续循环 ...
```

可用 hook 事件：`PreToolUse`、`PostToolUse`、`PostToolUseFailure`、`UserPromptSubmit`、`Stop`、`SubagentStart`、`SubagentStop`、`PreCompact` 等。

### 2.3.5 Context Management（上下文管理）

[上下文容量](https://platform.claude.com/docs/en/build-with-claude/context-windows)随模型与配置变化。历史越长，越需要给工具结果和新输出留出位置。

- 应用可以压缩旧消息。需要继续使用的摘要和工具状态要能随下一轮请求恢复。
- 前缀缓存可以复用相同前缀的计算，无法扩大模型本身的上下文容量。
- Managed Agents 另存 Session Log，控制循环按需读取相关事件。

### 2.3.6 Subagent Management（子 Agent 管理）

主 Agent 可以 spawn 子 Agent 处理独立子任务：

```
主 Agent: "Review 这个代码库"
    ↓
spawn code-reviewer agent（独立 prompt + 工具集 + 权限）
    ↓
子 Agent 独立执行 Agentic Loop
    ↓
返回审阅结果给主 Agent
```

子 Agent 的提示和工具权限取决于 SDK 与应用配置。工程文章还讨论了执行环境的交接。是否共享一个工作目录、如何隔离并发写入，要看具体实现。

### 2.3.7 会话日志的读写

以下是说明职责的伪代码。

```
emitEvent(sessionId, event)  → 写入一条事件
getSession(sessionId)        → 读取完整日志
getEvents(sessionId, start, end) → 按位置切片读取
wake(sessionId)              → 从最后事件恢复执行
```

在这个示意实现里，控制循环把完成的工具调用和返回值写入会话日志。能恢复到哪一步取决于实际落盘的事件。日志能描述一次文件修改，文件内容还需要工作区持久化或另行恢复。

### 2.3.8 Memory（记忆模块）

Memory 是 Harness 中一个特殊的横切模块，它让 Agent 具备**跨会话的持久化记忆**。

**与 Session 的区别：**

| 维度 | Session | Memory |
|------|---------|--------|
| 内容 | 某次任务中的操作与工具返回 | 需要跨任务复用的信息 |
| 写入方式 | 运行时按事件记录 | 按记忆策略选择与写入 |
| 读取方式 | 按事件位置恢复 | 显式调用工具，或由应用选择性加载 |

以 [Claude API 的 Memory 工具](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool) 为例，工具在客户端执行。模型可以请求读取和修改文件，应用负责存储、权限与隔离。一次任务结束后，还要由应用保存相应内容，后续会话才能继续读取。启动时预加载哪些记忆，取决于产品设计。

Memory tool（`memory_20250818`）提供的操作：`view`、`create`、`str_replace`、`insert`、`delete`、`rename`——本质上是一个文件系统 CRUD 接口，但语义上是"Agent 的长期记忆"。

---

## 三、三大抽象：Session / Harness / Sandbox

工程文章将整个 Agent 系统提炼为三个核心抽象。它们之间的关系：

```
┌─────────────────────────────────────────────────────────────────┐
│                        Session（追加日志）                        │
│                                                                  │
│  event_1 → event_2 → event_3 → ... → event_n                   │
│                                                                  │
│  持久化、可恢复、可切片查询。存储在 Harness 之外。                   │
└──────────────────────────┬──────────────────────────────────────┘
                           │ 读写
                           ↓
┌─────────────────────────────────────────────────────────────────┐
│                        Harness（无状态循环）                       │
│                                                                  │
│  调用 Claude → 路由工具 → 写入事件 → 读取事件 → 循环              │
│                                                                  │
│  无状态、可重启、可水平扩展。                                      │
└──────────────────────────┬──────────────────────────────────────┘
                           │ execute(name, input) → string
                           ↓
┌─────────────────────────────────────────────────────────────────┐
│                      Sandbox（可替换执行环境）                     │
│                                                                  │
│  容器、手机、Pokemon 模拟器...Harness 不关心具体是什么。            │
│                                                                  │
│  可替换、可扩展、可多实例。                                        │
└─────────────────────────────────────────────────────────────────┘
```

**设计哲学**：对接口形状保持固执（opinionated），对接口背后的实现保持开放。

| 抽象 | 一句话 | 关键特性 | 类比 |
|------|--------|----------|------|
| Session | 发生的一切的追加日志 | 持久化、可恢复 | Git 的 commit log |
| Harness | 调用 Claude 并路由工具的循环 | 无状态、可重启 | HTTP 服务器 |
| Sandbox | 代码和文件编辑的执行环境 | 可替换、可扩展 | Docker 容器 |

---

## 四、概念边界辨析

### 4.1 Harness vs LLM

```
LLM:        "给定这个 prompt，生成下一个 token"
Harness:    "让 LLM 在循环中自主工作，直到任务完成"
```

LLM 是大脑，Harness 是中枢神经系统。没有 Harness，LLM 只能一问一答；有了 Harness，LLM 能自主规划和执行多步任务。

### 4.2 Harness vs Agentic Loop

```
Agentic Loop:  循环本身（while + API 调用 + 工具执行）
Harness:       循环 + 权限 + Hooks + 上下文管理 + 会话管理 + 记忆 + ...
```

Agentic Loop 是 Harness 的**核心子模块**，但不是全部。Harness 包含 Loop 以及支撑 Loop 运转的所有基础设施。

### 4.3 Harness vs Tool Use

```
Tool Use:  LLM 选择调用工具的能力（API 层面的 feature）
Harness:   管理工具注册、路由、权限、执行、结果回收的全套机制
```

Tool Use 是 LLM 的一种能力（类似于"人类会使用锤子"），Harness 是让这种能力系统化运作的管理框架（类似于"工厂里管理所有工具的工具房 + 使用规范 + 安全培训"）。

### 4.4 Session vs Memory vs Context Window

```
Context Window:  一轮调用中可用的上下文，容量取决于模型
Session:         可持续追加的会话历史，总长度可能超过单次调用容量
Memory:          跨多次会话持久化的结构化知识
```

三者的关系：
- Context Window 包含这次推理实际读到的内容
- Session 保留应用或托管服务已记录的会话事件
- Memory 可以存储跨会话需要复用的项目约定

### 4.5 Tool Use vs MCP vs Custom Tools

```
Tool Use:        通用概念——LLM 调用外部函数的能力
MCP:             协议标准——定义工具如何暴露给 LLM 的统一协议
Custom Tools:    具体实现——通过 @tool 装饰器或 Zod schema 定义的具体工具函数
```

- Tool Use 是"能做什么"（能力）
- MCP 是"怎么做"（协议）
- Custom Tools 是"做什么"（具体工具）

### 4.6 Subagent vs Tool

```
Tool:     一个函数调用——输入参数，返回结果（同步、原子）
Subagent: 一个完整的 Agent——有自己的 Loop、工具集、多轮推理（异步、复杂）
```

Tool 是"做事"，Subagent 是"负责一个子项目"。当你需要并行处理多个独立子任务时，用 Subagent；当只需要一个简单的函数调用时，用 Tool。

---

## 五、端到端数据流

下面是一种示意实现。假设应用已配置记忆加载与权限检查，实际调用顺序需按所用 SDK 验证。

```
用户输入: "帮我重构这个项目的认证模块"
    │
    ↓
[Session I/O] 创建新 Session，记录用户输入事件
    │
    ↓
[Memory] 加载相关记忆（用户偏好 Python、上次重构的笔记...）
    │
    ↓
[Context Mgmt] 组装 system prompt + 记忆 + 工具定义 → 发送给 Claude
    │
    ↓
[Agentic Loop] ──────────────────────────────────────────────
    │                                                         │
    │  [LLM] Claude 推理："先读 auth 模块的代码"                │
    │       ↓                                                  │
    │  [Tool Registry] 路由到 Read 工具                        │
    │       ↓                                                  │
    │  [Permission] "Read" 在 allowed_tools 中 → 批准          │
    │       ↓                                                  │
    │  [Hooks] PreToolUse: 记录审计日志                         │
    │       ↓                                                  │
    │  [Sandbox] 读取 auth.py 文件内容                          │
    │       ↓                                                  │
    │  [Hooks] PostToolUse: 日志记录完成                        │
    │       ↓                                                  │
    │  [Session I/O] 记录工具调用和结果事件                      │
    │       ↓                                                  │
    │  [Context Mgmt] 将结果追加到消息列表，检查是否需要 compaction│
    │       ↓                                                  │
    │  [LLM] Claude 推理："需要拆分为多个文件，spawn 子 agent"   │
    │       ↓                                                  │
    │  [Subagent Mgmt] 启动 code-reviewer 子 Agent              │
    │       ↓                                                  │
    │  ... 继续循环直到 Claude 返回 end_turn ...                 │
    │                                                         │
    ↓                                                         │
[Memory] Agent 主动保存重构经验到记忆文件
    │
    ↓
[Session I/O] 记录最终结果，标记 Session 完成
    │
    ↓
返回结果给用户
```

---

## 六、怎样验证会话是否真的恢复了

假设应用已经修改了文件，尚未运行测试便重启。把同一个会话交给新进程，分别检查三个结果。

1. 日志能否读出上次编辑的是哪个文件、哪段内容？
2. 新沙箱里的文件是否已经包含该改动，还是需要恢复工作区？
3. 如果日志只记了“准备跑测试”，新进程会重新执行，还是把它当成已通过？

第一项验证事件持久化，第二项检查工作区，第三项检查执行状态。即使模型可以复述上轮操作，也要核对磁盘和测试退出码。

## 参考文献

- [Scaling Managed Agents: Decoupling the Brain from the Hands](https://www.anthropic.com/research/managed-agents) — Anthropic, 2026.04
- [Building Effective Agents with Claude](https://www.anthropic.com/research/building-effective-agents) — Anthropic, 2024.12
- [Claude 3.7 Sonnet and Claude Code](https://www.anthropic.com/news/claude-3-7-sonnet) — Anthropic, 2025.02
- [ReAct: Synergizing Reasoning and Acting in Language Models](https://arxiv.org/abs/2210.03629) — Agentic Loop 的理论基础
- [MCP (Model Context Protocol)](https://modelcontextprotocol.io/) — 工具接入协议
- [Claude Agent SDK Python](https://github.com/anthropics/claude-agent-sdk-python) — SDK 实现
- [Claude Agent SDK TypeScript](https://github.com/anthropics/claude-agent-sdk-typescript) — SDK 实现
