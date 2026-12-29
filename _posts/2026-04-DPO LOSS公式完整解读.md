---
title: DPO 损失下降，偏好回答的概率一定会上升吗？
date: 2026-04-01
category: longform
tags: [强化学习, DPO]
excerpt: 让两条回答的概率一起下降，为什么损失还会变小？用一对偏好样本手算两种 β，推导归一化项如何抵消，再看训练日志里还该记什么。
cover: ../assets/covers/dpo-loss.webp
cover_alt: 蓝、橙两束点阵从相近的位置向下展开，橙色一束降得更多，终点间距拉大。
cover_width: 1774
cover_height: 887
---

对同一个问题，两条回答的概率一起下降，DPO 损失还能变小吗？先把它算出来。这个反例也解释了为什么训练日志里最好分开记录两条回答的 log probability。

## 一对回答贡献多少损失

给定输入 $x$，标注者更喜欢 $y_w$，另一条回答记为 $y_l$。用 $\pi_\theta$ 表示当前策略，$\pi_{\mathrm{ref}}$ 表示固定的参考策略。下文用自然对数，$\beta>0$。

把 [DPO 论文式 7](https://arxiv.org/pdf/2305.18290#page=4) 拆成两步。先计算一条完整回答相对参考模型的对数概率变化。

$$s(y)=\log\frac{\pi_\theta(y\mid x)}{\pi_{\mathrm{ref}}(y\mid x)}$$

再比较两条回答，令 $\Delta=s(y_w)-s(y_l)$。单对偏好样本的负对数似然为

$$\ell=-\log\sigma(\beta\Delta)$$

$$\ell=\log(1+\exp(-\beta\Delta))$$

这里 $\sigma$ 是 sigmoid 函数。训练时把样本损失取平均。固定 $\beta$ 后，单个样本的损失随 $\Delta$ 增大而下降。把两个对数合并，就能看出 $\Delta$ 比较的是当前策略与参考策略各自的**两条回答的概率比**。

## 两条概率都下跌，损失也能下降

参考模型把 0.3 的概率给偏好回答，把 0.5 给另一回答，其余回答合计占 0.2。下面构造四组值，把所有其他回答合在一列，以便检查每行之和。

| 偏好回答 | 另一回答 | 其他回答 | β | Δ | 单对损失 |
|---:|---:|---:|---:|---:|---:|
| 0.3 | 0.5 | 0.2 | 1 | 0 | 0.693147 |
| 0.5 | 0.3 | 0.2 | 1 | 1.021651 | 0.307485 |
| 0.5 | 0.3 | 0.2 | 0.1 | 1.021651 | 0.643369 |
| 0.2 | 0.1 | 0.7 | 1 | 1.203973 | 0.262364 |

第二行把两条回答的概率互换。代入未舍入的数值，

$$\Delta=2\log(5/3)$$

$$\ell=\log(1+9/25)\approx0.307485$$

再看最后一行。偏好回答的概率从 0.3 降到 0.2，另一条从 0.5 降到 0.1。两者之比从 0.6 升到 2。相对优势增加得比第二行还多，损失也更小。**单看损失，分辨不出多出的概率质量去了哪里。**

```python
from math import exp, log, log1p

for w, l, beta in [(0.3, 0.5, 1), (0.5, 0.3, 1),
                   (0.5, 0.3, 0.1), (0.2, 0.1, 1)]:
    gap = log(w / 0.3) - log(l / 0.5)
    print(f"{log1p(exp(-beta * gap)):.6f}")
```

实际语言模型给完整序列的概率往往极小。计算 $s(y)$ 时，把回答各位置的条件对数概率相加，保持两模型的分词、回答起点、结束符和掩码一致。改用按长度平均的分数会改写目标，尤其会影响长短悬殊的配对。

## β 变大时发生什么

第二、三行只改了 $\beta$。对已经分对的这对回答，增大它会降低当前损失。若 $\Delta$ 为负，结果恰好反过来。比较训练曲线前，应先确认两次训练的 $\beta$ 是否一致。

在下面的奖励优化问题中，$\beta$ 乘在 KL 项上。固定奖励函数并求精确最优解时，较大的 $\beta$ 使策略更靠近参考分布。在有限数据上做梯度更新时，实际移动了多少还要看学习率、步数和偏好数据。

<details markdown="1">
<summary>展开推导，为什么归一化常数会消失</summary>

固定一个输入 $x$，在参考策略有支持的回答上，最大化期望奖励减去 KL 惩罚。

$$\max_\pi\ \mathbb{E}_{y\sim\pi}[r(x,y)]-\beta D_{\mathrm{KL}}(\pi\|\pi_{\mathrm{ref}})$$

引入拉格朗日乘子 $\lambda(x)$ 约束概率之和为 1。对每个回答的概率求偏导并令其为零，得到

$$r(x,y)-\beta\log\frac{\pi(y\mid x)}{\pi_{\mathrm{ref}}(y\mid x)}-\beta+\lambda(x)=0.$$

移项后取指数。所有只依赖 $x$ 的因子归到归一化常数中。

$$Z(x)=\sum_y \pi_{\mathrm{ref}}(y\mid x)e^{r(x,y)/\beta}$$

$$\pi^*(y\mid x)=\frac{\pi_{\mathrm{ref}}(y\mid x)e^{r(x,y)/\beta}}{Z(x)}$$

由此反解奖励。

$$r(x,y)=\beta\log\frac{\pi^*(y\mid x)}{\pi_{\mathrm{ref}}(y\mid x)}+\beta\log Z(x)$$

Bradley–Terry 模型用奖励差描述成对偏好，$P(y_w\succ y_l\mid x)=\sigma(r_w-r_l)$。两条回答共享输入，$\beta\log Z(x)$ 在相减时抵消。用待训练的策略参数化上式中的最优策略，就得到开头的 $\sigma(\beta\Delta)$。最后对观测到的偏好标签取负对数似然。

</details>

## 和 PPO 的关系

上面推导所用的是带 KL 正则的奖励目标。[PPO 的剪切目标](https://arxiv.org/pdf/1707.06347#page=3)描述了优化策略的一种方法。在常见的 RLHF 流程里，可以训练一个奖励模型，在线采样后用 PPO 更新策略。DPO 用策略与参考模型的对数概率比表示隐式奖励，直接对给定的偏好配对做分类。二者所需的数据、采样步骤和可见的训练信号不同。

如果训练日志显示平均损失下降，可以接着把偏好与非偏好回答的平均对数概率分开画，再按回答长度分组。要判断生成质量是否改善，还得让新策略实际生成回答。关于原论文怎样比较任务奖励、KL 和生成质量，见[实验解读](2023-05-DPO-Rafailov-Stanford.html)。

*2026-12-29 修订。更正交换两条概率时的损失，补充两条概率同时下降的反例。*

## 参考文献

- [Rafailov et al. “Direct Preference Optimization: Your Language Model is Secretly a Reward Model.”](https://arxiv.org/abs/2305.18290), 2023.
- [Schulman et al. “Proximal Policy Optimization Algorithms.”](https://arxiv.org/abs/1707.06347), 2017.
