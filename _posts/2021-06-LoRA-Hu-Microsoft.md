---
title: LoRA: Low-Rank Adaptation of Large Language Models
date: 2021-06-01
category: note
tags: [参数高效微调, LoRA]
excerpt: LoRA 的摘要说参数少了一万倍，表 4 却能算出约 3.7 万倍。用 GPT-3 的层数、秩和目标矩阵复算两档预算，区分参数量、显存、吞吐和部署开销。
cover: ../assets/covers/lora.webp
cover_alt: 一窄列和一薄行分列大幅点阵的左侧和上方，表示两个低秩因子生成完整尺寸的更新。
cover_width: 1774
cover_height: 887
---

# LoRA: Low-Rank Adaptation of Large Language Models

[Hu 等人的原论文](https://arxiv.org/abs/2106.09685)里，有两组看上去不一致的数字。摘要说可训练参数约减少一万倍，[表 4](https://arxiv.org/pdf/2106.09685#page=8) 中 GPT-3 从 175,255.8M 到 4.7M，直接相除却约为 3.7 万倍。读这个结果，要把秩、适配的投影和计量对象放在同一行。

## 一、先分清三笔开销

1. 每个任务要学习多少个参数？这决定了增量权重和相应优化器状态的大小。
2. 训练时需要多少显存？冻结的基座仍要做前向，激活、临时缓冲和分片方式都影响峰值。
3. 部署时多花多少时间？把固定任务的增量合并进基座，可以省去额外分支。若需要同时服务不同适配器，还要看批处理和切换机制。

[第 4.2 节](https://arxiv.org/pdf/2106.09685#page=5)在 GPT-3 175B 上报告，训练显存从 1.2 TB 降到 350 GB。该段另举了只适配 Q、V 两个投影且秩为 4 的例子，单个任务的检查点由 350 GB 缩到约 35 MB。后者约差一万倍，推理仍需共享的基座权重。

## 二、低秩参数化改变了哪些变量？

对于预训练权重矩阵 W₀ ∈ ℝ^(d×k)，LoRA 将其更新约束为低秩分解形式：

$$h = W_0 x + \frac{\alpha}{r}BAx$$

其中

- B ∈ ℝ^(d×r)，A ∈ ℝ^(r×k)，秩 r ≪ min(d, k)
- **W₀ 被冻结**，不接收梯度更新
- A 和 B 包含可训练参数
- A 使用随机高斯初始化，**B 初始化为零**，确保训练开始时 ΔW = BA = 0

把比例因子吸收到增量矩阵记号里，下面用 ΔW 表示缩放后的乘积。不要在合并权重时把缩放乘两次。

### 训练目标

对于生成任务，可以把增量参数写进条件对数似然。

$$\max_{\Theta} \sum_{(x,y) \in Z} \sum_{t=1}^{|y|} \log p_{\Phi_0 + \Delta \Phi(\Theta)}(y_t | x, y_{<t})$$

这里在给定输入和已有回答前缀时，累加正确后续 token 的条件对数概率。

全量微调更新预训练权重本身。LoRA 固定基座，用两个小矩阵表示增量。增量矩阵与原矩阵的形状相同，但描述它只需 $r(d+k)$ 个参数。这里限制的是更新方向的秩，无法据此推断预训练权重本身也低秩。

## 三、4.7M 和 37.7M 是怎样算出来的？

取 GPT-3 175B 的 96 层、隐藏维度 12,288。每层适配 Q 和 V 两个方阵，每个方阵有两个低秩因子。下式中的四个乘数依次是层数、投影数、低秩因子对应的输入维度与输出维度之和以及秩。

$$N=96\times 2\times(12{,}288+12{,}288)\times r$$

| 秩 | 按形状计算的参数量 | 表 4 标注值 | 相对全量微调的缩减倍数 |
|---:|---:|---:|---:|
| 1 | 4,718,592 | 4.7M | 约 3.7 万倍 |
| 8 | 37,748,736 | 37.7M | 约 4,600 倍 |

上表是一种手算方式。对应 4.7M 这一档，[附录第 20 页](https://arxiv.org/pdf/2106.09685#page=20)还列出了只更新 V、取秩 2 的做法。两种方法花费同样的参数预算，允许改变的子空间却不同。

原文对 37.7M 还有一处出入。附录第 20 页把 Q、K、V、O 四个投影各取秩 2 也列为 37.7M。按上式把投影数改成 4，代入秩 2 得到 18,874,368。再看[表 15 的逐配置结果](https://arxiv.org/pdf/2106.09685#page=23)，四个投影各取秩 2 对应表中的 18.8M，秩 4 才对应 37.7M。复现时我会依据矩阵形状和表 15 来选配置。

吞吐需要单独测量。[第 5 页脚注 5](https://arxiv.org/pdf/2106.09685#page=5)列出相同权重分片数下的每张 V100 吞吐，全量微调和 LoRA 分别为 32.5 和 43.1 token/s。按这两项计算，吞吐约增加 32.6%，固定 token 数所需时间约缩短 24.6%。两种说法使用不同分母。

## 四、实验设计与结果

### 4.1 同样是 GPT-3 175B，哪项任务真的受益？

[原文表 4](https://arxiv.org/pdf/2106.09685#page=8)同时报告 SQL 生成、文本蕴含和对话摘要的成绩。

| 方法 | 可训练参数 | WikiSQL Acc. | MNLI-m Acc. | SAMSum R1/R2/RL |
|------|-----------|-------------|-------------|----------------|
| Full Fine-Tune | 175B | 73.8 | 89.5 | 52.0/28.0/44.5 |
| Adapter [H] | 7.1M | 71.9 | 89.8 | 53.0/28.9/44.8 |
| **LoRA** | **4.7M** | 73.4 | **91.7** | **53.8/29.8/45.9** |
| LoRA | 37.7M | **74.0** | 91.6 | 53.4/29.2/45.1 |

从 4.7M 加到 37.7M，WikiSQL 上升了 0.6 个百分点，MNLI-m 却低了 0.1 个百分点。后者这样小的差异需要结合重复实验来读。增加预算没有在所有任务上带来相同方向的变化。

### 4.2 训练样本更少时

以下对照来自[附录表 16](https://arxiv.org/pdf/2106.09685#page=23)。

| 方法 | MNLI-100 | MNLI-1k | MNLI-10k | MNLI-Full |
|------|----------|---------|----------|-----------|
| Fine-Tune | 60.2 | **85.8** | 88.9 | 89.5 |
| PrefixEmbed | 37.6 | 75.2 | 79.5 | 88.6 |
| PrefixLayer | 48.3 | 82.5 | 85.9 | 89.6 |
| **LoRA** | **63.8** | 85.6 | **89.2** | **91.7** |

MNLI-100 上 LoRA 高 3.6 个百分点，到了 1k 和 10k，差距分别只有 −0.2 和 +0.3 个百分点。论文也提示关注随机种子带来的波动。不能从第一列外推所有低数据场景。

## 五、一次更公平的比较

如果预算只够比较两种设置，可以固定总参数量，一组把秩分给 Q 和 V，另一组只更新 V。两组共享基座、训练样本、步数和评测集，分开报告任务成绩、显存峰值、吞吐和合并后的推理延迟。

这个对照能分辨“多更新一个投影”与“增加参数量”。若同时把秩翻倍、再加入 MLP，实验依然可以比较两套配方，却解释不了收益来自哪里。原论文把重点放在注意力投影，其他层也可以做低秩适配。

*2026-12-29 修订。按矩阵形状核算参数预算，分开说明增量文件、显存和吞吐，核对附录的秩与参数量。*

## 参考文献

- [Aghajanyan et al. “Intrinsic Dimensionality Explains the Effectiveness of Language Model Fine-Tuning.”](https://arxiv.org/abs/2012.13255), 2020.
- [Brown et al. “Language Models are Few-Shot Learners.”](https://arxiv.org/abs/2005.14165), 2020.
- [Houlsby et al. “Parameter-Efficient Transfer Learning for NLP.”](https://arxiv.org/abs/1902.00751), 2019.
- [Li & Liang. “Prefix-Tuning: Optimizing Continuous Prompts for Generation.”](https://arxiv.org/abs/2101.00190), 2021.
- [Li et al. “Measuring the Intrinsic Dimension of Objective Landscapes.”](https://arxiv.org/abs/1804.08838), 2018.
- [Liu et al. “RoBERTa: A Robustly Optimized BERT Pretraining Approach.”](https://arxiv.org/abs/1907.11692), 2019.
- [He et al. “DeBERTa: Decoding-enhanced BERT with Disentangled Attention.”](https://arxiv.org/abs/2006.03654), 2021.
- [Vaswani et al. “Attention is All You Need.”](https://arxiv.org/abs/1706.03762), NeurIPS 2017.
