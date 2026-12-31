---
title: LLM的长上下文高效设计：稀疏Attention, 投机解码，缓存管理与软硬件协同
title_en: Efficient Long-Context LLM Design: Sparse Attention, Speculative Decoding, Cache Management, and Hardware–Software Co-Design
date: 2026-12-31
category: longform
tags: [LLM, Inference, Speculative Decoding, Sparse Attention, KV Cache]
excerpt: 上下文从 32K 增加到 128K，一次代码补全的计算量、缓存容量和读取量各自增长多少？从这些瓶颈出发，分析稀疏 Attention、投机解码、KV 缓存管理与软硬件协同，再用 Bifocal 检验四条路线能否一起提速。
cover: ../assets/covers/long-context-inference.webp
cover_alt: 长排索引卡的右端留下连续几张绿卡，三根细线从远处挑出的卡片连到前方的小读取器。
cover_width: 1774
cover_height: 887
---

<link rel="stylesheet" href="../assets/long-context/reader.css">

编辑器里的光标停在 `client.fetch(` 后面。第一个参数是 `url`，第二个参数该写 `timeout` 还是 `timeout_ms`？只看光标前几行，两种写法都说得通。答案在仓库另一个文件的接口定义里。

假设把相关文件都放进提示，输入从 32K 增加到 128K。用户等的还是同一行补全。为了让模型有机会看到那个参数名，服务端要多做多少工作？

读上百页合同找一条例外条款，或让 Agent 从十几轮工具输出里找回最早的报错，也会碰到这个问题。**有用的证据只占很小一部分，却很难事先知道它在哪里。** 保留全部历史，计算、显存和带宽的开销跟着增长。过早丢掉一部分，下一步就可能找不到需要的信息。

## 长上下文推理的四个瓶颈

先来看一次没有前缀缓存可复用的请求。输入从 32K 增至 128K，要补全的仍是同一行代码。假设模型使用稠密因果注意力，K 按 1,024 计。

**预填充的计算量。** 预填充（prefill）时，第一个位置只看自己，第二个位置可以看两个，最后一个可以看整段提示。把每个查询能看的位置画成一行，所有行叠起来恰好是个三角形。单层单个查询头要算 $L(L+1)/2$ 对位置。

**解码的串行依赖。** 预填充结束时，模型已经算出了第一个输出 token 的分布，并把提示各层的 Key 和 Value 存入 KV Cache。此后每一步，模型把刚确定的 token 作为输入，再预测下一个。对单条序列的每个查询头来说，这一步只新增一行 Query，但这一行仍要访问整段历史。

<figure class="lc" id="lc-prefill">
<div class="lc-flow lc-geometry" role="group" aria-label="同一尺度下，32K 和 128K 的注意力工作量对比"><div class="lc-gline lc-ghead"><span>输入长度</span><b>32K</b><span aria-label="变为四倍">→</span><b>128K</b></div><div class="lc-gline lc-blue"><div class="lc-gname"><strong>预填充</strong><span>全部查询的位置对数</span><b>约 16 倍</b></div><div class="lc-geoitem" data-mult="1"><svg aria-hidden="true" focusable="false" viewBox="0 0 1 1" class="lc-causal" xmlns="http://www.w3.org/2000/svg"><path d="M0 0v1h1z"/></svg><b>5.37 亿对</b></div><span class="lc-garrow" aria-hidden="true">→</span><div class="lc-geoitem" data-mult="4"><svg aria-hidden="true" focusable="false" viewBox="0 0 4 4" class="lc-causal" xmlns="http://www.w3.org/2000/svg"><path d="M0 0v1h1z"/><path d="M0 1v1h1z"/><path d="M0 1h1v1z"/><path d="M1 1v1h1z"/><path d="M0 2v1h1z"/><path d="M0 2h1v1z"/><path d="M1 2v1h1z"/><path d="M1 2h1v1z"/><path d="M2 2v1h1z"/><path d="M0 3v1h1z"/><path d="M0 3h1v1z"/><path d="M1 3v1h1z"/><path d="M1 3h1v1z"/><path d="M2 3v1h1z"/><path d="M2 3h1v1z"/><path d="M3 3v1h1z"/></svg><b>85.90 亿对</b></div></div><div class="lc-gline lc-green"><div class="lc-gname"><strong>解码一步</strong><span>新查询访问的历史位置数</span><b>4 倍</b></div><div class="lc-geoitem" data-mult="1"><span aria-hidden="true" class="lc-onerow"><i></i></span><b>32,768 个</b></div><span class="lc-garrow" aria-hidden="true">→</span><div class="lc-geoitem" data-mult="4"><span aria-hidden="true" class="lc-onerow"><i></i><i></i><i></i><i></i></span><b>131,072 个</b></div></div></div>
<figcaption><b>图 1</b>　上排比较三角形的面积，下排比较一行的长度。按单层单个查询头计算，只统计原提示。</figcaption>
</figure>

输入长度变成 4 倍，三角形的底和高都变成 4 倍，预填充要算的位置对约为原来的 **16 倍**。解码时只有一行变长，每步要访问的提示历史变为 **4 倍**。如果后面仍执行 128 步解码，就要把这段更长的历史再查 128 次。这里比较的是注意力工作量，整次请求的耗时还包括投影、前馈网络、通信和排队。

