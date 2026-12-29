---
title: Chain-of-Thought Prompting Elicits Reasoning in Large Language Models
date: 2022-01-01
category: note
tags: [推理, 思维链]
excerpt: 同一个 PaLM 62B，思维链在 GSM8K 上提高 20.3 个百分点，在 SVAMP 上却低了 1.5 个百分点。把模型规模、任务和计算器分开，重读原始对照。
cover: ../assets/covers/chain-of-thought.webp
cover_alt: 蓝色折线依次经过嵌套几何图案的中间节点，最后抵达红色方块。
cover_width: 1774
cover_height: 887
---

# Chain-of-Thought Prompting Elicits Reasoning in Large Language Models

[Wei 等人的 CoT 论文](https://arxiv.org/abs/2201.11903)常被概括成“大模型才用得上思维链”。把模型固定在 PaLM 62B，换一个算术基准，收益的方向就变了。读这篇论文，值得把模型规模和任务类型同时放到表里。

## 一、示例里多写哪一步？

标准少样本提示给模型几组输入和答案。思维链提示在两者之间加上自然语言的中间计算。下表用同一题说明两种示例的差别。模型参数保持不变。

| 示范方式 | 同一道题的示例回答 |
|---|---|
| 题目 | 库房原有 5 个球，又买了 2 筒，每筒 3 个。现在有多少个？ |
| 标准提示 | 11 个。 |
| 思维链提示 | 新买了 2 × 3 = 6 个，加上原有的 5 个，共 11 个。 |

这里可以直接检查中间的乘法有没有漏掉。推理文本提供了一条能检查的解题过程，仍然可能有算术或语义错误，也不保证完整反映模型内部的计算。

## 二、换个任务，收益会反转吗？

论文考察了算术、常识和符号操作三类任务，也比较了 GPT-3、LaMDA、PaLM、**UL2 20B** 和 Codex 等模型。以下准确率来自[附录表 2](https://arxiv.org/pdf/2201.11903#page=21)。每一行左右两种提示共享同一个模型。

| 模型 | 任务 | 标准提示 | CoT | 变化，百分点 |
|---|---|---:|---:|---:|
| PaLM 62B | GSM8K | 9.6% | 29.9% | +20.3 |
| PaLM 62B | SVAMP | 48.2% | 46.7% | −1.5 |
| PaLM 540B | GSM8K | 17.9% | 56.9% | +39.0 |
| PaLM 540B | SVAMP | 69.4% | 79.0% | +9.6 |

62B 在 GSM8K 上已经有相当大的收益，同一个模型在 SVAMP 上的点估计却略低于标准提示。缺少逐题配对结果时，不能把 1.5 个百分点的下降说成稳定退化。两组数据足以提醒我们，100B 很难用作通用门槛。

另一个容易混淆的数字是 58.6%。[附录表 1](https://arxiv.org/pdf/2201.11903#page=20)把 PaLM 540B 的普通 CoT 和额外使用外部计算器的结果分列。前者为 56.9%，后者才是 58.6%。要研究提示本身的影响，就该比较 17.9% 和 56.9%。

## 三、多生成一些 token 就够了吗？

[论文第 3.3 节](https://arxiv.org/pdf/2201.11903#page=5)尝试了三个替代方案。只写方程能保留算式，但要从题面直接跳到数学关系。输出一串占位符能增加生成步数。把解释放到答案后面，则保留解释文本，却不能让先前的答案利用后续文字。

这些变体在原文的复杂算术任务上没有重现标准 CoT 的完整收益。实验支持先写出有用中间信息的做法。它还没有穷尽所有中间表示，也不足以推出自然语言一定优于程序。

## 四、同一个提示能迁移多远？

[附录表 4 和表 5](https://arxiv.org/pdf/2201.11903#page=22)还有两组能检验这个问题的数据。

- **常识任务**中，PaLM 540B 在 StrategyQA 上的准确率从 68.6% 升到 77.8%，在 Sports Understanding 上从 80.5% 升到 95.4%。
- **末字母拼接**要求依次取每个词的末字母。用两个词示范，PaLM 540B 加 CoT 后，面对两个、三个、四个词时分别答对 99.4%、94.8%、63.0%。它能处理更长的输入，准确率仍会随步骤增加而下滑。

如果要把这个观察用到新的任务上，可以在同一批题上保留四列记录，分别是题目所需步数、标准提示是否正确、分步提示是否正确、生成 token 数。先看从错变对和从对变错的是哪些题，再决定哪些题值得多花生成预算。只报平均分会把这两个方向抵消掉。

*2026-12-29 修订。更正 UL2 规模，区分计算器设置，按原论文附录重算不同任务上的变化。*

## 相关论文

- Self-Consistency improves chain of thought reasoning in language models (Wang et al., 2022) — CoT 的后续改进
- STaR: Bootstrapping Reasoning with Reasoning (Zelikman et al., 2022) — 自动生成 CoT 数据
- Training verifiers to solve math word problems (Cobbe et al., 2021) — GSM8K 基准
- Emergent abilities of large language models (Wei et al., 2022) — 涌现能力理论

## 参考文献

- [Wei et al. “Chain-of-Thought Prompting Elicits Reasoning in Large Language Models.”](https://arxiv.org/abs/2201.11903), 2022.
