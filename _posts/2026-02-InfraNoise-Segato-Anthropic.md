---
title: Quantifying Infrastructure Noise in Agentic Coding Evals
date: 2026-02-01
category: note
tags: [智能体, 评测]
excerpt: 同一套 Agent 在 Terminal-Bench 2.0 上只改运行资源，解决率能相差 6 个百分点。分开检查容器故障与做题结果，附复测时要保留的配置记录。
cover: ../assets/covers/infra-noise.webp
cover_alt: 三列对齐的方波穿过一团紫橙色噪声，右侧脉冲出现错位和缺口。
cover_width: 1774
cover_height: 887
---

# Quantifying Infrastructure Noise in Agentic Coding Evals

## 基本信息
- **标题**: Quantifying Infrastructure Noise in Agentic Coding Evals
- **作者**: Gian Segato, Nicholas Carlini, Jeremy Hadfield, Mike Merrill, Alex Shaw
- **机构**: Anthropic
- 本站日期按旧笔记的归档月份保留。Anthropic [工程原文](https://www.anthropic.com/research/infrastructure-noise)发布于 2026 年 2 月 5 日。
- 2026 年 12 月 29 日复核了原文日期、CPU 与内存的限制方式，补充两段资源区间的实际差异和复测记录表。

## 一、研究背景与动机

在 [Terminal-Bench 2.0](2026-03-TerminalBench-Berkeley.html) 中，模型可以安装依赖、运行测试，再根据报错换一个实现。如果一个容器在安装阶段就因为内存不足被终止，这道题的零分应该怎样解释？

Terminal-Bench 2.0 为每道题指定了建议的 CPU 与内存配置。即使两个团队填写了完全相同的规格，运行平台对短时峰值的处理也可能不同。

Anthropic 团队在 Google Kubernetes Engine 上运行 Terminal-Bench 2.0 校准时，发现分数与官方排行榜不一致，基础设施错误率高达 **6%**，且大多数 Pod 错误与模型能力无关。这促使他们系统性地研究基础设施噪声对 Agent 基准评估的影响。

## 二、同一份资源规格，两种执行方式

在 Anthropic 的初始实验里，每道题的资源规格同时用于申请资源和限制用量。相比之下，官方排行榜采用的沙箱允许短时超额使用。把两边的模型和题目对齐后，仍要核对它们如何执行上限。

以 [Kubernetes 在 Linux 节点上的实现](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/)为例，调度器按资源请求量安排 Pod。CPU 用量受到上限约束时通常表现为限流。容器内存超限并遇到内存压力时，内核可能触发 OOM 终止。排查时要分别查超时、CPU 限流记录和内存终止原因。

## 三、研究团队如何做对照

### 3.1 先看两类结果

在同一个任务集上，一列记录因基础设施出错的比例，另一列记录通过验收的比例。避免一次崩溃只说明 Agent 可以继续尝试。它能否把多出来的时间用在正确方向上，需要看第二列。

### 3.2 实验设计

[原文的六组实验](https://www.anthropic.com/research/infrastructure-noise)固定 Claude 模型、Harness 和任务集，逐步从 1× 放宽到不设该项容器上限（Uncapped）。物理节点仍有资源上限。

### 3.3 跨基准验证（SWE-bench）

在 SWE-bench 上进行交叉实验，将 RAM 从基线变化到 5 倍，覆盖 227 个问题，每个 10 个样本。

### 3.4 跨模型复现

在不同 Anthropic 模型上复现核心发现，效应方向一致，量级随模型变化。

## 四、实验设计与结果

### 4.1 把错误率和成功率放在一起

| Terminal-Bench 2.0 的配置变化 | 基础设施错误率 | 任务成功率的变化 |
|---|---|---|
| 1× → 3× | 5.8% → 2.1%，p < 0.001 | 这一区间的变化没有达到统计显著，p = 0.40 |
| 3× → Uncapped | 2.1% → 0.5% | 提升接近 4 个百分点 |
| 1× → Uncapped | 5.8% → 0.5% | 合计提升 6 个百分点，p < 0.01 |

*表中列出原文报告的变化。不同区间的 p 值对应各自的指标，不能混用。*

### 4.2 哪些提升可以由少崩溃解释？

第一段里少了 3.7 个百分点的基础设施错误，成功率的变化却没能和噪声区分开。作者观察到，原先崩溃的尝试中，很多即使继续运行也难以交出正确结果。

第二段里基础设施错误再降 1.6 个百分点，成功率却提高了近 4 个百分点。新增的计算余量还可能改变 Agent 采用哪些办法。两项汇总值无法直接算出有多少题换了实现路线，要看同题两次运行的命令和验收记录。

### 4.3 SWE-bench 交叉验证

| 配置 | 分数变化 |
|------|---------|
| 5x vs 1x | 仅 +1.54 个百分点 |

SWE-bench 任务资源密集度较低，但资源分配仍非中性。

### 4.4 关键案例：bn-fit-modify

贝叶斯网络拟合任务：某些模型的默认策略是安装 pandas、networkx、scikit-learn 及其完整工具链。在宽裕限制下可行；在紧张限制下，Pod 在安装阶段就 OOM，还没写出任何解决代码。更精简的策略（用标准库从头实现数学计算）存在，但并非所有模型默认采用。

如果两套模型分别优先安装工具库和用标准库实现，改动内存上限就可能改变两套方案的相对表现。

### 4.5 其他可能的波动来源

- **时间限制**：某些配置下影响结果
- **集群健康、硬件规格、并发级别、出口带宽**：Agent 评估是端到端系统测试，任何组件都可能是混淆因素
- **时段效应**：观察到通过率随一天中的时间波动，可能源于 API 延迟随流量模式变化

## 五、自己的评测应该留多少余量？

我会先对同一批题做三次对照。第一组按当前限制运行，第二组只放宽内存，第三组只放宽 CPU。记录首次超限发生在哪一条命令，再把中途终止、正常结束但答错、通过验收三类结果分开。

如果放宽内存后，很多安装中断变成了正常结束但答错，说明环境更稳定了。若通过验收的题中出现了原来跑不完的测试套件，还要判断这条路径在目标部署环境里能否运行。文章中的 3× 是这批任务里观察到变化的位置，各平台都需要重新校准。

## 六、局限性与未来工作

### 局限性

1. **非 Claude 模型验证不充分**：趋势看起来对非 Claude 模型也成立，但尚未完成严格测试
2. **任务差异**。SWE-bench 的效应量比这组 Terminal-Bench 实验小，不能套用统一的资源倍数
3. **其他噪声源未完全量化**：API 延迟波动、时段效应等因素仅定性描述，未给出定量分析
4. **理想方案的实践障碍**：在相同硬件条件下运行评估最为理想，但公开评估中难以实现

### 未来方向

1. 基准维护者应将执行方法论与资源规格一同指定
2. 基准消费者应理解小分数差异携带的不确定性远超报告数字的精度所暗示
3. 将资源配置视为与 prompt 格式、采样温度同等的一级实验变量

## 七、领先两个百分点能说明什么？

原作者建议，在评测条件尚未对齐时，先谨慎看待小于 3 个百分点的排行榜差异。这是这组实验引出的经验提醒。统计显著性需根据任务数量、逐题分歧和重复测量估计。

## 复测时保留哪些记录

| 记录项 | 最小可比较信息 |
|---|---|
| 任务与软件 | 数据集版本、题目 ID、镜像摘要、模型快照、运行框架和工具版本 |
| 资源与调度 | CPU、内存的请求量和上限、节点、并行度、超时与重试策略 |
| 结果 | 每次尝试的通过状态、失败类型、退出码、资源峰值、运行时长 |
| 汇总 | 同题配对差值、重复次数、区间估计和失败计入分母的方式 |

可以优先检查在两组配置之间由失败变为成功的任务。把资源不足导致的中断和运行完成后未通过验收分开，再检查后者是否换了实现路线。

## 相关论文

- [SWE-bench: Can Language Models Resolve Real-World GitHub Issues?](https://arxiv.org/abs/2310.06770) — 本文核心验证基准之一
- [Terminal-Bench](https://www.tbench.ai/) — 本文主要研究对象，端到端评估 LLM 终端操作能力的基准
- [Holistic Evaluation of Language Models (HELM)](https://arxiv.org/abs/2211.09110) — LLM 评估方法论的经典框架
- [Scaling Managed Agents: Decoupling the Brain from the Hands](https://www.anthropic.com/research/managed-agents) — 同为 Anthropic 的 Agent 基础设施研究，互补视角
- [BigBench](https://arxiv.org/abs/2206.04615) — 大规模基准测试，静态评估的代表

## 参考文献

- [Terminal-Bench 2.0](https://arxiv.org/abs/2601.11868) — 终端 Agent 真实任务基准
- [Kubernetes：Pod 与容器资源管理](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/) — CPU、内存 requests 与 limits
- [GKE：调整容器资源 requests 与 limits](https://cloud.google.com/kubernetes-engine/docs/how-to/vertical-pod-autoscaling) — GKE 资源配置指南
- [NIST：二项分布置信区间](https://www.itl.nist.gov/div898/handbook/prc/section2/prc241.htm) — 单个比例的区间估计。同题重复尝试还要考虑相关性