**缓存容量与并发。** 用 [Qwen3-8B 的配置](https://huggingface.co/Qwen/Qwen3-8B/raw/b968826d9c46dd6066d109eabc6255188de91218/config.json) 估算一下。36 层，32 个查询头共用 8 个 KV 头，每头 128 维。用 BF16 存储时，每个数占 2 字节。一个位置跨所有层的开销为

$$36\times(2\times8\times128)\times2\,\mathrm{B}.$$

括号里是每层 K 和 V 的元素总数。算下来每个位置占 144 KiB。32K 的提示占 4.5 GiB，128K 占 **18 GiB**。如果有 56 GiB 可用于 KV，单算提示就只能同时放下 3 份 128K 的历史。再来一条请求，调度器得让它排队、腾出空间，或把它分到另一台机器。这里沿用[论文中的 YaRN 扩展设置](https://arxiv.org/pdf/2612.47059v2#page=5)。

**显存带宽。** 18 GiB 是保存一份提示的容量。假设每个解码步都从显存把这份 KV 读一遍，组内四个查询头共享读取结果，后续 128 个解码步累计要读 **2.25 TiB**。若有效带宽是 3 TB/s，单步仅搬运这 18 GiB 就要约 6.44 ms。权重读取、投影、通信和新生成的位置都还没算进去。

<details markdown="1">
<summary>算一算，128K 提示要占多少显存、累计读取多少数据？</summary>

这里沿用 Qwen3-8B 的稠密注意力和 BF16 配置，假设不同请求之间不共享前缀，每步都完整读取一次原提示的 KV。只统计原提示，不计权重、新生成的状态和临时空间。

<div class="lc" id="lc-estimate"><div class="lc-panel" data-lc="estimate"><div class="lc-title">128K 提示的容量和累计读取量</div><div data-lc-controls hidden><div class="lc-choice" role="group" aria-label="后续解码步数"><span>后续解码步数</span><div><button type="button" data-set="steps" data-val="32" aria-pressed="false">32 步</button><button type="button" data-set="steps" data-val="128" aria-pressed="true">128 步</button><button type="button" data-set="steps" data-val="512" aria-pressed="false">512 步</button></div></div><div class="lc-choice" role="group" aria-label="并发请求数"><span>并发请求数</span><div><button type="button" data-set="batch" data-val="1" aria-pressed="true">1 路</button><button type="button" data-set="batch" data-val="2" aria-pressed="false">2 路</button><button type="button" data-set="batch" data-val="4" aria-pressed="false">4 路</button></div></div></div><div class="lc-content" aria-live="polite" aria-atomic="true"><div class="lc-grid" style="--cols:2"><div class="lc-cell lc-blue"><span>提示 KV 占用</span><b>18 GiB</b><small>全部请求合计</small></div><div class="lc-cell lc-green"><span>累计读取</span><b>2.25 TiB</b><small>后续解码合计</small></div></div><div class="lc-div lc-fine">18 GiB × 1 路 = 18 GiB<br>18 GiB × 128 步 = 2.25 TiB</div><div class="lc-note">56 GiB 的 KV 池能放下这些提示。每条请求的原提示占用不随输出长度变化，累计读取量随步数增加。</div></div></div></div>

</details>

<details markdown="1">
<summary>批量变大以后，为什么长上下文仍可能受带宽限制？</summary>

一批请求可以在同一次矩阵乘里用到同一块权重，但各自的历史通常不同。忽略共享前缀，批量从 1 变到 8，单层权重可以复用，八份 KV 却都要访问。短上下文的大批量容易使矩阵乘变成主要开销，长上下文又可能把主要开销推回读 KV。

对单层、单个新位置，设查询头数为 $H_q$，KV 头数为 $H_{kv}$，每头维度为 $d$，每个元素用 $b$ 字节。仅计 QK 和加权 V 的乘加，工作量约为 $4LH_qd$ FLOP，理想 KV 读取量为 $2LH_{kv}db$ 字节。两者相除，得到约 $2H_q/(H_{kv}b)$ FLOP/B。上例是 4 FLOP/B。如果组内四个头分别从显存重读一遍，实际算术强度会更低。

如果同一请求一次能送入多行 Query，就有机会让它们共用同一块历史。能否复用，取决于算子的分块和并行划分。后面讨论的投机解码会用到这一点。[MagicDec §3–4](https://arxiv.org/pdf/2408.11049v5#page=5) 分析了批量和序列长度如何共同影响这笔开销。

</details>

### 四条优化路径

为了补全同一行代码，可以减少**每个查询要看的历史**，也可以减少**目标模型串行运行的轮数**。再看那 18 GiB 的 KV。多个请求有相同的前缀，这段前缀要在显存里**存几份**？多个查询都用到同一块 KV，又要从显存里**读几次**？

<figure class="lc" id="lc-cost">
<div class="lc-flow lc-tree"><div class="lc-root"><b>长上下文推理</b><span>四条优化路径</span></div><div class="lc-branches4"><div class="lc-branch"><div class="lc-why"><strong>预填充计算量大</strong><span>每个位置都要看此前的历史</span></div><svg class="lc-pathvis" aria-hidden="true" focusable="false" viewBox="0 0 168 56" xmlns="http://www.w3.org/2000/svg"><g class="lc-initial"><rect x="8" y="4" width="8" height="8" rx="1.3" fill="currentColor"/><rect x="8" y="14" width="8" height="8" rx="1.3" fill="currentColor"/><rect x="18" y="14" width="8" height="8" rx="1.3" fill="currentColor"/><rect x="8" y="24" width="8" height="8" rx="1.3" fill="currentColor"/><rect x="18" y="24" width="8" height="8" rx="1.3" fill="currentColor"/><rect x="28" y="24" width="8" height="8" rx="1.3" fill="currentColor"/><rect x="8" y="34" width="8" height="8" rx="1.3" fill="currentColor"/><rect x="18" y="34" width="8" height="8" rx="1.3" fill="currentColor"/><rect x="28" y="34" width="8" height="8" rx="1.3" fill="currentColor"/><rect x="38" y="34" width="8" height="8" rx="1.3" fill="currentColor"/><rect x="8" y="44" width="8" height="8" rx="1.3" fill="currentColor"/><rect x="18" y="44" width="8" height="8" rx="1.3" fill="currentColor"/><rect x="28" y="44" width="8" height="8" rx="1.3" fill="currentColor"/><rect x="38" y="44" width="8" height="8" rx="1.3" fill="currentColor"/><rect x="48" y="44" width="8" height="8" rx="1.3" fill="currentColor"/></g><path d="M72 28H95M89 22L95 28L89 34" fill="none" stroke="var(--muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><g class="lc-improved" transform="translate(104 0)"><rect x="8" y="4" width="8" height="8" rx="1.3" fill="currentColor"/><rect x="8" y="14" width="8" height="8" rx="1.3" fill="currentColor"/><rect x="18" y="14" width="8" height="8" rx="1.3" fill="currentColor"/><rect x="8" y="24" width="8" height="8" rx="1.3" fill="var(--track)"/><rect x="18" y="24" width="8" height="8" rx="1.3" fill="currentColor"/><rect x="28" y="24" width="8" height="8" rx="1.3" fill="currentColor"/><rect x="8" y="34" width="8" height="8" rx="1.3" fill="var(--track)"/><rect x="18" y="34" width="8" height="8" rx="1.3" fill="var(--track)"/><rect x="28" y="34" width="8" height="8" rx="1.3" fill="currentColor"/><rect x="38" y="34" width="8" height="8" rx="1.3" fill="currentColor"/><rect x="8" y="44" width="8" height="8" rx="1.3" fill="currentColor"/><rect x="18" y="44" width="8" height="8" rx="1.3" fill="var(--track)"/><rect x="28" y="44" width="8" height="8" rx="1.3" fill="var(--track)"/><rect x="38" y="44" width="8" height="8" rx="1.3" fill="currentColor"/><rect x="48" y="44" width="8" height="8" rx="1.3" fill="currentColor"/></g></svg><div class="lc-way"><span>只计算选中的位置对</span><a href="#稀疏-attention-与历史选择">稀疏 Attention 与历史选择<span class="lc-turn" aria-hidden="true"> ↘</span></a></div></div><div class="lc-branch"><div class="lc-why"><strong>解码依赖前一步</strong><span>每轮只能生成一个 token</span></div><svg class="lc-pathvis" aria-hidden="true" focusable="false" viewBox="0 0 168 56" xmlns="http://www.w3.org/2000/svg"><g class="lc-initial"><circle cx="6" cy="28" r="5" fill="currentColor"/><circle cx="32" cy="28" r="5" fill="currentColor"/><circle cx="58" cy="28" r="5" fill="currentColor"/><path d="M13 28H24m-4 -4 4 4-4 4 M39 28H50m-4 -4 4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></g><path d="M72 28H95M89 22L95 28L89 34" fill="none" stroke="var(--muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><g class="lc-improved" transform="translate(104 0)"><rect x="2" y="13" width="60" height="30" rx="7" fill="var(--tintg)"/><path d="M7 43H57Q62 43 62 38V18Q62 13 57 13H7Q2 13 2 18V38Q2 43 7 43Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="15" cy="28" r="5" fill="currentColor"/><circle cx="32" cy="28" r="5" fill="currentColor"/><circle cx="49" cy="28" r="5" fill="currentColor"/></g></svg><div class="lc-way"><span>并行验证一段草稿</span><a href="#投机解码与串行依赖">投机解码与串行依赖<span class="lc-turn" aria-hidden="true"> ↘</span></a></div></div><div class="lc-branch"><div class="lc-why"><strong>缓存容量限制并发</strong><span>相同的前缀存了多份</span></div><svg class="lc-pathvis" aria-hidden="true" focusable="false" viewBox="0 0 168 56" xmlns="http://www.w3.org/2000/svg"><g class="lc-initial"><rect x="2" y="9" width="12" height="14" rx="1.6" fill="currentColor"/><rect x="17" y="9" width="12" height="14" rx="1.6" fill="currentColor"/><rect x="32" y="9" width="12" height="14" rx="1.6" fill="currentColor"/><rect x="2" y="33" width="12" height="14" rx="1.6" fill="currentColor"/><rect x="17" y="33" width="12" height="14" rx="1.6" fill="currentColor"/><rect x="32" y="33" width="12" height="14" rx="1.6" fill="currentColor"/><rect x="51" y="9" width="12" height="14" rx="1.6" fill="var(--gold)"/><rect x="51" y="33" width="12" height="14" rx="1.6" fill="var(--gold)"/></g><path d="M72 28H95M89 22L95 28L89 34" fill="none" stroke="var(--muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><g class="lc-improved" transform="translate(104 0)"><rect x="2" y="21" width="12" height="14" rx="1.6" fill="currentColor"/><rect x="17" y="21" width="12" height="14" rx="1.6" fill="currentColor"/><rect x="32" y="21" width="12" height="14" rx="1.6" fill="currentColor"/><path d="M44 28H47V16H51M47 28V40H51" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/><rect x="51" y="9" width="12" height="14" rx="1.6" fill="var(--gold)"/><rect x="51" y="33" width="12" height="14" rx="1.6" fill="var(--gold)"/></g></svg><div class="lc-way"><span>共享前缀的 KV 页</span><a href="#kv-cache-与并发容量">KV Cache 与并发容量<span class="lc-turn" aria-hidden="true"> ↘</span></a></div></div><div class="lc-branch"><div class="lc-why"><strong>重复读取占用带宽</strong><span>多个查询重复读同一块 KV</span></div><svg class="lc-pathvis" aria-hidden="true" focusable="false" viewBox="0 0 168 56" xmlns="http://www.w3.org/2000/svg"><g class="lc-initial"><rect x="0" y="3" width="64" height="9" rx="1.6" fill="currentColor"/><rect x="0" y="45" width="16" height="9" rx="1.6" fill="var(--gold)"/><rect x="24" y="45" width="16" height="9" rx="1.6" fill="var(--gold)"/><rect x="48" y="45" width="16" height="9" rx="1.6" fill="var(--gold)"/><path d="M8 14V40m-4 -5 4 5 4 -5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M32 14V40m-4 -5 4 5 4 -5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M56 14V40m-4 -5 4 5 4 -5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></g><path d="M72 28H95M89 22L95 28L89 34" fill="none" stroke="var(--muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><g class="lc-improved" transform="translate(104 0)"><rect x="0" y="3" width="64" height="9" rx="1.6" fill="currentColor"/><rect x="0" y="45" width="16" height="9" rx="1.6" fill="var(--gold)"/><rect x="24" y="45" width="16" height="9" rx="1.6" fill="var(--gold)"/><rect x="48" y="45" width="16" height="9" rx="1.6" fill="var(--gold)"/><path d="M32 13V28M27 23L32 28L37 23" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/><rect x="0" y="31" width="64" height="10" rx="1.6" fill="var(--tintg)"/><path d="M1 32H63V40H1Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 40V44M32 40V44M56 40V44" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></g></svg><div class="lc-way"><span>读入片上缓存后复用</span><a href="#软硬件协同与数据搬运">软硬件协同与数据搬运<span class="lc-turn" aria-hidden="true"> ↘</span></a></div></div></div></div>
<figcaption><b>图 2</b>　蓝色为优化前，绿色为优化后。点击技术名称可跳转到对应章节。</figcaption>
</figure>

以投机解码为例。小模型先试写一段代码，大模型一次验证整段草稿。如果连续几个 token 都写对了，大模型就能少跑几轮。验证时，几个位置的查询还可以共用一次从显存读入的 KV。但如果小模型也得保存整段历史，同一张卡能服务的请求就可能变少。

因此，评估时既要看用户等了多久，包括首 token 延迟（TTFT）、后续平均每 token 时间（TPOT）和最长的输出停顿，也要看在这些延迟约束下，服务器每秒能完成多少请求。

回到开头的代码补全。为了写对 `timeout_ms`，模型得看见远处的接口定义。第一条路径要解决的，就是怎样在大部分历史都可以跳过时，依然找得到这一行。

## 稀疏 Attention 与历史选择

从 128K 个位置里找出接口定义，先得判断哪些位置值得读。最直接的办法是读完所有 Key，打分以后再留下最相关的几项。这样能少读一些 Value，却已经为全量 Key 付了带宽。要连 Key 的读取一起省下来，就得有更便宜的筛选办法。

**固定连接。** 2019 年的 [Sparse Transformer](https://arxiv.org/pdf/1904.10509v1#page=3) 把稠密连接分解为若干稀疏模式。[Longformer](https://arxiv.org/pdf/2004.05150v2#page=3) 在局部窗口上加全局位置，[BigBird](https://arxiv.org/pdf/2007.14062v2#page=3) 又加入随机连接。跨层传递使远处的信息有机会进入局部。用到因果解码器上，必须重新限制可见方向。[Mistral 7B](https://arxiv.org/pdf/2310.06825v1#page=2) 的滑动窗口可以直接配合环形缓冲区。窗口每移动一步就覆盖一个旧位置，以后想直接读取那一行时，它已经不在了。

**根据输入选择。** 长提示的预填充有许多查询行，[MInference](https://arxiv.org/pdf/2407.02490v2#page=3) 观察到不同注意力头偏好不同图案，离线确定头的模式，在线找重要的列、斜线或块。逐 token 解码每步只有一行新查询，[Quest](https://arxiv.org/pdf/2406.10774v2#page=4) 为每页 Key 记录逐维最小值和最大值，用当前 Query 给页面打分，然后只读取少数页里的完整 KV。两种方法优化的是不同阶段。

假设只有两页，每页存两个 Key。先用查询向量 $(1,1)$ 给页面排序。如果只读上界最高的一页，能留下多少注意力权重？

<figure class="lc" id="lc-quest">
<div class="lc-panel" data-lc="quest"><div class="lc-title">上界最高的页，权重也最高吗？</div><div data-lc-controls hidden><div class="lc-choice" role="group" aria-label="查询向量"><span>查询向量</span><div><button type="button" data-set="q" data-val="1" aria-pressed="true">(1, 1)</button><button type="button" data-set="q" data-val="-1" aria-pressed="false">(1, −1)</button></div></div><div class="lc-choice" role="group" aria-label="读几页"><span>读几页</span><div><button type="button" data-set="n" data-val="1" aria-pressed="true">只读上界最高页</button><button type="button" data-set="n" data-val="2" aria-pressed="false">读两页</button></div></div></div><div class="lc-content" aria-live="polite" aria-atomic="true"><table class="lc-sheet lc-quest" aria-label="逐页对照点积上界与两个真实点积"><thead><tr><th scope="col">比较项</th><th scope="col" class="lc-kept-page">A 页 · 读取</th><th scope="col" class="lc-bad-page">B 页 · 跳过</th></tr></thead>
      <tbody><tr><th scope="row">两个 Key</th><td><span>(5, 0)</span> <span>(0, 5)</span></td><td><span>(4, 4)</span> <span>(3, 3)</span></td></tr>
      <tr><th scope="row">点积上界</th><td><b>10</b></td><td><b>8</b></td></tr><tr><th scope="row">实际点积</th><td>5、5</td><td>8、6</td></tr></tbody></table>
      <div class="lc-qmass">完整 softmax 下两页的权重</div>
      <div class="lc-band" aria-hidden="true"><i class="lc-blue" style="flex:296.8263182051532"></i><i class="lc-gold" style="flex:3384.3867805344635"></i></div>
      <div class="lc-qsplit"><b>A 页　8.1%</b><b>B 页　91.9%</b></div>
      <div class="lc-qcompare"><span>完整输出 <b>0.919</b></span><span>只读 A <b>0.000</b></span></div><div class="lc-note">A 页的上界是 10，最大点积只有 5。只读 A 页会漏掉 <b>91.9%</b> 的权重。</div></div></div>
<figcaption><b>图 3</b>　按 <a href="https://arxiv.org/pdf/2406.10774v2#page=4">Quest 第 4 页</a> 构造的例子。A 页的两个 Value 均为 0，B 页均为 1，缩放系数取 1。输出等于 B 页在读入范围内的权重。</figcaption>
</figure>

图中的上界很便宜，但它可能把不同 token 的长处拼到一起。A 页第一行在第一维很大，第二行在第二维很大。上界认为两维可以同时很大，实际上没有任何一行能达到这个分数。页越大，摘要数量越少，也越容易出现这样的误选。即便页内点积估计很准，只看最大值仍可能忽略很多中等分数累积起来的注意力质量。

<details markdown="1">
<summary>页摘要如何给出上界，漏读多少注意力会有影响？</summary>

对页 $P$ 中每一维记录上下界 $l_j,u_j$。忽略公共缩放系数，任一页内 Key 与查询的点积都不超过

$$U(P)=\sum_j \max(q_j l_j, q_j u_j).$$

这个上界适用于有正有负的查询分量。拿上界排前几页，并不能保证得到全局最相关的位置。若要靠上界做精确剪枝，还要证明剩余页不可能影响所求结果。即使已经找到最大的几个点积，普通 softmax 的其余项通常仍有非零贡献。

设被略去位置在完整 softmax 下共占质量 $\epsilon$，保留和丢弃部分分别归一化后输出 $o_S,o_R$。当两部分非空，完整输出为 $(1-\epsilon)o_S+\epsilon o_R$。若所有 Value 的范数不超过 $M$，用 $o_S$ 近似的误差上界是 $2M\epsilon$。这只约束一个注意力头的这一步。换了层、加入残差或进入下一步生成，不能把它当成最终答案的误差界。

</details>

**在训练中学习选择。** [Native Sparse Attention](https://arxiv.org/pdf/2502.11089v2#page=6) 让压缩分支看全局轮廓，选择分支回读重要区块，滑窗分支保留局部细节，再学习如何组合输出。同组查询头尽量共用选中的块，可以避免每个头看得都很少、合起来仍把大部分 KV 搬回来的情况。

[DeepSeek-V3.2](https://arxiv.org/pdf/2512.02556v1#page=4) 则训练了一个轻量索引器。预热时，索引器学习拟合主注意力的分布。进入稀疏训练后，每个查询选 2,048 条 KV，主模型适应选后的上下文，索引器在选中集合上继续对齐。主注意力在预填充时从 $O(L^2)$ 降到 $O(Lk)$，索引器仍需计算成对分数。于是原先不显眼的打分、排序和索引搬运开始影响速度。

**先压缩一段历史，再决定读哪一段。** [DeepSeek-V4 §2.3](https://arxiv.org/pdf/2606.19348v1#page=9) 给出了两种颗粒度。以 [V4-Flash 的配置](https://arxiv.org/pdf/2606.19348v1#page=24) 为例，CSA 每 4 个原始位置产出一个压缩条目，再从压缩历史中选至多 512 条。HCA 每 128 个位置产出一个条目，读取之前所有有效的重压缩条目。两类层都额外读取最近 128 个未压缩位置。

<figure class="lc" id="lc-width">
<div class="lc-flow lc-history"><div class="lc-title">一个查询要读多少条全局 KV？</div><div class="lc-haxes"><span>横轴输入长度，纵轴条目数。每格翻倍。</span></div><div class="lc-plot"><div aria-hidden="true"><div class="lc-yguide" style="top:100.000000%"><span>64</span></div><div class="lc-yguide" style="top:90.909091%"><span>128</span></div><div class="lc-yguide" style="top:81.818182%"><span>256</span></div><div class="lc-yguide" style="top:72.727273%"><span>512</span></div><div class="lc-yguide" style="top:63.636364%"><span>1K</span></div><div class="lc-yguide" style="top:54.545455%"><span>2K</span></div><div class="lc-yguide" style="top:45.454545%"><span>4K</span></div><div class="lc-yguide" style="top:36.363636%"><span>8K</span></div><div class="lc-yguide" style="top:27.272727%"><span>16K</span></div><div class="lc-yguide" style="top:18.181818%"><span>32K</span></div><div class="lc-yguide" style="top:9.090909%"><span>64K</span></div><div class="lc-yguide" style="top:0.000000%"><span>128K</span></div><div class="lc-xguide" style="left:calc((100% - var(--rail)) * 0.0)"><span>8K</span></div><div class="lc-xguide" style="left:calc((100% - var(--rail)) * 0.25)"><span>16K</span></div><div class="lc-xguide" style="left:calc((100% - var(--rail)) * 0.5)"><span>32K</span></div><div class="lc-xguide" style="left:calc((100% - var(--rail)) * 0.75)"><span>64K</span></div><div class="lc-xguide" style="left:calc((100% - var(--rail)) * 1.0)"><span>128K</span></div></div><div class="lc-lineage lc-dense" role="img" aria-label="稠密，8K 时 8,192 条，16K 时 16,384 条，32K 时 32,768 条，64K 时 65,536 条，128K 时 131,072 条"><svg viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false" aria-hidden="true"><polyline points="0,36.363636 25,27.272727 50,18.181818 75,9.090909 100,0.000000" fill="none" stroke="currentColor" stroke-width="2.2" vector-effect="non-scaling-stroke"/></svg><i style="left:calc((100% - var(--rail)) * 0.0);top:36.363636%" data-history="8" data-entries="8192"></i><i style="left:calc((100% - var(--rail)) * 0.25);top:27.272727%" data-history="16" data-entries="16384"></i><i style="left:calc((100% - var(--rail)) * 0.5);top:18.181818%" data-history="32" data-entries="32768"></i><i style="left:calc((100% - var(--rail)) * 0.75);top:9.090909%" data-history="64" data-entries="65536"></i><i style="left:calc((100% - var(--rail)) * 1.0);top:0.000000%" data-history="128" data-entries="131072"></i><span class="lc-endlabel" style="top:0.000000%"><b>稠密</b> <span>131,072</span></span></div><div class="lc-lineage lc-dsa" role="img" aria-label="DSA，8K 时 2,048 条，16K 时 2,048 条，32K 时 2,048 条，64K 时 2,048 条，128K 时 2,048 条"><svg viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false" aria-hidden="true"><polyline points="0,54.545455 25,54.545455 50,54.545455 75,54.545455 100,54.545455" fill="none" stroke="currentColor" stroke-width="2.2" vector-effect="non-scaling-stroke"/></svg><i style="left:calc((100% - var(--rail)) * 0.0);top:54.545455%" data-history="8" data-entries="2048"></i><i style="left:calc((100% - var(--rail)) * 0.25);top:54.545455%" data-history="16" data-entries="2048"></i><i style="left:calc((100% - var(--rail)) * 0.5);top:54.545455%" data-history="32" data-entries="2048"></i><i style="left:calc((100% - var(--rail)) * 0.75);top:54.545455%" data-history="64" data-entries="2048"></i><i style="left:calc((100% - var(--rail)) * 1.0);top:54.545455%" data-history="128" data-entries="2048"></i><span class="lc-endlabel" style="top:54.545455%"><b>DSA</b> <span>2,048</span></span></div><div class="lc-lineage lc-hca" role="img" aria-label="HCA，8K 时 64 条，16K 时 128 条，32K 时 256 条，64K 时 512 条，128K 时 1,024 条"><svg viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false" aria-hidden="true"><polyline points="0,100.000000 25,90.909091 50,81.818182 75,72.727273 100,63.636364" fill="none" stroke="currentColor" stroke-width="2.2" vector-effect="non-scaling-stroke"/></svg><i style="left:calc((100% - var(--rail)) * 0.0);top:100.000000%" data-history="8" data-entries="64"></i><i style="left:calc((100% - var(--rail)) * 0.25);top:90.909091%" data-history="16" data-entries="128"></i><i style="left:calc((100% - var(--rail)) * 0.5);top:81.818182%" data-history="32" data-entries="256"></i><i style="left:calc((100% - var(--rail)) * 0.75);top:72.727273%" data-history="64" data-entries="512"></i><i style="left:calc((100% - var(--rail)) * 1.0);top:63.636364%" data-history="128" data-entries="1024"></i><span class="lc-endlabel" style="top:63.636364%"><b>HCA</b> <span>1,024</span></span></div><div class="lc-lineage lc-csa" role="img" aria-label="CSA，8K 时 512 条，16K 时 512 条，32K 时 512 条，64K 时 512 条，128K 时 512 条"><svg viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false" aria-hidden="true"><polyline points="0,72.727273 25,72.727273 50,72.727273 75,72.727273 100,72.727273" fill="none" stroke="currentColor" stroke-width="2.2" vector-effect="non-scaling-stroke"/></svg><i style="left:calc((100% - var(--rail)) * 0.0);top:72.727273%" data-history="8" data-entries="512"></i><i style="left:calc((100% - var(--rail)) * 0.25);top:72.727273%" data-history="16" data-entries="512"></i><i style="left:calc((100% - var(--rail)) * 0.5);top:72.727273%" data-history="32" data-entries="512"></i><i style="left:calc((100% - var(--rail)) * 0.75);top:72.727273%" data-history="64" data-entries="512"></i><i style="left:calc((100% - var(--rail)) * 1.0);top:72.727273%" data-history="128" data-entries="512"></i><span class="lc-endlabel" style="top:72.727273%"><b>CSA</b> <span>512</span></span></div><span class="lc-crossmark" aria-hidden="true" style="left:calc((100% - var(--rail)) * .75);top:72.727273%"></span></div><div class="lc-hlegend"><strong>64K 时，CSA 和 HCA 各读 512 条。</strong>到 128K，CSA 仍读 512 条，HCA 增至 1,024 条。</div></div>
<figcaption><b>图 4</b>　按 <a href="https://arxiv.org/pdf/2512.02556v1#page=4">V3.2</a> 和 <a href="https://arxiv.org/pdf/2606.19348v1#page=24">V4-Flash</a> 估算。稠密注意力和 DSA 读原始位置，CSA 和 HCA 读压缩条目。未计索引和滑窗，条目数不能直接换算成延迟。</figcaption>
</figure>

同样读 512 条，CSA 和 HCA 看到的内容却不同。在 64K 输入下，CSA 从 16,384 个压缩条目中选 512 个，HCA 把 512 个重压缩条目全部读完。前者要花成本挑选，后者把更长的片段压进一个条目。两者能否保留 `timeout_ms` 这样的细节，不能从条目数直接推断。

把筛选放在哪里，会影响最终结果。如果原模型按稠密注意力训练，推理时临时跳过一部分 Key，输出分布可能随之改变。原生稀疏模型则在训练时就学习如何使用筛选后的历史。评估两者，除了看算子耗时，还得看模型能否找到那行定义，能否分辨两个相似的参数名。

即使每个查询只看 2K 历史，下一个查询仍要等上一个 token 确定。这个等待过程能缩短吗？

## 投机解码与串行依赖

假如补全模型已经写出了 `url`，接下来很可能是逗号，后面才是容易猜错的参数名。为了一个逗号再单独跑一遍大模型，代价和写出那个参数名差不多。

投机解码让一个成本较低的草稿模型先给出若干候选，再让原来的大模型并行验证。下文称后者为目标模型。上一节提到的稀疏检索还可以只交给草稿用。只要目标验证和采样修正保持正确，草稿漏读证据的损失主要体现在通过的候选变少。

2018 年，Stern 等人提出了 [Blockwise Parallel Decoding](https://arxiv.org/pdf/1811.03115v1#page=2)。在同一前缀上先预测未来几个位置，再把整段送给主模型，保留从头开始连续猜对的部分。每多猜对一步，目标模型就有机会省去一次单独的前向计算。

假设草稿在 `client.fetch(` 后提议了四段。为方便阅读，把每一段当成一个 token，不对应具体分词器。

<figure class="lc" id="lc-verify">
<div class="lc-panel" data-lc="verify"><div class="lc-title">草稿猜错后，还能保留几步？</div><div data-lc-controls hidden><div class="lc-choice" role="group" aria-label="目标模型的判断"><span>目标模型的判断</span><div><button type="button" data-set="mode" data-val="two" aria-pressed="true">第三处不符</button><button type="button" data-set="mode" data-val="zero" aria-pressed="false">第一处不符</button><button type="button" data-set="mode" data-val="four" aria-pressed="false">全部通过</button></div></div></div><div class="lc-content" aria-live="polite" aria-atomic="true"><div class="lc-prefix">已有前缀　<code>client.fetch(</code></div><div class="lc-tokens"><div class="lc-token lc-green"><span>url</span><small>通过</small></div><div class="lc-token lc-green"><span>, </span><small>通过</small></div><div class="lc-token lc-rust"><span>timeout</span><small>拒绝</small></div><div class="lc-token lc-muted"><span>=</span><small>作废</small></div></div>
      <div class="lc-code"><span>本轮输出</span><samp>url, <b>timeout_ms</b></samp></div><div class="lc-note">连续通过 2 个，目标补上 <strong>timeout_ms</strong>。后面 1 个位置按旧前缀算出，全部作废。本轮共推进 3 个位置。</div></div></div>
<figcaption><b>图 5</b>　贪心验证示意。候选按连续前缀通过。下方突出显示的部分由目标模型直接给出。</figcaption>
</figure>

目标模型能并行算出这四个位置的条件分布，因为候选序列已经给定，用因果掩码就能保证每个位置只看到自己的前缀。第三个候选一旦被拒，第四个位置的分布就建立在错误前缀上。即便第四个符号恰好猜对了，也不能直接保留。若全部猜中，最后一个位置的输出还可以多给一个 token。

### 随机采样如何保持原分布

贪心解码可以逐个比对 argmax。随机采样时，两个模型即使分布完全相同，独立抽样也可能抽到不同的词。只接受两次抽样相同的结果，会浪费很多本来可用的草稿。

[Leviathan 等人](https://arxiv.org/pdf/2211.17192v2#page=3) 和 [Chen 等人](https://arxiv.org/pdf/2302.01318v1#page=4) 的做法可以用一个小例子说明。假设下一步只可能输出 A、B、C，目标模型给它们的概率分别是 20%、50%、30%，草稿给的是 60%、30%、10%。草稿把 A 猜得太多，B 和 C 猜得太少。

在同一个前缀上反复采样，草稿提出的 B 和 C 可以全部接受。每次草稿提出 A，只以三分之一的概率接受。这样，直接输出 A 的概率就是 60% × 1/3 = 20%。**这时 A 的份额已经够了。** 被拒绝的那 40% 还要分给谁？

<figure class="lc" id="lc-sample">
<div class="lc-panel" data-lc="sample"><div class="lc-title">拒绝后按目标重抽，会怎样？</div><div class="lc-rinput"><div class="lc-fine">同一前缀抽 100 次，表中为期望次数。</div>
      <table class="lc-sheet lc-reject" aria-label="100 次采样中各个词的期望次数"><thead><tr><th scope="col">次数</th><th scope="col">A</th><th scope="col">B</th><th scope="col">C</th></tr></thead>
      <tbody><tr class=""><th scope="row">目标需要</th><td>20</td><td>50</td><td>30</td></tr><tr class="lc-overA"><th scope="row">草稿提议</th><td>60</td><td>30</td><td>10</td></tr><tr class=""><th scope="row">直接接受</th><td>20</td><td>30</td><td>10</td></tr><tr class="lc-deficit"><th scope="row">还缺</th><td>0</td><td>20</td><td>20</td></tr></tbody></table>
      <div class="lc-rnew">A 被拒了 40 次。<strong>这 40 次怎么补？</strong></div></div><div data-lc-controls hidden><div class="lc-choice" role="group" aria-label="重抽规则"><span>重抽规则</span><div><button type="button" data-set="rule" data-val="target" aria-pressed="true">按目标重抽</button><button type="button" data-set="rule" data-val="gap" aria-pressed="false">只补缺口</button></div></div></div><div class="lc-content" aria-live="polite" aria-atomic="true"><div class="lc-legend"><span class="lc-key lc-blue">直接接受</span><span class="lc-key lc-gold">重抽补入</span><span class="lc-aim">目标次数</span></div>
      <div class="lc-routset"><div class="lc-rout">
        <b>A</b><div class="lc-rbar" aria-hidden="true">
        <i style="width:40%"></i><i style="width:16%"></i>
        <span style="left:40%"></span></div>
        <span class="lc-add">20 + 8 = <b>28</b></span>
        <b class="lc-off">多 8</b></div><div class="lc-rout">
        <b>B</b><div class="lc-rbar" aria-hidden="true">
        <i style="width:60%"></i><i style="width:40%"></i>
        <span style="left:100%"></span></div>
        <span class="lc-add">30 + 20 = <b>50</b></span>
        <b class="lc-match">正好</b></div><div class="lc-rout">
        <b>C</b><div class="lc-rbar" aria-hidden="true">
        <i style="width:20%"></i><i style="width:24%"></i>
        <span style="left:60%"></span></div>
        <span class="lc-add">10 + 12 = <b>22</b></span>
        <b class="lc-off">少 8</b></div></div><div class="lc-note">按目标分布重抽，A 又分到 40 × 20% = <strong>8 次</strong>。A 的概率从目标的 20% 变成 28%，C 只剩 22%。</div></div></div>
<figcaption><b>图 6</b>　竖线是目标次数。看 A 这一行，重抽时多分给 A 的次数会越过竖线。</figcaption>
</figure>

把这个例子写成一般形式。设目标分布为 $p$，草稿分布为 $q$。草稿抽到 $x$ 时，以 $\min(1,p(x)/q(x))$ 的概率接受。遇到第一个拒绝位置，就按各词还缺的概率 $\max(p-q,0)$ 归一化后重抽一次，并结束本轮。上面的例子里，重抽时 B 和 C 各占一半，A 的概率为零。

<details markdown="1">
<summary>为什么按缺口重抽，能恢复目标分布？</summary>

草稿先以 $q(x)$ 的概率抽到 $x$，再按上面的比例接受。两者相乘，直接接受这条路径给 $x$ 的概率是 $\min(p(x),q(x))$。

把所有词的这部分概率相加，得到总接受率 $\alpha=\sum_x\min(p(x),q(x))$。它等于 $1-\mathrm{TV}(p,q)$，其中 TV 是总变差距离。剩下的 $1-\alpha$ 要按各词缺少的概率来分。拒绝后的条件分布为

$$r(x)=\frac{\max(p(x)-q(x),0)}{1-\alpha}.$$

拒绝后再抽到 $x$ 这条路径贡献 $(1-\alpha)r(x)$，恰好补足直接接受时缺少的部分。两条路径合起来就是 $p(x)$。当 $\alpha=1$ 时总是接受，无须构造修正分布。草稿不会抽到 $q(x)=0$ 的词，修正分布仍可给这些词分配质量。

每个前缀都做正确的条件采样，就能逐步恢复目标的联合分布。温度、top-p、禁词、语法约束等变换都要计入实际使用的 $p$ 和 $q$。树形候选和有依赖的块提议还要核对各自的采样协议。分布一致也不要求同一随机种子产生逐字相同的文本。

</details>

### 草稿模型的发展脉络

起草甚至可以不用神经网络。若光标前的一段代码刚在提示里出现过，就能把上次紧跟在后面的几个 token 拿来验证。复制文件头、重复调用同一个 API 时，这种 n-gram 匹配很便宜。第一次出现的接口，往往找不到可直接照抄的后缀。

投机采样也可以直接配一个词表兼容的小模型。模型越小，起草越快，却越容易在开头几步就与目标分布分离。后来的工作分别尝试增加候选覆盖、让草稿读到更多目标内部信息，以及缩短草稿自身的串行路径。

**树形候选。** [SpecInfer](https://arxiv.org/pdf/2305.09781v4#page=5) 把若干候选合成前缀树。[Medusa](https://arxiv.org/pdf/2401.10774v3#page=3) 从同一主干接出多个预测头，再把不同位置的候选组合起来。验证时，每个节点可以读公共历史、自己的祖先和自己，不能读兄弟分支。树越宽，覆盖的分支越多，验证却要为那些最终被丢弃的分支计算。Medusa 还讨论了按典型性接受的方案，采用宽松条件时需要另做质量评估。

**特征复用。** [EAGLE](https://arxiv.org/pdf/2401.15077v3#page=3) 让草稿在特征空间继续推演，同时输入前一步实际采出的 token，消除“同一隐藏状态会采出不同词”的不确定性。[EAGLE-2](https://arxiv.org/pdf/2406.16858v2#page=4) 用置信度决定树往哪里长。[EAGLE-3](https://arxiv.org/pdf/2503.01840v3#page=5) 把低、中、高层特征融合起来，直接训练 token 预测，还让模型在训练时接触自己前几步产生的状态。另一条路线在预训练时就加入未来位置的预测任务。[DeepSeek-V3 的 MTP 模块](https://arxiv.org/pdf/2412.19437v2#page=11) 可在部署时移除，也可用来提出草稿。

**并行起草。** [DFlash](https://arxiv.org/pdf/2602.06036v2#page=4) 将目标特征注入草稿各层。给定一个已知 token 和若干掩码位置，草稿主干一次前向就为整块生成候选。代价是相邻位置很难根据彼此实际采到的词作出调整。比如模型知道这里可能出现 `read_file` 或 `open_stream`，把两个位置独立采样，仍可能拼出 `read_stream`。[DSpark](https://arxiv.org/pdf/2607.05147v1#page=6) 在并行主干后加轻量条件头，让后续位置根据已经选出的词修正预测。它还会估算把低置信度尾部送去验证是否划算。

把候选放在同一轮里验证还有一个好处。每个位置的 Query 都不同，但它们之前的 128K 历史是相同的。分块得当，多个 Query 可以共用一次读入的 KV。如果计算单元本来已经很忙，额外的验证行也可能拖慢整轮。

<details markdown="1">
<summary>一轮验证 16 个位置，为什么平均只推进两三个 token？</summary>

设最多验证 $m$ 个新候选，$A_i$ 表示前 $i$ 个候选全部通过。忽略 EOS 和长度截断，以每轮推进的 token 数定义 $\tau$，计入修正或奖励给出的那一个。由尾概率求和可得

$$\tau=1+\sum_{i=1}^{m}\Pr(A_i).$$

若每一步在前面都通过的条件下仍以固定概率 $\alpha$ 接受，才可简写为 $1+\alpha+\cdots+\alpha^m$。例如 $\alpha=0.6$，即使允许 15 个候选，均值也只有约 2.50。相邻预测往往相关，实际应统计各位置的前缀存活率。

[Bifocal §3.1](https://arxiv.org/pdf/2612.47059v2#page=3) 的块长 $\gamma$ 含一个待写入的已知 token，最多新提议 $\gamma-1$ 个。它把本轮已知 token 和通过的前缀写入缓存，修正或奖励 token 留作下轮的已知起点。因此稳态每轮前进 $1+k$ 个位置，$k$ 是通过的新候选数。有些论文用 $\gamma$ 表示新候选数，比较前要先把这一个位置对齐。

</details>

### 一轮该提议几个候选

预期能多写一个位置，值得多花几毫秒？假设当前每轮平均推进 3 个位置，用时 15 ms。再增加一个候选，只有前面的候选和它自己都通过，才会多推进一步。如果这件事的概率是 10%，平均收益就是 0.1 个位置。按原来的速度，只有新增成本低于 0.5 ms，才值得把它送去验证。

<figure class="lc" id="lc-length">
<div class="lc-panel" data-lc="length"><div class="lc-title">一轮验证几个候选最快？</div><div data-lc-controls hidden><div class="lc-choice" role="group" aria-label="条件接受率"><span>条件接受率</span><div><button type="button" data-set="alpha" data-val="35" aria-pressed="false">35%</button><button type="button" data-set="alpha" data-val="60" aria-pressed="true">60%</button><button type="button" data-set="alpha" data-val="85" aria-pressed="false">85%</button></div></div><div class="lc-choice" role="group" aria-label="每多验一个的增量耗时"><span>每多验一个的增量耗时</span><div><button type="button" data-set="cost" data-val="0.15" aria-pressed="false">0.15 ms</button><button type="button" data-set="cost" data-val="0.65" aria-pressed="true">0.65 ms</button><button type="button" data-set="cost" data-val="2" aria-pressed="false">2.00 ms</button></div></div></div><div class="lc-content" aria-live="polite" aria-atomic="true"><div class="lc-fine">估算速度（0–500 token/s）。虚线标出逐个生成的基准速度，星号表示最快的一档。</div>
    <div class="lc-curve lc-speed"><div class="lc-cpoint lc-gold"><span>逐个生成</span><i aria-hidden="true"><b style="width:20%"></b></i><strong>100.0</strong></div><div class="lc-cpoint lc-blue"><span>1 个</span><i aria-hidden="true"><b style="width:25.29644268774703%"></b></i><strong>126.5</strong></div><div class="lc-cpoint lc-blue"><span>2 个</span><i aria-hidden="true"><b style="width:29.47368421052631%"></b></i><strong>147.4</strong></div><div class="lc-cpoint lc-green"><span>4 个</span><i aria-hidden="true"><b style="width:31.583561643835615%"></b></i><strong>157.9</strong></div><div class="lc-cpoint lc-blue"><span>8 个</span><i aria-hidden="true"><b style="width:28.776811162790693%"></b></i><strong>143.9</strong></div><div class="lc-cpoint lc-blue"><span>15 个</span><i aria-hidden="true"><b style="width:22.982020436994354%"></b></i><strong>114.9</strong></div></div><div class="lc-note">这几档中，<strong>每轮提议 4 个</strong>最快。平均推进 2.31 个位置，用时 14.60 ms。提议 15 个时，平均推进 2.50 个位置，整轮用时 21.75 ms。</div></div></div>
<figcaption><b>图 7</b>　假设单次自回归用时 10 ms，起草整块另用 2 ms，验证每个新增位置花费相同。逐个生成时只有自回归开销。各档假设条件接受率相同，未计截断和调度。此图为算例。</figcaption>
</figure>

把条件接受率调到 35%，再把每个位置的验证成本调到 2 ms，最快的一档就会退回逐个生成。即使草稿偶尔能连中几次，整轮也可能比逐个生成慢。实际系统可以统计通过第一个、第二个、第三个位置的轮次占比，再在各批量下实测多验一行要花多少时间。遇到一次要分配新页或切换计算图的边界，新增一行的成本可能突然跳高。

把每轮平均推进的位置数除以平均轮时，就得到了单条请求的解码速度。把草稿做大，有机会多猜对几个位置，也可能拖长轮时。还有一笔开销只看单请求速度很难发现，草稿为了随时回看那行接口定义，可能也在显存里留着 128K 的历史。

## KV Cache 与并发容量

回到开头那个 56 GiB 的 KV 池。三条 128K 请求各占 18 GiB，合计 54 GiB。现在给每条请求配一个五层草稿，头数、维度和精度与前面的例子相同。每条请求多出 2.50 GiB，三条合计就要 61.50 GiB。即便每轮只选几百个位置，保留完整草稿历史仍会让可同时容纳的请求从三条变成两条。

稀疏注意力决定这一轮访问哪些位置，缓存策略决定下一轮想回看时，这些位置是否还在，在哪里。

<figure class="lc" id="lc-life">
<div class="lc-tablewrap lc-sheetframe lc-policy"><table class="lc-sheet lc-left"><caption>暂时用不到的一页 KV，留在哪里？</caption><thead><tr><th scope="col">处理方式</th><th scope="col">显存</th><th scope="col">下次用到这一页</th></tr></thead><tbody><tr><th scope="row">留在显存</th><td>继续占用</td><td>直接读，其他请求可用的空间变少。</td></tr><tr><th scope="row">移到主存</th><td>可释放</td><td>先传回显存。预取不及时，请求就得等。</td></tr><tr><th scope="row">丢弃副本</th><td>可释放</td><td>从可用前缀重算，或接受缺页带来的近似误差。</td></tr></tbody></table></div>
<figcaption><b>表 1</b>　这里假设页面没有其他引用。若仍有请求在共享，释放本条请求的引用不会立刻腾出显存。</figcaption>
</figure>

### 每个位置要存多少字节

[MQA](https://arxiv.org/pdf/1911.02150v1#page=4) 让所有查询头共享一对 KV 头。[GQA](https://arxiv.org/pdf/2305.13245v3#page=2) 把查询头分组，每组使用一对 KV 头。按前面的 36 层、128 维和 BF16 计算，如果把 32 个查询头各配一对独立 KV 头，128K 需要 72 GiB。改成 8 组是 18 GiB，全部共享是 2.25 GiB。这是三种结构的容量对照，改动已有模型的头数还涉及训练和质量验证。

[DeepSeek-V2 的 MLA](https://arxiv.org/pdf/2405.04434v5#page=7) 进一步把每个位置的 K 和 V 联合投影为一个低维潜向量，另存旋转位置编码需要的部分。解码时可以把部分升维矩阵合并到查询或输出投影，避免先把整个历史展开。这样能降低 KV 流量。代价是当一批查询同时到达时，每个查询可能要在较宽的潜空间里计算。

还有两种不同的压缩思路。[KIVI](https://arxiv.org/pdf/2402.02750v2#page=4) 利用 Key 和 Value 的数值分布差异，K 按通道量化，V 按 token 量化，近期还保留高精度区域。[Kimi Linear](https://arxiv.org/pdf/2510.26692v2#page=6) 则用三层 KDA 搭配一层全局 MLA，大部分层把历史更新到固定大小的递归状态里。前者改存储精度，后者连可供回看的历史形态也变了。

这个差别会影响投机解码。一个 2.50 GiB 的完整草稿在 Qwen3-8B 旁边只相当于目标状态的 14% 左右。[Bifocal 图 4](https://arxiv.org/pdf/2612.47059v2#page=8) 把同样的草稿放到 Kimi Linear 的状态预算旁边，比例变成了 **2.49 倍**。这是统一口径的容量推算，论文没有在这五种目标模型上都实际部署同一套草稿。

再看一种做法。假设草稿只给开头 16 个位置和最近 512 个位置分配空间，私有缓存就有了 528 个位置的上限。暂且把如何找回远处的定义放到一边，先算这会给并发带来什么变化。

<figure class="lc" id="lc-capacity">
<div class="lc-panel" data-lc="capacity"><div class="lc-title">加入草稿后，还能容纳几条请求？</div><div data-lc-controls hidden><div class="lc-choice" role="group" aria-label="长度"><span>长度</span><div><button type="button" data-set="k" data-val="8" aria-pressed="false">8K</button><button type="button" data-set="k" data-val="32" aria-pressed="false">32K</button><button type="button" data-set="k" data-val="64" aria-pressed="false">64K</button><button type="button" data-set="k" data-val="128" aria-pressed="true">128K</button></div></div><div class="lc-choice" role="group" aria-label="可用 KV 池"><span>可用 KV 池</span><div><button type="button" data-set="pool" data-val="56" aria-pressed="true">56 GiB</button><button type="button" data-set="pool" data-val="112" aria-pressed="false">112 GiB</button></div></div></div><div class="lc-content" aria-live="polite" aria-atomic="true"><div class="lc-legend"><span class="lc-key lc-blue">目标 KV</span><span class="lc-key lc-gold">私有草稿 KV</span><span class="lc-key lc-empty">剩余空间</span></div><div class="lc-plan"><div><b>仅目标模型</b><strong>3 路</strong></div>
      <div class="lc-band" aria-hidden="true" style="--pitch:32.142857142857146%">
        <i class="lc-blue" style="flex:19327352832"></i><i class="lc-blue" style="flex:19327352832"></i><i class="lc-blue" style="flex:19327352832"></i><i class="lc-empty" style="flex:2147483648"></i>
      </div>
      <small>单路 18.00 GiB　·　池内余 2.00 GiB</small></div><div class="lc-plan"><div><b>草稿存完整历史</b><strong>2 路</strong></div>
      <div class="lc-band" aria-hidden="true" style="--pitch:36.607142857142854%">
        <i class="lc-blue" style="flex:19327352832"></i><i class="lc-gold" style="flex:2684354560"></i><i class="lc-blue" style="flex:19327352832"></i><i class="lc-gold" style="flex:2684354560"></i><i class="lc-empty" style="flex:16106127360"></i>
      </div>
      <small>单路 20.50 GiB　·　池内余 15.00 GiB</small></div><div class="lc-plan"><div><b>草稿只存 528 个位置</b><strong>3 路</strong></div>
      <div class="lc-band" aria-hidden="true" style="--pitch:32.160840715680806%">
        <i class="lc-blue" style="flex:19327352832"></i><i class="lc-gold" style="flex:10813440"></i><i class="lc-blue" style="flex:19327352832"></i><i class="lc-gold" style="flex:10813440"></i><i class="lc-blue" style="flex:19327352832"></i><i class="lc-gold" style="flex:10813440"></i><i class="lc-empty" style="flex:2115043328"></i>
      </div>
      <small>单路 18.01 GiB　·　池内余 1.97 GiB</small></div><div class="lc-note">草稿从 <strong>2.50 GiB</strong> 降到 <strong>10.31 MiB</strong>。私有部分减少 99.6%，两份 KV 相加后减少 12.1%。按容量能多放 1 路。</div></div></div>
<figcaption><b>图 8</b>　每一格代表一条请求，灰色为池内余量。按 BF16 计算，池中已扣除权重，忽略分配开销、临时状态和后续增长。<a href="https://arxiv.org/pdf/2612.47059v2#page=9">论文表 5</a> 另有 128K 实测。</figcaption>
</figure>

### 页、前缀与冷热历史

服务端不知道每条请求最后要生成多长。按最大长度提前为每个请求预留连续空间，许多位置会一直空着。[PagedAttention](https://arxiv.org/pdf/2309.06180v1#page=6) 用块表把逻辑连续的历史映射到分散的物理页，写满一页再申请下一页。多个分支共享只读前缀，需要修改末页时再复制。页越小，尾部浪费通常越少，间接寻址和调度的次数却更多。

假设同一个用户对同一份代码连续提问。两次请求的模型、位置编码、适配器和提示模板一致，就可以复用开头完全相同的 token 所对应的状态。[SGLang 的 RadixAttention](https://arxiv.org/pdf/2312.07104v2#page=4) 在前缀树上寻找最长可复用前缀，减少重复预填充。若用户在文件最前面插入了一句话，后面即使仍有一大段字面相同的代码，其隐藏状态也已经有了不同的因果历史。

这里有两种很容易混淆的共享。前缀复用发生在多个请求之间，主要节省重复计算和相同页的存储。如果让同一条请求内的目标和草稿共用一部分历史，即使这段提示第一次出现，也能省下一份存储。后面的 Bifocal 案例讨论的就是这种共享。

如果想再省一部分容量，可以淘汰、迁出或者重算。三条路对下一次查找的影响完全不同。

- [StreamingLLM](https://arxiv.org/pdf/2309.17453v4#page=4) 留下开头少量吸收注意力的位置和最近窗口。[H₂O](https://arxiv.org/pdf/2306.14048v3#page=3) 参考历史累积注意力保留高贡献位置，[SnapKV](https://arxiv.org/pdf/2404.14469v2#page=5) 则在提示末端设观测窗口，估计生成阶段各头还会用到哪些位置。若只有这一份状态，淘汰后就不能直接回看。长时间稳定生成与记得中段某一行代码是两项不同的能力。
- [ShadowKV](https://arxiv.org/pdf/2410.21465v3#page=4) 利用旋转前 Key 的低秩结构，把 Value 放到主存，按需重构和取回。[Spin](https://arxiv.org/pdf/2604.26837v1#page=5) 进一步把不同的稀疏访问方式映射到统一页面，按局部性安排驻留。命中率高时，许多访问可以留在显存中。每步都换一批页，传输便容易挡在验证之前。
- 跨轮次或跨机器复用时，[LMCache](https://arxiv.org/pdf/2510.09665v2#page=3) 这类系统负责在不同介质间保存和传送 KV。若取回时间超过重新预填充的时间，缓存命中也未必划算。[V4 报告第 23 页](https://arxiv.org/pdf/2606.19348v1#page=23) 还给出了一个具体边界，压缩历史命中后，末尾未凑满压缩块的部分仍可能要重新计算。

<details markdown="1">
<summary>怎样给一次冷页读取估个时间？</summary>

假设需要取回 64 页，每页 64 KiB，合计 4 MiB。在有效带宽为 32 GB/s 的假设下，单算连续传输约需 0.131 ms。若 64 个读取都必须独立串行发起，且每次额外花 5 μs，又要增加 0.320 ms。若能合并为一次请求，或提前一轮取到显存，落在关键路径上的时间便不同。

把这笔账用于真实系统，要量出物理字节、传输次数、排队时间、与计算重叠的比例，以及读回却没被使用的页。这里的页大小和带宽都是演示参数。

</details>

### 拒绝候选以后，哪些状态要撤回

回到 `timeout` 和 `timeout_ms`。假设压缩器每收齐四个位置就写一条记录，现在已提交了三个位置，两个候选恰好都能填上第四个空位。它们共享前三个位置，却会产生不同的第四项。如果先把第一条分支合入永久记录，再改成接受第二条分支，只删掉第一条的原始 KV 就晚了，压缩结果里还留着它的信息。

[Liu 和 Li 在 DeepSeek-V4 上的实现](https://arxiv.org/pdf/2609.24698v1#page=5) 为各分支隔离压缩结果和中间状态。验证结束，只有通过的路径才能更新持久缓存。滑窗层要更新对应的行，压缩层还要更新已经合并的条目和尚未凑满一组的中间结果。这解释了为什么把链式投机换成树形，有时要一起重写验证掩码、缓存管理和调度。

现在假设这三条请求都能放进显存，草稿也知道该读哪些位置。相同数量的 KV，连续存放和分散在数百页里，GPU 实际花的时间仍可能相差很大。

## 软硬件协同与数据搬运

如果把预填充的每个注意力分数都写回显存，128K 提示单头的 85.9 亿个有效分数，即使用两字节表示，也要占约 16 GiB。算出概率后还得再读回来。有些中间结果根本不用离开芯片。

### 分块计算怎样得到同一个 softmax

[在线 softmax](https://arxiv.org/pdf/1805.02867v2#page=2) 给出了一个很有用的性质。把一组 Key、Value 拆成两段，各自算出的归一化输出是 $o_1,o_2$，对应的对数归一化项是 $\Lambda_1,\Lambda_2$。取 $Z=\log(e^{\Lambda_1}+e^{\Lambda_2})$，完整输出可以写成

$$o=e^{\Lambda_1-Z}o_1+e^{\Lambda_2-Z}o_2.$$

两段历史可以分别是最近的一小段和按索引挑出的远处位置。两段结果不能直接取平均。比如一段的未归一化权重总和是 9，另一段是 1，合并后应该按九比一分配。工程中用稳定的 log-sum-exp 计算，空分支直接跳过。

<figure class="lc" id="lc-merge">
<div class="lc-panel" data-lc="merge"><div class="lc-title">两段的输出能直接平均吗？</div><div data-lc-controls hidden><div class="lc-choice" role="group" aria-label="近端 Λ 减远端 Λ"><span>近端 Λ 减远端 Λ</span><div><button type="button" data-set="delta" data-val="-4" aria-pressed="false">−4</button><button type="button" data-set="delta" data-val="-2" aria-pressed="false">−2</button><button type="button" data-set="delta" data-val="0" aria-pressed="false">0</button><button type="button" data-set="delta" data-val="2" aria-pressed="false">+2</button><button type="button" data-set="delta" data-val="4" aria-pressed="true">+4</button></div></div></div><div class="lc-content" aria-live="polite" aria-atomic="true"><div class="lc-pipes">
      <div class="lc-blue"><strong>近端和当前块</strong><span>分段输出 0</span><small>连续读取</small></div>
      <div class="lc-green"><strong>远端历史</strong><span>分段输出 1</span><small>按索引读取</small></div></div>
      <div class="lc-merge">↘　按各自权重合并　↙</div>
      <div class="lc-band" aria-hidden="true"><i class="lc-blue" style="flex:0.9820137900379085"></i><i class="lc-green" style="flex:0.01798620996209156"></i></div>
      <div class="lc-legend"><span class="lc-key lc-blue">近端和当前块 98.2%</span><span class="lc-key lc-green">远端 1.8%</span></div><div class="lc-note">0 × 98.2% ＋ 1 × 1.8% ≈ <b>0.018</b>。简单平均会得到 0.500。</div></div></div>
<figcaption><b>图 9</b>　Λ 是对应分段注意力分数的 log-sum-exp。例中近端输出为 0，远端为 1，因此合并结果恰好等于远端权重。</figcaption>
</figure>

[FlashAttention](https://arxiv.org/pdf/2205.14135v2#page=4) 在预填充和训练中把 Q、K、V 切成片上能容纳的块，边扫描边更新行最大值、分母和加权和，避免把完整的分数矩阵写回高带宽显存（HBM）。稠密版本仍计算全部可见点积。[FlashAttention-2](https://arxiv.org/pdf/2307.08691v1#page=5) 沿序列维增加并行度，调整线程分工，减少非矩阵运算与共享内存通信。

逐 token 解码只有少量查询行，把并行度全押在 Query 维上会让许多计算单元空闲。[Flash-Decoding](https://pytorch.org/blog/flash-decoding/) 改为切分长 KV，多组线程分别读取历史，再归并局部结果。分得越细，可并行的工作越多，中间结果和最后的归并也越多。

同一条恒等式还允许把连续窗口交给常规注意力，把零散的远端位置交给专用内核。两边用不同的方式取数，只要分别保留归一化项，仍然能得到所有选中位置上的联合注意力。

### 计算便宜以后，数据布局更重要

[FlashAttention-3](https://arxiv.org/pdf/2407.08608v2#page=4) 在 Hopper 上让不同线程组分别负责搬运和计算，利用异步矩阵乘把下一块计算与当前块的 softmax 交错起来。[FlashAttention-4](https://arxiv.org/pdf/2603.05451v1#page=7) 针对 Blackwell 的张量内存和矩阵乘能力重新划分工作。矩阵乘变快以后，指数运算和结果重缩放占的时间相对更长，论文甚至用部分普通乘加单元做多项式近似，分担指数单元的工作。

稀疏解码还有一个实际困难。逻辑上相邻的 token 可能分布在不同物理页，选中的位置又随请求而变。[FlashInfer](https://arxiv.org/pdf/2501.01005v2#page=4) 用块稀疏表示和运行时调度组织不同长度的请求。模型定义的选择块、缓存分配的物理页和 GPU 一次载入的计算块，三个尺寸未必一致。把它们全设成同一个数，也不一定能兼顾尾部碎片和访存效率。

假设一次只需取回 496 行，每行 1 KiB，每页 64 行。如果能在源端先收集所需行，链路上只需传 496 KiB。若链路以整页为单位搬运，这 496 行落在哪些页里就很重要。

<figure class="lc" id="lc-layout">
<div class="lc-tablewrap lc-sheetframe lc-transfer"><table class="lc-sheet"><caption>取回 496 行数据的传输成本</caption><thead><tr><th scope="col">触及页数</th><th scope="col">利用率</th><th scope="col">整页传输</th><th scope="col">放大倍数</th></tr></thead><tbody><tr><th scope="row">8</th><td>96.9%</td><td>512 KiB</td><td>1.03×</td></tr><tr><th scope="row">64</th><td>12.1%</td><td>4 MiB</td><td>8.26×</td></tr><tr class="lc-pick"><th scope="row">496</th><td>1.6%</td><td>31 MiB</td><td>64.00×</td></tr></tbody></table></div>
<figcaption><b>表 2</b>　单层算例。按行收集时三种布局都传 496 KiB。利用率为所需行数除以触及页的总行数，放大倍数为其倒数。忽略协议和对齐开销。</figcaption>
</figure>

最分散的情况下，每页只用一行，另外 63 行也跟着过了链路，传输量达到 31 MiB。若数据就在本卡显存，内核可以按索引读取，访问一页通常不需要把整页搬进片上存储。测量时应该区分页表访问、显存读事务和跨设备传输。

<details markdown="1">
<summary>把 BF16 换成 FP4，实际字节量怎么数？</summary>

低比特格式要存数据，还要存缩放因子。以 [FlashMLA 固定版本的 V4.1 格式说明](https://github.com/deepseek-ai/FlashMLA/blob/fd9baddd09827bf67344647b6d7645ed2ea60a26/README.md#L142-L149) 为例，512 维的 FP8 记录用 512 B 存数值，再用 16 B 存缩放，共 528 B。对应的 FP4 记录用 256 B 加 32 B，共 288 B。两者相差约 1.83 倍。

这个版本只允许在指定的主缓存格式下，把上述 FP4 用于 `extra_k_cache`。它不能证明整套模型都用了 FP4，更不能直接推出服务吞吐的倍数。真实部署还要看读请求是否对齐、反量化能否和矩阵乘重叠，以及量化的是草稿还是验证端。

</details>

### 把多条请求放回同一台机器

一条很长的提示开始预填充时，其他请求可能正在等待下一个输出。[Sarathi-Serve](https://arxiv.org/pdf/2403.02310v3#page=6) 把长预填充切成块，给正在解码的请求留下执行机会。[DistServe](https://arxiv.org/pdf/2401.09670v3#page=3) 把两个阶段放在不同设备上，分别配置并行度。[Mooncake](https://arxiv.org/pdf/2407.00079v5#page=3) 则把 KV 的放置、调度和迁移纳入整个集群的设计。

分离部署后，KV 必须到达解码设备。若整个 18 GiB 的历史都要经过一条有效带宽 50 GB/s 的链路，单算传输就约 387 ms。可以逐层发送，可以利用目标端已有的前缀，也可以让接收端只拿缺失的页。实际需要测的是最后有多少传输没能被计算遮住。

跨设备共享还得先确认数据放在哪里。目标和草稿在同一张卡时可以直接读同一页，换成另一种并行划分后，一次本地读取可能就变成了跨卡通信。

<details markdown="1">
<summary>2018—2026 年，四条技术路线分别怎样演进？</summary>

<div id="lc-timeline" class="lc lc-inset"><div class="lc-tablewrap lc-sheetframe lc-years"><table class="lc-sheet lc-left"><caption>四条路线的代表工作</caption><thead><tr><th scope="col">方向</th><th scope="col">2018–2022</th><th scope="col">2023–2024</th><th scope="col">2025–2026</th></tr></thead><tbody><tr><th scope="row">稀疏注意力</th><td data-year="2018–2022"><span><a href="https://arxiv.org/pdf/1904.10509v1">固定连接</a></span></td><td data-year="2023–2024"><span><a href="https://arxiv.org/pdf/2406.10774v2">按查询选页</a></span></td><td data-year="2025–2026"><span><a href="https://arxiv.org/pdf/2512.02556v1">学习索引</a>与<a href="https://arxiv.org/pdf/2606.19348v1">压缩历史</a></span></td></tr><tr><th scope="row">投机解码</th><td data-year="2018–2022"><span><a href="https://arxiv.org/pdf/1811.03115v1">分块验证</a>与<a href="https://arxiv.org/pdf/2211.17192v2">概率修正</a></span></td><td data-year="2023–2024"><span><a href="https://arxiv.org/pdf/2305.09781v4">树形候选</a>与<a href="https://arxiv.org/pdf/2401.15077v3">特征复用</a></span></td><td data-year="2025–2026"><span><a href="https://arxiv.org/pdf/2602.06036v2">并行起草</a>与<a href="https://arxiv.org/pdf/2612.47059v2">借读历史</a></span></td></tr><tr><th scope="row">缓存管理</th><td data-year="2018–2022"><span><a href="https://arxiv.org/pdf/1911.02150v1">共享 KV 头</a></span></td><td data-year="2023–2024"><span><a href="https://arxiv.org/pdf/2309.06180v1">分页管理</a>与<a href="https://arxiv.org/pdf/2405.04434v5">低秩表示</a></span></td><td data-year="2025–2026"><span><a href="https://arxiv.org/pdf/2510.26692v2">混合状态</a>与<a href="https://arxiv.org/pdf/2611.34776v1">跨模型共享</a></span></td></tr><tr><th scope="row">软硬件协同</th><td data-year="2018–2022"><span><a href="https://arxiv.org/pdf/1805.02867v2">在线归一化</a>与<a href="https://arxiv.org/pdf/2205.14135v2">分块计算</a></span></td><td data-year="2023–2024"><span><a href="https://arxiv.org/pdf/2407.08608v2">访存与计算重叠</a></span></td><td data-year="2025–2026"><span><a href="https://arxiv.org/pdf/2603.05451v1">面向新硬件重排计算</a></span></td></tr></tbody></table></div></div>

按代表工作首次公开的时间分段。点击表中的方法可读原文。

</details>

把四条路线放到同一条请求里，最值得重新考虑的是草稿和目标模型的分工。目标模型已经为一份提示做过预填充，某些层连哪些位置值得回看都已经选好了。给它配上投机解码时，有多少工作值得再做一遍？

## Bifocal 如何复用目标模型的历史

[美团 LongCat 团队的 Bifocal](https://arxiv.org/pdf/2612.47059v2#page=1) 讨论了一个具体矛盾。为了少跑几轮目标模型，我们引入草稿。为了让草稿猜对 `timeout_ms`，又得给它看远处的文件。若把这些文件重新存一遍，刚才那笔 56 GiB 的预算就会少容纳一条请求。

作者把近期的词法和语法交给草稿自己处理，把偶尔需要回看的远处信息留在目标模型里。验证一轮时收集到的注意力信号，再用来决定下一轮应该到哪里取数。下文引用[第二版预印本](https://arxiv.org/pdf/2612.47059v2#page=1) 的设置和结果。

比较下面六种设计时，可以先问两个问题。谁保留这份历史？下一轮由谁决定读什么？

<figure class="lc" id="lc-routes">
<div class="lc-tablewrap lc-sheetframe lc-route-matrix"><table class="lc-sheet lc-left"><caption>草稿从哪里读历史？</caption><thead><tr><th scope="col">方案</th><th scope="col">历史存放</th><th scope="col">读取方式</th></tr></thead><tbody><tr><th scope="row"><a href="https://arxiv.org/pdf/2602.06036v2#page=4">DFlash</a></th><td>草稿本身的 KV</td><td>原版读完整历史，滑窗版只读近期。</td></tr><tr><th scope="row"><a href="https://arxiv.org/pdf/2502.17421v4#page=3">LongSpec</a></th><td>局部缓存与目标历史</td><td>通过交叉注意力读目标前缀。</td></tr><tr><th scope="row"><a href="https://arxiv.org/pdf/2612.14420v1#page=3">HiDraft</a></th><td>草稿历史可放主存</td><td>用目标注意力选出要读的草稿页。</td></tr><tr><th scope="row"><a href="https://arxiv.org/pdf/2612.19852v2#page=4">DSparse</a></th><td>草稿历史与索引 Key</td><td>同一块候选共享一次选择的结果。</td></tr><tr><th scope="row"><a href="https://arxiv.org/pdf/2611.34776v1#page=8">DFly2</a></th><td>复用目标历史</td><td>读配对层 KV，可复用目标的稀疏索引。</td></tr><tr><th scope="row"><a href="https://arxiv.org/pdf/2612.47059v2#page=4">Bifocal</a></th><td>草稿保留近端，远端共享</td><td>选取目标层的远端位置，与近端合用。</td></tr></tbody></table></div>
<figcaption><b>表 3</b>　点击方案名可读论文。各工作使用的目标模型与负载不同，表中只比较历史的存储和读取方式。</figcaption>
</figure>

更早的 [TriForce](https://arxiv.org/pdf/2404.11912v3#page=6) 和 [MagicDec](https://arxiv.org/pdf/2408.11049v5#page=5) 还展示了自投机的思路。与其另外训练一个小模型，也可以让目标模型先用缩减后的历史做一次较便宜的预测，再用原有路径校验。这种方案省去一套独立草稿权重，但每次起草仍要经过目标模型。选择哪条路线，很大程度上取决于当前的时间是花在读权重、读历史，还是在做验证。

### 从一次验证到下一次起草

[Bifocal 图 2 和 §3.1](https://arxiv.org/pdf/2612.47059v2#page=3) 把提示开头 16 个位置和最近 512 个位置留给草稿。中间的历史仍保存在目标模型的 GPU 缓存中。草稿最多从中借用 496 个位置。按原顺序排好以后，一轮看到的历史最多有 1,024 个位置，除此之外还有正在起草的候选块。

<figure class="lc" id="lc-ring">
<div class="lc-panel" data-lc="ring"><div class="lc-title">草稿能看到多少历史？</div><div data-lc-controls hidden><div class="lc-choice" role="group" aria-label="已提交的位置数"><span>已提交的位置数</span><div><button type="button" data-set="t" data-val="528" aria-pressed="false">528</button><button type="button" data-set="t" data-val="529" aria-pressed="false">529</button><button type="button" data-set="t" data-val="1024" aria-pressed="false">1,024</button><button type="button" data-set="t" data-val="2000" aria-pressed="true">2,000</button><button type="button" data-set="t" data-val="131072" aria-pressed="false">128K</button></div></div></div><div class="lc-content" aria-live="polite" aria-atomic="true"><div class="lc-master">第 16 至 1,487 号位置在最近窗口以外，可从目标缓存里选取。</div>
      <div class="lc-ring-row lc-ring-label"><span>历史分区</span><span>目标留存</span><span>草稿可见上限</span></div>
      <div class="lc-ring-row lc-blue"><span class="lc-key lc-blue">开头</span><span>16</span><span>16</span></div><div class="lc-ring-row lc-green"><span class="lc-key lc-green">中间</span><span>1,472</span><span>496</span></div><div class="lc-ring-row lc-blue"><span class="lc-key lc-blue">最近</span><span>512</span><span>512</span></div>
      <div class="lc-ring-row lc-total"><b>合计</b><span>2,000</span><span>1,024</span></div>
      <div class="lc-div lc-fine">草稿可见历史　·　上限 1,024 个位置</div>
      <div class="lc-occupy" aria-hidden="true"><i class="lc-blue" style="width:1.5625%"></i><i class="lc-green" style="width:48.4375%"></i><i class="lc-blue" style="width:50%"></i></div>
      <div class="lc-legend"><span class="lc-key lc-blue">私有 528</span><span class="lc-key lc-green">借读 496</span><span class="lc-key lc-empty">未用 0</span></div><div class="lc-note">假如接口定义在第 700 号位置，它已经滑出最近窗口。只有被选中，草稿才能再看到它。</div></div></div>
<figcaption><b>图 10</b>　按 <a href="https://arxiv.org/pdf/2612.47059v2#page=3">Bifocal 式 1</a> 计算，位置从 0 开始，不计正在起草的候选。由 528 切到 529，能看到第一次借读的机会。</figcaption>
</figure>

第一次预填充结束时，草稿最多需要初始化 528 个近端槽位。验证完成后，它写入本轮的已知起点和连续通过的部分。开头 16 个槽位不动，后 512 个槽位循环覆盖。写入时跳过遭拒的位置和 EOS 之后的行。旧记录被近端覆盖后，目标模型仍持有它，下一轮它可能作为远端位置重新出现。

找回旧记录要借助目标模型的注意力。已经完成的查询为哪些位置分配了较多权重，是猜测下一轮会读哪里的线索。论文用一个信号层，把最近若干个已提交查询的注意力在查询头上求和，再按位置或按页排序。这里有两个具体实现。

**LongCat-Flash-Lite。** 目标本身是稀疏的。每层每位置只存 $512+64$ 个 BF16 数，三层草稿的 528 个私有槽位合计约 1.74 MiB。三层 MLA 草稿接收目标第 10、12、13 层的特征，一次最多提议 7 个新位置，无需 Markov 头。另用第 14 层的注意力作为选择信号，汇总至多 8 个近期查询。从第 16 号位置开始，每 64 个位置分成一页。按分数取页，最后一页只取够剩余名额的部分，所以默认的 8 页上限是 496 个位置。每轮只有新提交的查询需要把已选索引和权重写入信号缓冲区。如果每个查询最多提供 $K_{\rm idx}$ 条记录，聚合只须处理 $O(qK_{\rm idx})$ 条。目标模型最初挑出这些记录的成本仍然存在。

**Qwen3-4B 和 8B。** 五层 GQA 草稿一次最多提议 15 个新位置，用秩为 256 的 Markov 头修正条件预测。选择信号来自第 17 层，汇总 32 个查询头，直接按 token 排序。由于目标注意力是稠密的，代价也不一样。设信号窗口包含 $q$ 个查询，每个头刷新一次要扫过约 $qL$ 个位置对。若每 $s$ 轮更新一次，平均代价为 $\Theta(qL/s)$。中间几轮复用索引很方便，旧的远端位置不会重新进入不断前移的最近窗口。但内容一变，旧索引也会过时。

仍以 `client.fetch(` 为例。假设第 700 号位置出现了接口定义，第 1,999 号位置刚写完函数名。此时已提交 2,000 个位置，最近窗口从 1,488 开始。第 700 号位置如果在近期查询中获得高分，LongCat 版可以选中覆盖第 656 至 719 号位置的那一页，Qwen3 版则可以只选第 700 号位置。若只有遭拒的候选注意到了它，这个信号不能写进下一轮的已提交历史。

固定预算后，**草稿私有历史的大小**和**草稿每轮参与注意力的槽位上限**不随上下文长度增长。目标缓存、目标验证、稠密目标的选择过程都得另外算。“零拷贝”省去的是长期副本，远端数据仍然要从显存中读出来。

### 选对位置，草稿也可能看不见

把两份不同模型的 KV 放进同一个 softmax，会有一个隐蔽的问题。近端来自草稿自己的投影，远端来自冻结的目标层。两边即使维度相同，点积的分布也未必相配。

把近端和当前块合在一起，记其注意力分数的 log-sum-exp 为 $\Lambda_n$，远端记为 $\Lambda_f$。远端得到的概率总量就是

$$w_f=\frac{1}{1+\exp(\Lambda_n-\Lambda_f)}.$$

若近端只比远端高 4 个自然对数单位，远端就只剩 1.8% 左右。这个例子解释了为什么单靠“检索到了正确页面”还不够。要判断一条检索路径究竟有没有被利用，可以做一个很直接的对照，保持模型和预算不动，把选出的历史换成随机位置。

<figure class="lc" id="lc-ablate">
<div class="lc-tablewrap lc-sheetframe lc-ablate"><table class="lc-sheet"><caption>把选中的远端位置换成随机位置</caption><thead><tr><th scope="col">Qwen3</th><th scope="col">远端权重</th><th scope="col">每轮推进</th><th scope="col">配对差</th></tr></thead><tbody><tr><th scope="row">4B JointLSE</th><td>1.23%</td><td>2.20</td><td>−0.002</td></tr><tr class="lc-pick"><th scope="row">4B Anchor</th><td>24.03%</td><td>2.61</td><td>+0.57</td></tr><tr><th scope="row">8B JointLSE</th><td>4.19%</td><td>2.32</td><td>−0.001</td></tr><tr class="lc-pick"><th scope="row">8B Anchor</th><td>29.08%</td><td>2.65</td><td>+0.47</td></tr></tbody></table></div>
<figcaption><b>表 4</b>　<a href="https://arxiv.org/pdf/2612.47059v2#page=7">论文表 4</a> 和 <a href="https://arxiv.org/pdf/2612.47059v2#page=14">表 8</a> 的 5-Bench 结果。权重取首个草稿块的末层。最后一列为原选择减随机选择的配对均值，单位为 token/轮，负数表示替换后略有增加。</figcaption>
</figure>

在 Qwen3-8B 上，朴素联合归一化版本 JointLSE 对这个替换几乎没有反应。Bifocal-Anchor 换成随机位置以后，平均每轮少推进 0.47 个 token。[论文表 8](https://arxiv.org/pdf/2612.47059v2#page=14) 用的是同一批输入和未取整的配对差值，因此与论文表 4 两个保留两位小数的均值直接相减略有出入。注意力占比本身只是一项诊断，随机替换的结果补充了行为证据。

Bifocal-Anchor 的处理办法是让近端和远端从同一套表示出发。五层草稿分别与目标层 1、9、17、25、33 配对。对每个配对层，先撤销目标 Key 上的位置旋转与幅度缩放，再做逐头变换。远处按需算出共享表示，近处在这个表示上额外学习一个局部修正量。训练刚开始，变换是恒等映射，局部修正的系数为零。随着训练进行，近端可以逐渐学出自己的表示。

<details markdown="1">
<summary>展开共享基底、位置重排和训练设置</summary>

忽略层号，采用论文中的行向量约定，目标层缓存为 $K_T,V_T$。在原位置 $i$ 撤销 RoPE 和对应的 YaRN 缩放后，先得到

$$\begin{aligned}K_s&=R_i^{-1}(K_T)W_K,\\ V_s&=V_TW_V.\end{aligned}$$

近端再加上私有修正。以 Key 为例，$K_n=K_s+\alpha_K\odot\Delta K$，Value 同理。初始化 $W_K,W_V$ 为单位阵，$\alpha_K,\alpha_V$ 为零。4B 的缩放量按通道学习，8B 按头学习。[式 2–4](https://arxiv.org/pdf/2612.47059v2#page=4)

假设取回的是第 80、第 9,000 和第 110,000 个位置。草稿保留它们的先后关系，插到开头保留区和最近窗口之间，按照紧凑顺序重新施加旋转。这样处理改变了草稿感受到的距离，也避免把紧凑查询与带着旧绝对位置的 Key 直接相乘。目标缓存仍按原来的位置保存。相关背景见 [RoFormer](https://arxiv.org/pdf/2104.09864v5#page=5) 和 [YaRN](https://arxiv.org/pdf/2309.00071v3#page=5)。

在 LongCat 的 MLA 实验里，草稿把近端映射到与远端相容的压缩布局。固定同一检查点和槽位预算，在 TP8 的 5-Bench 对照里，去掉远端重编码后，平均推进量由 5.69 降到 3.47。这里测试的是对已训练模型的干预。不能据此断言所有远端记忆都必须这样编码。[表 3](https://arxiv.org/pdf/2612.47059v2#page=7) 和另一种设计 [FOLD](https://arxiv.org/pdf/2610.20392v2#page=5) 可对照阅读。

Qwen3 草稿从随机初始化训练，使用过滤后的 PerfectBlend 轨迹和重新生成的 LongAlign-10k 文档，后者占训练 token 的 32.4%。每条序列取 4 个起点，各监督 15 个位置。8B 的损失把交叉熵、总变差距离和 KL 散度按 1、0.5、0.5 组合，再乘以位置权重 $\exp(-j/5)$。可以和前面接受率的推导对照着看，前缀相同时，减小总变差距离能直接增加两个分布重叠的部分。真正能给整轮带来收益的是连续过关的前缀，前面猜错会连带浪费后面所有位置。[附录 A](https://arxiv.org/pdf/2612.47059v2#page=13) 还给出了 4B 的不同配方。

</details>

共享也有代价。完全共享省掉了私有状态，草稿对近处语法和格式的处理却可能不够灵活。在训练好的 8B Anchor 上，只把局部修正系数归零，5-Bench 的平均推进量由 2.65 降到 2.05。远处要能找到定义，近处也得接得上刚刚写出的半行代码。

### 远端读取与位置变换的融合

沿用前面介绍的分块算法，草稿可以分别处理近期窗口和选中的远端历史。近期窗口已经就绪，远端 Key 却要从分散的目标页里取回，还要从原来的位置转到草稿的紧凑位置。若每一步都把中间结果写回显存，再交给下一个算子，省下的访存很快就会被用掉。

[Bifocal-Anchor 的 Triton 内核](https://arxiv.org/pdf/2612.47059v2#page=5) 把远端取数、原始旋转的逆变换、逐头投影和紧凑位置旋转合在一条路径中，减少中间结果的写回。Value 还有一步可以省。对同一个头，若所有位置共用线性变换 $W_V$，就有

$$\sum_j a_j V_j W_V=\left(\sum_j a_j V_j\right) W_V.$$

原先要对每个远端位置做投影，现在可以先对 Value 求加权和。Qwen3 的每个 KV 头服务 4 个 Query 头，一块 16 个查询位置，投影行数就从最多 496 变为 $16\times4=64$。满额时是 7.75 倍的行数差。如果本来只取 128 行，差距就只有 2 倍。这个倍数只计算投影行数。线性恒等式在有限精度下还受累加顺序影响。[附录 A](https://arxiv.org/pdf/2612.47059v2#page=13) 给了一个有用的测试方法，在长度 512、529、764、4,096 和 131,072 上，分别打开和关闭近端残差，同 FP32 参考计算比对。529 恰好是第一条远端记录出现的位置。

这也给出了检验整套设计的顺序。先看草稿能否用好取回的证据，再看减少传输能省下多少时间，最后才看腾出的显存能否多接请求。

## 单条请求提速与整机吞吐

对于按下补全键的那个人，最直接的指标是这条请求能快多少。对于排在队尾的人，能否再挤出一条请求的显存也很重要。论文把单请求、固定并发和固定显存预算下的结果分开报告，恰好可以对照这两种体验。

### 每轮更短，为什么每秒反而更慢？

先看 Qwen3-8B。草稿私有缓存从 2.50 GiB 降到 10.31 MiB，减少了约 99.6%。但目标的 18 GiB 还在。把两份缓存合起来，只减少了约 12.1%。如果把模型权重、工作区和索引也放进分母，整机显存的降幅还会不同。

草稿缓存的大小首先影响初始化。目标预填充完成后，GPU 版 HiDraft 建立 128K 私有历史用了 75.17 ms，Anchor 只用 2.38 ms。差了约 31.6 倍，绝对差为 72.79 ms。这笔时间每次初始化支付一次。用户首屏能省多少，还取决于首个 token 是在初始化之前还是之后发出。[表 5](https://arxiv.org/pdf/2612.47059v2#page=9)

<figure class="lc" id="lc-latency">
<div class="lc-tablewrap lc-sheetframe lc-times"><table class="lc-sheet"><caption>Qwen3-8B 单请求每轮耗时（ms）</caption><thead><tr><th scope="col">方案</th><th scope="col">目标计算</th><th scope="col">其余</th><th scope="col">合计</th></tr></thead><tbody><tr><th scope="row">自回归</th><td>14.87</td><td>0.06</td><td>14.93</td></tr><tr><th scope="row">DSpark</th><td>15.41</td><td>2.70</td><td>18.11</td></tr><tr><th scope="row">HiDraft GPU</th><td>15.43</td><td>2.88</td><td>18.31</td></tr><tr><th scope="row">HiDraft 主存</th><td>15.43</td><td>4.70</td><td>20.13</td></tr><tr class="lc-pick"><th scope="row">Anchor</th><td>15.57</td><td>2.67</td><td>18.24</td></tr></tbody></table></div>
<figcaption><b>表 5</b>　<a href="https://arxiv.org/pdf/2612.47059v2#page=14">论文表 10</a> 的 5-Bench 单卡计时。目标计算指自回归单步或目标验证，其余为总计减去这一项。每轮推进的 token 数不同。</figcaption>
</figure>

<details markdown="1">
<summary>展开四种投机方案的分项计时</summary>

<div id="lc-timing" class="lc lc-inset"><div class="lc-tablewrap lc-sheetframe lc-latency-d"><table class="lc-sheet"><caption>每轮耗时明细（ms）</caption><thead><tr><th scope="col">环节</th><th scope="col">DSpark</th><th scope="col">GPU</th><th scope="col">主存</th><th scope="col">Anchor</th></tr></thead><tbody><tr><th scope="row">筛选</th><td>—</td><td>0.19</td><td>0.20</td><td>0.19</td></tr><tr><th scope="row">写入</th><td>0.22</td><td>0.22</td><td>0.29</td><td>0.10</td></tr><tr><th scope="row">近端</th><td>0.33</td><td>0.33</td><td>0.33</td><td>0.08</td></tr><tr class="lc-pick"><th scope="row">远端合并</th><td>—</td><td>—</td><td>—</td><td>0.13</td></tr><tr class="lc-pick"><th scope="row">主存取回</th><td>—</td><td>—</td><td>1.73</td><td>—</td></tr><tr><th scope="row">草稿主干</th><td>1.54</td><td>1.54</td><td>1.54</td><td>1.55</td></tr><tr><th scope="row">条件头</th><td>0.49</td><td>0.50</td><td>0.50</td><td>0.49</td></tr><tr class="lc-pick"><th scope="row">目标验证</th><td>15.41</td><td>15.43</td><td>15.43</td><td>15.57</td></tr><tr><th scope="row">其他</th><td>0.12</td><td>0.10</td><td>0.12</td><td>0.12</td></tr></tbody></table></div></div>

GPU、主存两列均为 HiDraft，草稿基于 DSpark。横线表示该项未单列或不适用。原论文按未取整的时间统计总计，分项取整后相加可能有尾差。自回归没有起草阶段，目标单步 14.87 ms，其余开销 0.06 ms。

</details>

主存版 HiDraft 每轮有 1.73 ms 用在取回历史。Anchor 的远端分支加合并只用了 0.13 ms，论文所说的 13.3 倍来自这两项的比较。放回整轮，目标验证仍要用 15.57 ms，占 Anchor 总时间约 85%。无插桩的 5-Bench 单请求测试中，Anchor 的 145.71 token/s 比主存版高 12.8%，比 GPU 版高 2.6%。[附录 C](https://arxiv.org/pdf/2612.47059v2#page=14)

如果再减少筛选耗时，生成还会更快吗？把远端索引刷新从每轮一次改成每四轮一次，选择时间从 0.19 ms 降到 0.05 ms。另一次无插桩测试里，整轮时间从 18.17 ms 降到 18.05 ms，实际吞吐却从 145.71 降到 141.38 token/s。

对同一条足够长的生成，可以把速度写成一个很简单的比值。

$$v=\frac{\text{总推进 token 数}}{\text{总解码时间}}=\frac{\bar\tau}{\bar t_{\rm round}}.$$

这要求两边取自同一批轮次，按轮数加权。按报告的轮时估算，这次优化只省了 0.66% 的时间。如果每轮推进量的相对损失大于这个比例，净吞吐就会下降。把报告的轮时和速度相乘，粗估每轮推进量从 2.65 降到 2.55，损失约 3.6%。这就解释了省下 0.12 ms 后，吞吐为什么还下降了 3.0%。

### 同并发和同显存预算

再看 LongCat-Flash-Lite 在 PublicLong-64 上的结果。作者使用 8 张卡，注意力采用 DP8，专家采用 EP8，输入长度在 64K 到 128K 之间。每个显存预算下先把两边的并发数固定在 GPU 版 HiDraft 的上限，再让 Bifocal 也跑到自己的上限。

<figure class="lc" id="lc-throughput">
<div class="lc-panel" data-lc="throughput"><div class="lc-title">并发上限如何影响吞吐？</div><div data-lc-controls hidden><div class="lc-choice" role="group" aria-label="Bifocal 刷新索引"><span>Bifocal 刷新索引</span><div><button type="button" data-set="s" data-val="1" aria-pressed="true">每轮一次</button><button type="button" data-set="s" data-val="4" aria-pressed="false">每四轮一次</button></div></div></div><div class="lc-content" aria-live="polite" aria-atomic="true"><div class="lc-gains"><div class="lc-fine">Bifocal 相对 GPU 版 HiDraft 的吞吐变化</div>
      <div class="lc-gains-row lc-gains-axis"><span>Bifocal 并发</span>
      <div><span style="left:10%">0%</span><span style="left:35%">5%</span><span style="left:60%">10%</span><span style="left:85%">15%</span></div><span>增幅</span></div>
      <div class="lc-gains-set"><div class="lc-gain-label"><b>池比例 0.50</b><span>HiDraft　72 路</span></div>
      <div class="lc-gains-row lc-blue">
        <span>同并发 <b>72 路</b></span>
        <div class="lc-gain-track" aria-hidden="true"><i style="left:10%;width:4.525140472798617%"></i></div>
        <strong>+0.91%</strong></div><div class="lc-gains-row lc-green">
        <span>按上限 <b>96 路</b></span>
        <div class="lc-gain-track" aria-hidden="true"><i style="left:10%;width:67.39982499656506%"></i></div>
        <strong>+13.48%</strong></div></div><div class="lc-gains-set"><div class="lc-gain-label"><b>池比例 0.55</b><span>HiDraft　80 路</span></div>
      <div class="lc-gains-row lc-rust">
        <span>同并发 <b>80 路</b></span>
        <div class="lc-gain-track" aria-hidden="true"><i style="left:9.374090313044915%;width:0.625909686955084%"></i></div>
        <strong>−0.13%</strong></div><div class="lc-gains-row lc-green">
        <span>按上限 <b>96 路</b></span>
        <div class="lc-gain-track" aria-hidden="true"><i style="left:10%;width:71.97510781057781%"></i></div>
        <strong>+14.40%</strong></div></div><div class="lc-gains-set"><div class="lc-gain-label"><b>池比例 0.70</b><span>HiDraft　96 路</span></div>
      <div class="lc-gains-row lc-blue">
        <span>两者均为 <b>96 路</b></span>
        <div class="lc-gain-track" aria-hidden="true"><i style="left:10%;width:22.244592032080735%"></i></div>
        <strong>+4.45%</strong></div></div></div><div class="lc-note">池比例 0.55 时，80 路的吞吐几乎持平。Bifocal 增至 96 路，吞吐比 80 路的 HiDraft 高 <b>14.40%</b>。</div></div></div>
<figcaption><b>图 11</b>　<a href="https://arxiv.org/pdf/2612.47059v2#page=5">论文表 1</a> 与 <a href="https://arxiv.org/pdf/2612.47059v2#page=15">附录 D</a> 的 PublicLong-64 结果。两种口径均以同档 GPU 版 HiDraft 为基准。横轴表示相对吞吐变化，0% 为持平。</figcaption>
</figure>

<details markdown="1">
<summary>查看三档显存预算下的原始吞吐</summary>

<div id="lc-rates" class="lc lc-inset"><div class="lc-tablewrap lc-sheetframe lc-rawrates"><table class="lc-sheet"><caption>8 卡吞吐（token/s）</caption><thead><tr><th scope="col">池 / 路数</th><th scope="col">HiDraft</th><th scope="col">每轮刷新</th><th scope="col">每四轮</th></tr></thead><tbody><tr><th scope="row">0.50 / 72</th><td>11,062.64</td><td>11,162.76</td><td>11,075.70</td></tr><tr><th scope="row">0.50 / 96</th><td>—</td><td>12,553.88</td><td>12,559.43</td></tr><tr><th scope="row">0.55 / 80</th><td>11,095.85</td><td>11,081.96</td><td>11,601.78</td></tr><tr><th scope="row">0.55 / 96</th><td>—</td><td>12,693.10</td><td>12,613.60</td></tr><tr><th scope="row">0.70 / 96</th><td>12,134.41</td><td>12,674.26</td><td>12,353.31</td></tr></tbody></table></div></div>

前两档中，GPU 版 HiDraft 分别只能运行 72 路和 80 路，横线表示该并发下没有测量点。后两列分别为 Bifocal 每轮和每四轮刷新一次索引的结果。

</details>

先固定 Bifocal 每轮刷新，显存池比例取 0.50。两边都跑 72 路时，GPU 版 HiDraft 每秒生成 11,063 个 token，Bifocal 为 11,163 个，只快了 **0.91%**。此时 HiDraft 已经达到这档预算的并发上限。Bifocal 还能跑到 96 路，每秒生成 12,554 个 token，相对 72 路的 HiDraft 快了 **13.48%**。

这 1,491 token/s 的差额里，约 100 来自 72 路时的差距，另外约 1,391 来自 Bifocal 从 72 路增至 96 路时的增量。由于批量影响硬件利用率和请求组成，不能把两段差额当成相互独立的因果效应。

在 0.55 这一档，固定 80 路，Bifocal 每轮刷新时比 HiDraft 慢 0.13%，两者几乎持平。改成每四轮刷新，Bifocal 反而快 4.56%。在前面的 Qwen3-8B 单请求实验里，降低刷新频率却会损失吞吐。这里换了目标模型、选择算法和批量，不能把一种负载下测出的最优间隔直接沿用到另一种负载。

当池比例提高到 0.70，GPU 版 HiDraft 也能跑 96 路。此时每轮刷新的 Bifocal 快 4.45%。如果改把 HiDraft 历史迁到主存，在 0.50 下也能跑到 96 路，但全机需要 177.4 GiB 的锁页主存。在相同的 96 路并发下，Bifocal 的吞吐高 13.2%。如果服务平常只有二三十个活跃请求，额外的并发容量又有多少能被用上？

<details markdown="1">
<summary>怎样复核这几组比较？有哪些结果不能混算？</summary>

[Bifocal 表 1](https://arxiv.org/pdf/2612.47059v2#page=5) 中 5-Bench-64 的并发固定在 48，Bifocal 相对同组目标自回归吞吐为 2.03 倍。PublicLong-64 在池比例 0.50 时，目标自回归和 Bifocal 都能跑 96 路，此时是 1.64 倍。两个集合不同，不能把倍数变化全部解释成并发上升。

[附录 D](https://arxiv.org/pdf/2612.47059v2#page=14) 中，分配器为目标的每个位置分配 39,424 B，为完整草稿的每个位置分配 20,480 B。若只看这两项，移除完整草稿后，可用目标槽位理论上能多约 52%。0.50 这一档，每个并行进程的槽位从 771,968 增至 1,172,032，实测增加 51.8%。槽位多出一半，最大并发却只增加三分之一。请求长短不同，新增槽位还要能装下下一条完整请求，测试也只排到了 96 路。

作者说明每个请求生成 512 个 token，忽略 EOS，对齐预填充后用 CUDA Graph 回放，取全局第 11–60 步计时，测量点均无请求撤回。它反映稳定解码，不含排队、预填充和真实到达波动。单请求评测则遇到 EOS 或 512 个 token 就停止。[表 5](https://arxiv.org/pdf/2612.47059v2#page=9) 另用 130,560 个输入 token，最多生成 128 个，批量按每张 GPU 报告。

[表 2](https://arxiv.org/pdf/2612.47059v2#page=6) 和 [表 7](https://arxiv.org/pdf/2612.47059v2#page=13) 中的 5-Bench 包含 RULER、MRCR、AgentLongBench、MemoryAgentBench 的分桶样本，以及按原始长度输入的 BFCL-v3 多轮历史。BFCL 部分使用固定记录，没有真正调用工具。3-Long 由 LongBench v2、RepoBench-P、GovReport 构成。默认用贪心解码。Qwen3-4B 在 3-Long 上，Anchor 为 2.49，完整历史的 HiDraft 为 2.53。把温度改到 0.6，两个数变成了 2.40 和 2.39。这样小的差距还需要重复实验来判断是否稳定。

论文表 2 的汇总方式也值得留意。8B Anchor 在 5-Bench 五个子任务上的数值是 3.62、2.39、3.22、2.36、2.11。等权相加再除以 5，结果为 2.74，原表 Avg 一栏为 2.65。仅凭这五个数，无法还原每个任务贡献了多少轮验证。本文沿用作者的汇总值。

[论文表 3](https://arxiv.org/pdf/2612.47059v2#page=7) 为 TP8 消融，和 DP8 加 EP8 的主表分开看。表 10 的分项计时开启了插桩，独立跑出的吞吐采用无插桩结果。原文没有给出一套足以复原所有尾延迟、设备拓扑和真实请求到达过程的原始记录。图表重算只使用公开的汇总数。

</details>

### 现有推理框架能直接验证什么

如果代码补全慢在开头，先看相邻请求有多少相同前缀。[SGLang 的 HiCache](https://docs.sglang.io/docs/advanced_features/hicache_design) 会先在 GPU 和主存中匹配已有状态，再按策略从外部存储预取。测试时把同一份代码连续问两次，再在开头改一行重试。比较实际复用的 token 数、等待取回 KV 的时间和首 token 延迟，能看出加一层缓存是否值得。

如果慢在持续输出，[vLLM 的投机解码文档](https://docs.vllm.ai/en/latest/features/speculative_decoding/) 列出了 n-gram、MTP、EAGLE-3 和 DFlash 等路径。可以先用同一批请求对照普通解码和 n-gram，再选与目标模型匹配的预测头或草稿检查点。除了总体吞吐，把复制代码和新写逻辑分开统计。一组能从提示里找到可复用的片段，另一组更依赖草稿的预测能力，合适的候选数也可能不同。

要进一步复现 Bifocal，还需要读出目标信号层的选择结果、访问配对层的 KV、更新私有环并执行位置重排。给一个通用草稿缩短最大上下文，只能验证滑窗会损失多少信息。这些依赖关系可以对照[原文 §3](https://arxiv.org/pdf/2612.47059v2#page=3) 逐项检查。

## 未来的技术路线与验证方法

LongCat 的目标层已经选过一遍历史，草稿可以沿用这些索引。Qwen3 的目标层做稠密注意力，草稿需要再扫一遍 Key。**下一代模型能否在计算注意力时，顺便留下可供其他层和草稿复用的索引？**

我会优先验证以下四条路线。前两条可以先做请求回放，后两条涉及模型结构和设备布局。

**一、让远端读取预算随任务变化。** 固定草稿模型，只改变每轮最多可以从远端读多少页。两组任务在什么位置开始收益递减？

<figure class="lc" id="lc-budget">
<div class="lc-tablewrap lc-sheetframe lc-budget"><table class="lc-sheet"><caption>远端页数与每轮平均推进量</caption><thead><tr><th scope="col">页数</th><th scope="col">位置上限</th><th scope="col">5-Bench</th><th scope="col">3-Long</th></tr></thead><tbody><tr><th scope="row">0</th><td>0</td><td>2.99</td><td>2.46</td></tr><tr><th scope="row">2</th><td>128</td><td>5.50</td><td>2.71</td></tr><tr><th scope="row">4</th><td>256</td><td>5.61</td><td>2.75</td></tr><tr class="lc-pick"><th scope="row">8（默认）</th><td>496</td><td>5.64</td><td>2.78</td></tr><tr><th scope="row">16</th><td>1,024</td><td>5.65</td><td>2.81</td></tr><tr><th scope="row">32</th><td>2,048</td><td>5.65</td><td>2.82</td></tr></tbody></table></div>
<figcaption><b>表 6</b>　<a href="https://arxiv.org/pdf/2612.47059v2#page=15">论文表 12</a> 的 LongCat-Flash-Lite 结果，单位为 token/轮。各档使用同一个检查点和 1.74 MiB 私有 KV。默认第八页只取 48 个位置。论文未报告各档耗时。</figcaption>
</figure>

5-Bench 从不读远端到读 2 页，每轮推进量就从 2.99 涨到 5.50。再多读 30 页，也只涨到 5.65。3-Long 在较大页数下仍有小幅收益。从 8 页增加到 32 页，3-Long 的配对增量是 0.033 个 token，作者报告的 95% 配对 bootstrap 区间不含零。两位小数的表格直接相减会得到 0.04。按配对增量算，每轮最多能多花约 1.2% 的时间，超过这个幅度就会损失速度。这里把任务均值近似看作每轮均值，实际还要按轮数加权，测各档的真实耗时。

可以固定模型与输出，分别在复制代码、跨文件查定义、长文归纳上回放 0、2、4、8、16、32 页。记录每轮读取字节、验证时间和连续通过长度，再按请求阶段切换预算。若多数阶段都选中同一预算，固定配置更简单。

**二、把刷新和投机长度放在一起调。** [TurboSpec](https://arxiv.org/pdf/2406.14066v3#page=5) 和 [AdaSpec](https://arxiv.org/pdf/2503.05096v2#page=5) 已经把负载或服务目标引入投机控制。可以再加一个变量，远端索引多久更新一次。用近期命中页的重合度、工具返回、上下文突增和前缀通过率预测是否需要刷新。最有区分度的反例是一次检索结果刚写进历史，控制器还沿用上一轮选择。此时要看过了几轮才找到新证据，期间浪费了几次验证。若调度开销抵消收益，就保留更便宜的事件触发策略。

**三、让模型保留能重新查找的历史。** 目标层把一段 token 合成一个条目，草稿就不一定还能逐字定位接口名。可以比较只读压缩状态、增加少量未压缩词法索引、保留可重算的原始块三种做法。把变量名相似但参数单位不同的代码配对，再放入相同长度的摘要任务作对照。前者考查精确回看，后者更依赖全局轮廓。若只改草稿，主要看推进量和吞吐。若连目标表示也改，必须加测答案正确性，不能用更高的接受长度代替。

**四、按物理页和链路设计选择器。** 在同一个逻辑命中率下，连续读四页与从一百页各取几行，开销可能完全不同。[LIGER](https://arxiv.org/pdf/2612.17562v1#page=3) 探索低比特候选与精排，[Spin](https://arxiv.org/pdf/2604.26837v1#page=5) 处理不规则页面的分层驻留，[SPLASH](https://arxiv.org/pdf/2609.23816v3#page=9) 更进一步把闪存访问特性带进选择策略。最后一项给出的是模拟系统的结果。值得在真实设备上比较按 token 打分、按页打分、在分数中扣除迁移代价三种方式，同时测字节放大、通信重叠和错误预取。

<details markdown="1" id="lc-experiment">
<summary>如何验证这四条路线是否值得部署？</summary>

1. **先核对输出。** 固定目标、精度、词表和采样协议。贪心逐位置对齐，随机采样先用小词表查分布，再测约束生成。
2. **拆开计时。** 分别记录预填充、草稿初始化、检索、起草、目标验证和写回，并记录每轮实际提交数和读取字节数。
3. **保持请求一致。** 按 8K、32K、64K、128K 分桶，区分冷热前缀和长短输出。先固定并发，再固定显存预算。
4. **恢复真实到达间隔。** 按相同时间戳和请求 ID 回放，逐步提高到达率，记录排队、撤回、P95 首 token 延迟和 P99 输出间隔。
5. **统计达标吞吐。** 事先约定首 token 和输出停顿阈值。将两项均达标的请求数除以测量时长和 GPU 数，报告多次运行的波动，并单列超时和撤回。

</details>

回到开头的代码补全。接下来几行若只是在补常规语法，频繁扫过整份仓库可能得不偿失。一旦生成开始引用远处的接口，关键就变成能否用一次便宜的查找，让草稿直接给出 `timeout_ms`，省下接下来几次昂贵的验证。如果服务器还有长队，这笔收益里还应算上少存一份历史后，新接入的那些请求。

最后我会看两项结果。写代码的人按下补全键，多久看见第一行，中间最长会停顿多久？在同样的等待时间要求下，每张 GPU 每秒能稳定完成多少次补全？

<details markdown="1">
<summary>原文、复算材料与阅读顺序</summary>

本文核对到 2026 年 12 月 31 日。起点是 Jikai Wang 等人（Meituan LongCat Team）的 [Bifocal 预印本](https://arxiv.org/pdf/2612.47059v2#page=1)，[首版与修订记录](https://arxiv.org/abs/2612.47059) 分别为 12 月 29 日、30 日。想先看算法，可以读 [Leviathan 等人的算法 1](https://arxiv.org/pdf/2211.17192v2#page=3)、[Quest 的页选择](https://arxiv.org/pdf/2406.10774v2#page=4) 和 [Bifocal 图 2](https://arxiv.org/pdf/2612.47059v2#page=2)。想先看系统，可以从 [PagedAttention](https://arxiv.org/pdf/2309.06180v1#page=6)、[Flash-Decoding](https://pytorch.org/blog/flash-decoding/) 和 [Bifocal 附录 C、D](https://arxiv.org/pdf/2612.47059v2#page=14) 开始。

[下载文献索引、图表数据与复算脚本](../assets/long-context/reading.zip)。计算只用 Python 标准库。页面中的模型吞吐来自论文，交互只对公开数据做筛选、计算，或演示明确给出的假设。未训练模型，也未在 GPU 上重跑性能实验。

</details>

<script defer src="../assets/long-context/experiments.js"></script>
