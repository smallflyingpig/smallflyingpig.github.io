---
title: DPO 赢了 PPO 吗？读懂论文里的 61%、58% 和 47%
date: 2023-05-01
category: note
tags: [强化学习, DPO]
excerpt: 同一篇 DPO 论文里，摘要胜率有三个看似冲突的数字。逐项核对对手、采样温度和评审，再用 100 个虚构排序和两组等损失策略，检验这些结果能说明什么。
cover: ../assets/covers/dpo-paper.webp
cover_alt: 三组青红纹样的主次发生变化，象征不同比较条件下偏好反转，面积不表示实际胜率。
cover_width: 1774
cover_height: 887
---

如果给一篇帖子各写两份摘要，一份由 DPO 训练的模型生成，一份由 PPO 训练的模型生成，你更可能喜欢哪一份？

读 [Rafailov 等人的 DPO 论文](https://arxiv.org/abs/2305.18290v3)，很容易记住三个答案。第 6.2 节说 DPO 的胜率约为 **61%**，第 6.4 节的人评给出 **58%**，同页的 GPT-4 评审又给出 **47%**。最后一个数字甚至把胜负翻了过来。

要回答开头的问题，我会先看 58% 那一格。原因很简单，只有那一格让人直接在两个模型的摘要之间作选择。弄清其余两个数字在测什么，才能判断这个结果有多大用。

## 61% 的对手是谁？

看[图 2 右图](https://arxiv.org/pdf/2305.18290#page=7)和[第 6.2 节](https://arxiv.org/pdf/2305.18290#page=9)。作者从同一个经过监督微调的 GPT-J 出发，在 Reddit TL;DR 摘要任务上比较不同训练方法。模型读一篇帖子，生成摘要。GPT-4 收到原帖、模型的摘要和测试集里人写的参考摘要，从中选出更好的摘要。

在生成温度为 0 时，DPO 对参考摘要的胜率约 61%，PPO 对参考摘要的胜率约 57%。能直接算出的量是**两者对共同对手的胜率相差约 4 个百分点**。如果把两份模型摘要放到一起，评审会怎样选？

### 先做一个可以改答案的实验

把这两个近似百分数当作精确整数，构造 100 篇帖子。假设每篇帖子都能给三份摘要排出严格的先后次序，没有平局，也没有偏好循环。下面是一种满足条件的分法。

| 帖子数 | 已知排序关系 | DPO 和 PPO 的相对位置 |
|---:|---|---|
| 57 | 两份都胜过参考摘要 | 两种顺序都行 |
| 4 | DPO 胜过参考摘要，参考摘要胜过 PPO | DPO 一定在前 |
| 39 | 两份都输给参考摘要 | 两种顺序都行 |

比如一篇长帖里有一条更正。人写的参考摘要漏掉了这条更正，两份模型摘要都提到了它。到这里，两个模型各得一胜。可其中一份还保留了更正的生效时间，另一份没有。谁写对了这个时间，才可能决定它们直接交手时谁赢。

<figure id="dpo-rankings" style="margin:1.6em 0;padding:1.15em;background:#f6f7f6;border-left:4px solid #0b756e;border-radius:6px;font-size:.96em;color:#192f44">
<style>
#dpo-rankings .duel{display:flex;align-items:baseline;justify-content:space-between;gap:.5em;font-size:.97em}
#dpo-rankings .score{background:#dce5e9;border-radius:3px;height:.75em;overflow:hidden;margin:.37em 0 1em;position:relative}
#dpo-rankings .score span{display:block;height:100%;background:#0b756e}
#dpo-rankings .score i{position:absolute;left:50%;top:0;height:100%;border-left:2px solid #192f44}
#dpo-rankings .direct{padding-top:.85em;border-top:1px solid #bdcacf;font-weight:650}
#dpo-rankings [data-adjust]{margin-top:.8em;font-size:.96em}
#dpo-rankings label{display:block;line-height:1.6}
#dpo-rankings [data-extra]{display:inline-block;width:2ch;text-align:right;font-variant-numeric:tabular-nums}
#dpo-rankings input{display:block;width:100%;min-height:44px;margin:0;cursor:pointer;accent-color:#0b756e}
#dpo-rankings input:focus-visible{outline:2px solid #a06a1f;outline-offset:2px}
#dpo-rankings output{display:block;color:#075d57;font-weight:650}
#dpo-rankings figcaption{margin-top:.7em;font-size:.86em;line-height:1.6;color:#475c6e}
</style>
<div class="duel"><span>DPO 胜过参考摘要</span><b>61%</b></div>
<div class="score" aria-hidden="true"><span style="width:61%"></span><i></i></div>
<div class="duel"><span>PPO 胜过参考摘要</span><b>57%</b></div>
<div class="score" aria-hidden="true"><span style="background:#345b86;width:57%"></span><i></i></div>
<div class="duel direct"><span>DPO 直接胜过 PPO</span><b data-count>50%</b></div>
<div class="score" aria-hidden="true" style="background:#345b86"><span data-win style="width:50%"></span><i></i></div>
<div data-adjust hidden>
<label for="more-wins">可调的 96 篇里，DPO 赢 <b data-extra>46</b> 篇</label>
<input type="range" min="0" max="96" value="46" step="1" id="more-wins">
<output for="more-wins">DPO 胜 50 次，PPO 胜 50 次。</output>
</div>
<figcaption>图 1　用 100 篇虚构的帖子做对照。竖线表示 50%。只调换同在参考摘要之上或之下的两份模型摘要，前两行始终不动。</figcaption>
</figure>
<script src="../assets/dpo/ranking.js" defer></script>

把可调整的 96 篇全判给 PPO，DPO 只赢 4 次。全判给 DPO，它就赢 100 次。中间任一整数也能构造出来。**即使评审始终前后一致，两条对参考摘要的胜率也不足以判断谁在直接比较中占多数。**

这组极端情况只用来证明信息缺失。4% 到 100% 是构造能达到的范围，和论文实测结果的置信区间无关。

## 58% 和 47% 为什么跨过了胜负线？

[第 6.4 节表 2](https://arxiv.org/pdf/2305.18290#page=10)才有我们需要的直接比较。这里连生成配置也变了。DPO 用温度 0.25，PPO 仍用温度 0。以下只读表中 DPO 那一列。

| 谁来选 | 评审关心什么 | DPO 胜率 | 与人类逐条判断一致的比例 |
|---|---|---:|---:|
| 人类 | 两份摘要更喜欢哪一份 | 58% | 65%（人与人） |
| GPT-4，简单提示 S | 哪份更好地概括重要信息 | 47% | 70% |
| GPT-4，简洁提示 C | 在概括重要信息之外也考虑简洁性 | 54% | 67% |

*表 1　TL;DR 直接比较。胜率列的对手均为 PPO，最后一列比较对同一题作出的选择。人与人一致率只在具备双人标注的比较上计算。*

有个细节很容易错过。换成简洁提示后，自动评审与人评的**总胜率差**从 11 个百分点缩小到 4 个百分点，**逐条一致率**却从 70% 降到了 67%。如果你只关心这批样本总共有多少次胜出，C 更接近人评。如果你打算用自动评审逐条筛选偏好对，汇总比例接近还不够。一条错判为赢、另一条错判为输，两次错误就能在总数里互相抵消。

### 272 不是评审人数

表 2 的表头写了 `N respondents`，DPO 列是 272。沿着脚注看[附录 D.3](https://arxiv.org/pdf/2305.18290#page=27)，整项研究有 25 位志愿者，DPO 对 PPO 抽了 150 对摘要，计划每对分给两人。一名志愿者漏答了这一组，作者记录到 275 条判断，统计时忽略平局。

因此，表里的 272 应按剔除平局后的有效判断条数来理解。它既不能当成 272 名独立评审，也不能当成 272 篇不同的帖子。若要给 58% 估一个可靠的区间，最好拿到逐条记录，保留同一摘要对和同一评审造成的相关性。

还有一处容易串图。[图 3](https://arxiv.org/pdf/2305.18290#page=8)把任务换成了 Anthropic HH 单轮对话，参照物换成测试集里被标为更好的回答。那条曲线不能补上摘要任务里缺失的对决。

## 从训练目标回看这场比较

如果关心的是训练算法，为什么还要看[图 2 左图](https://arxiv.org/pdf/2305.18290#page=7)？因为即便确认了谁更受欢迎，还剩一个问题。两个策略为了取得这样的结果，各自偏离起点有多远？

在常见的 RLHF 流程中，可以先用偏好对训练奖励模型，再从当前策略采样，用 PPO 优化带 KL 惩罚的奖励。DPO 利用了[论文式 5 到式 7](https://arxiv.org/pdf/2305.18290#page=4)的关系。给定同一条输入，奖励中只依赖输入的归一化项在两份回答相减时抵消。于是可以在已有的偏好对上直接更新策略，不必在这一步另外训练一个奖励模型并在线采样。

令 $w$ 和 $l$ 分别表示偏好和非偏好回答，省略共同的输入。训练信号取决于两条回答相对于参考策略的对数概率变化之差。

$$s(y)=\log \frac{\pi_\theta(y)}{\pi_{\mathrm{ref}}(y)}$$

$$\ell=-\log\sigma\!\left(\beta[s(w)-s(l)]\right)$$

这里的 $\beta$ 决定训练中这个差值的尺度。前面表格的 0 和 0.25 是生成摘要时的采样温度。两者在不同环节起作用。[DPO 损失推导](2026-04-DPO%20LOSS公式完整解读.html)里有完整的代数过程。

### 同一个偏好损失，可以对应多大的 KL？

假设一个输入只允许生成三种回答，训练集中只有一条标注，第一种优于第二种。参考策略的概率依次是 0.30、0.50 和 0.20。取 $\beta=1$，构造两个策略。

| 策略 | 第一种 | 第二种 | 第三种 | 单对 DPO 损失 | 相对参考策略的 KL（nat） |
|---|---:|---:|---:|---:|---:|
| A | 0.50 | 0.30 | 0.20 | 0.307485 | 0.102165 |
| B | 0.25 | 0.15 | 0.60 | 0.307485 | 0.432991 |

B 把前两种回答的概率同时减半，二者之比仍为 5 比 3。损失没有变化，第三种回答却拿走了更多概率。把三项都带入 $D_{\mathrm{KL}}(\pi\|\pi_{\mathrm{ref}})$，B 的 KL 超过 A 的四倍。第三种回答可能非常好，也可能完全跑题。那条偏好标注没有告诉我们是哪一种。

<details markdown="1">
<summary>复算两组策略，并验证 97 种直接比较结果</summary>

保存 [compare.py](../assets/dpo/compare.py)，运行 `python3 compare.py`，只需 Python 标准库。脚本为每篇帖子生成一个完整排序，逐一验证 DPO 直接获胜 4 至 100 次时，两者胜过参考摘要的次数始终是 61 和 57。随后用下式对三种回答精确求和。

$$D_{\mathrm{KL}}(\pi\|\pi_{\mathrm{ref}})=\sum_{i=1}^3 p_i\log(p_i/q_i)$$

$p_i$ 是候选策略概率，$q_i$ 是参考概率。这里全部使用自然对数。真实语言模型无法这样逐项列出所有完整回答，需要另外说明 KL 的估计方法。

</details>

[第 6.1 节](https://arxiv.org/pdf/2305.18290#page=8)把这个问题放到一个可控环境里。模型续写 IMDb 影评，预训练的情感分类器既提供偏好顺序，也能给生成结果打分。作者共跑了 22 次训练，每 100 步评估平均奖励和序列级 KL。在两种方法都覆盖的 KL 区间，可以沿纵轴比较同样偏离程度下谁取得了更高的奖励。

在这批实验里，DPO 的奖励与 KL 权衡优于 PPO，甚至优于直接拿到分类器奖励的 PPO-GT。这里的“效率”有明确含义。横轴是 KL，图上没有 GPU 小时，所以无法从这条曲线算出训练时间缩短了多少。

## 如果只够再做一次评测

假设我要给摘要产品选择训练方法，我会固定起点模型和留出的帖子，按各自准备上线的配置生成摘要。让评审看原帖，随机交换两份匿名摘要的左右顺序，单列平局，并记录遗漏事实、事实错误和冗长这三类理由。再抽一批人工与自动评审意见相反的样本，看差异究竟来自偏好简洁，还是漏掉了那条更正。

如果同一份预算要回答的是“哪种算法更会利用偏好数据”，实验就得多控制一层。要匹配可用的偏好对、额外提示、生成预算和参考策略，按相近实测 KL 比较质量，同时报告训练成本。

所以，论文给开头那个问题的答案是有条件的。在那批摘要、那两种生成温度和那组人评里，DPO 获得了约 58% 的有效选择。把评审换掉，连点估计落在 50% 的哪一侧都可能改变。决定要不要换训练方法之前，我最想先看自己的读者如何选那两份摘要。

*2026-12-29 重写。按 DPO 论文 v3 核对图 2、图 3、表 2 和附录 D.3，补充两组可复算的反例，撤去缺乏同条件计时依据的训练加速比例。*
