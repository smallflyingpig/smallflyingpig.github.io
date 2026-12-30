---
title: ProgramBench: 评估与优化
title_en: ProgramBench: Evaluation and Optimization
date: 2026-12-30
category: longform
tags: [LLM, Code, Agent, Benchmark, ProgramBench]
excerpt: ProgramBench 要求模型在看不到源码的条件下重写 200 个程序。对照逐题成绩和运行日志，分析哪些失分可以靠改进 Agent 解决，哪些值得投入训练数据和强化学习预算。
cover: ../assets/covers/programbench.webp
cover_alt: 两条相同的打孔纸带分别穿过深蓝色的原程序和露出齿轮的重写程序。上方输出五个绿点，下方第四个位置出现了红叉。
cover_width: 1774
cover_height: 887
---

<link rel="stylesheet" href="../assets/programbench/reader.css">

[ProgramBench](https://programbench.com/) 选了 200 个开源项目，要求模型在看不到源码的情况下重写程序。模型可以读文档、反复运行原程序，提交后由评测器用隐藏测试核对行为。

[Claude Opus 5.5 重写 gron](https://programbench.com/task/tomnomnom__gron.88a6234/) 时，224 条测试过了 223 条。重写 [tree-sitter](https://programbench.com/trace/claude-opus-5-5-xhigh/tree-sitter__tree-sitter.5e23cca/) 时，一条测试都没跑起来。按满分率算，两题的贡献都是零。要提高通过率，得先弄清分数丢在了哪一步。

## 任务设定与评估指标

[原论文](https://arxiv.org/pdf/2605.03546v1#page=3)选取的开源项目小到 `gron`，大到 FFmpeg 和 PHP 解释器。项目源码中位数是 8,635 行。做 [HumanEval](https://github.com/openai/human-eval) 有函数签名，做 [SWE-bench](https://www.swebench.com/) 有现成仓库。在这里，连程序的骨架也得自己搭。

<figure class="pb-figure">
<picture>
  <source media="(max-width: 650px)" srcset="../assets/programbench/flow-mobile.svg" width="360" height="648">
  <img loading="lazy" src="../assets/programbench/flow.svg" width="800" height="412" alt="解题时 Agent 用自选输入反复比较两个程序。提交源码和构建脚本后，评测器重新编译，在独立容器中运行各组隐藏测试，并按清单计分。">
</picture>
<figcaption>图 1　解题时可以随时试运行原程序。提交后，评测器用同一份构建产物分别跑 A、B 两组测试。</figcaption>
</figure>

Agent 可以查看随题提供的样例，自选语言、设计模块和编写测试。它不能联网或反编译。论文基线给 mini-SWE-agent 每题最多 1,000 步、6 小时，要求提交源码和构建脚本 `compile.sh`。

[评测器](https://github.com/facebookresearch/ProgramBench/blob/895f65916bc5ba34a915d36da321fde0301125ad/src/programbench/eval/eval.py#L857-L904)在干净环境里重新编译，用同一份构建产物为每组测试启动独立容器。两组测试即使都写 `out.json`，也不会读到对方的文件。标准输出、标准错误、退出码和文件变化都可能被检查。

只读文档，很难知道所有边界行为。Agent 还得设计有区分度的输入，把观察到的规律落实到多个模块，反复运行和调试。即使最后拿到满分，也只说明通过了这一版测试。

<details markdown="1">
<summary>谁来写这些测试？满分离行为等价还有多远？</summary>

[论文图 2 和表 1](https://arxiv.org/pdf/2605.03546v1#page=3)给出了出题过程。出题用的 Agent 可以读源码、文档和原有测试，先收集已有的行为测试，再根据未覆盖的代码路径补写用例，最后检查断言质量，剔除在参考程序上表现不稳定或连占位程序都能通过的测试。解题 Agent 只接触整理后的材料。

200 个项目的代码文件数中位数为 50，其中有 107 个 Rust 项目。样本偏向能借助命令行自动验收的软件。

[论文 §5.1](https://arxiv.org/pdf/2605.03546v1#page=7)在 100 个仓库上测得，生成测试的平均行覆盖率为 79.7%，项目原有测试为 56.8%。但只看已有专门行为或集成测试的 12 个仓库，结果就反过来了。生成测试覆盖 62.16%，原有测试覆盖 66.11%（[表 4](https://arxiv.org/pdf/2605.03546v1#page=7)）。

一行代码被执行过，断言未必能检测出那一行的错误。满分只保证这套测试通过，吞吐量、代码结构和日后修改的代价都得另外考察。

</details>

以 [gron](https://programbench.com/task/tomnomnom__gron.88a6234/) 为例。[验收报告](https://github.com/ProgramBench/20261005_mini-v2.4.5_opus-5.5-xhigh/blob/000167aa3a0aa830fb98bf79a6fcad41bea7e4dc/tomnomnom__gron.88a6234/tomnomnom__gron.88a6234.eval.json)里唯一失败的是 `test_ungron_via_symlink`，它检查通过软链接调用程序的行为。

[计分脚本](https://github.com/ProgramBench/submissions/blob/d2f842e554f6575b9793a81eb27f4e7cc19ca279/scripts/compile_leaderboard.py#L56-L89)先用每题通过的用例数除以应计分的用例数，得到单题通过率（PR）。`gron` 的 223 / 224 放进三项榜单指标，结果各不相同。

- **平均通过率（Raw Pass Rate，RPR）** 取 200 道题的算术平均值。`gron` 记 99.55%，缺分题记 0。
- **Almost** 统计通过率至少达到 95% 的题目占比，`gron` 达标。
- **Resolved** 统计全部用例通过的题目占比，`gron` 差一条。

<details markdown="1">
<summary>为什么原始日志里是 232 / 233，榜单上却是 223 / 224？</summary>

[这次运行的原始报告](https://github.com/ProgramBench/20261005_mini-v2.4.5_opus-5.5-xhigh/blob/000167aa3a0aa830fb98bf79a6fcad41bea7e4dc/tomnomnom__gron.88a6234/tomnomnom__gron.88a6234.eval.json)有 233 条记录，232 条通过。[题目清单](https://github.com/facebookresearch/ProgramBench/blob/895f65916bc5ba34a915d36da321fde0301125ad/src/programbench/data/tasks/tomnomnom__gron.88a6234/tests.json)标注了 9 条忽略项，其中 7 条连占位程序都能通过，另 2 条参考程序自己没过。

我调用了与 [`programbench info`](https://github.com/facebookresearch/ProgramBench/blob/895f65916bc5ba34a915d36da321fde0301125ad/src/programbench/cli/main.py#L141-L152) 相同的过滤函数。剔除这 9 条后，分子和分母各减 9，得到 99.5536%，与官网逐题分数一致。报告只告诉我们哪条测试失败。这里用自造输入复现原程序的行为，无法据此判定模型当时写错了哪一行。

</details>

如果下一轮只来得及修一道题，先修哪一道？假设有三个项目，分别差在构建、某个功能和一条边界规则上。

<figure class="pb-figure">
<div class="pb-impact" style="grid-template-columns:repeat(auto-fit,minmax(min(190px,100%),1fr))">
  <div><strong>让程序跑起来</strong><span>单题 0% → 90%</span><b>RPR +0.45</b><span>另外两项不变</span></div>
  <div><strong>补上一项功能</strong><span>单题 94% → 95%</span><b>Almost +0.50</b><span>RPR +0.005</span></div>
  <div><strong>补齐最后一条测试</strong><span>单题 223 / 224 → 满分</span><b>Resolved +0.50</b><span>RPR 约 +0.0022</span></div>
</div>
<figcaption>图 2　三种假设各改一个程序，另 199 题保持不变。增量的单位是百分点，未列出的指标不变。这里仅比较得分变化，实际修复成本可能相差很大。</figcaption>
</figure>

看均分，把零分修到九成的贡献约是补齐最后一条的 202 倍。看 Almost，只有第二道题跨过 95% 的门槛。要多拿一个满分，才轮到 `gron`。

## 前沿模型的表现与分差

2026 年 5 月，John Yang、Kilian Lieret 等人发表 ProgramBench 时，[表 2](https://arxiv.org/pdf/2605.03546v1#page=6) 里的 9 个模型没一个拿过单题满分。按 Almost 算，成绩最好的 Claude Opus 4.7 也只过了 6 题。

到 12 月，[官网](https://programbench.com/)已经有模型在四十多个程序上通过全部测试。12 月 30 日查阅的[逐题成绩](https://programbench.com/extended/)更新于 12 月 22 日，收录 39 组配置。三项指标的第一名恰好是三个不同的模型。

<figure class="pb-figure">
<table class="pb-scores" aria-label="官网 2026 年 12 月 22 日快照，按满分数列前三">
<thead><tr><th scope="col">提交配置</th><th scope="col">满分</th><th scope="col">≥95%</th><th scope="col">均分</th><th scope="col">美元/题</th></tr></thead>
<tbody>
<tr><td><a href="https://programbench.com/run/gpt-6-3-astra-max/">GPT 6.3 Astra (max)</a></td><td data-label="满分"><strong>42 题</strong><small>21.0%</small></td><td data-label="≥95%">137 题<small>68.5%</small></td><td data-label="均分">87.4%</td><td data-label="美元/题">28.74</td></tr>
<tr><td><a href="https://programbench.com/run/claude-opus-5-5-xhigh/">Claude Opus 5.5 (xhigh)</a></td><td data-label="满分">37 题<small>18.5%</small></td><td data-label="≥95%"><strong>141 题</strong><small>70.5%</small></td><td data-label="均分">87.7%</td><td data-label="美元/题">36.36</td></tr>
<tr><td><a href="https://programbench.com/run/gpt-6-2-astra-max/">GPT 6.2 Astra (max)</a></td><td data-label="满分">35 题<small>17.5%</small></td><td data-label="≥95%">130 题<small>65.0%</small></td><td data-label="均分"><strong>89.1%</strong></td><td data-label="美元/题">10.15</td></tr>
</tbody>
</table>
<figcaption>表 1　官网 2026 年 12 月 22 日快照，按满分数列前三。绿色标出各项最高值。</figcaption>
</figure>

GPT 6.3 和 Opus 5.5 的满分数相差 5 题。仔细核对项目名，两边都拿了满分的却只有 19 题。另有 23 题只有 GPT 拿到满分，18 题只有 Opus 拿到满分。

[GitHub 提交仓库](https://github.com/ProgramBench/submissions/tree/d2f842e554f6575b9793a81eb27f4e7cc19ca279)更新得更快。我在空目录里跑了 12 月 28 日的编榜脚本，得到 48 组结果，其中多了 Opus 5.6。接下来的分差都在这一版内计算。

<figure class="pb-figure">
<table class="pb-scores" aria-label="GitHub 提交仓库截至 12 月 28 日的本地重算，按满分数列前四">
<thead><tr><th scope="col">提交配置</th><th scope="col">满分</th><th scope="col">≥95%</th><th scope="col">均分</th><th scope="col">美元/题</th></tr></thead>
<tbody>
<tr><td><a href="https://github.com/ProgramBench/submissions/tree/d2f842e554f6575b9793a81eb27f4e7cc19ca279/submissions/20261222_mini-swe-agent_opus-5.6-max/">Claude Opus 5.6 (max)</a></td><td data-label="满分"><strong>53 题</strong><small>26.5%</small></td><td data-label="≥95%">118 题<small>59.0%</small></td><td data-label="均分">68.5%</td><td data-label="美元/题">30.83</td></tr>
<tr><td><a href="https://github.com/ProgramBench/submissions/tree/d2f842e554f6575b9793a81eb27f4e7cc19ca279/submissions/20261222_mini-swe-agent_sonnet-5.6-max/">Claude Sonnet 5.6 (max)</a></td><td data-label="满分">51 题<small>25.5%</small></td><td data-label="≥95%">104 题<small>52.0%</small></td><td data-label="均分">64.9%</td><td data-label="美元/题">23.41</td></tr>
<tr><td><a href="https://github.com/ProgramBench/submissions/tree/d2f842e554f6575b9793a81eb27f4e7cc19ca279/submissions/20261114_mini-swe-agent_fable-5.2-max/">Claude Fable 5.2 (max)</a></td><td data-label="满分">48 题<small>24.0%</small></td><td data-label="≥95%">122 题<small>61.0%</small></td><td data-label="均分">78.8%</td><td data-label="美元/题">61.53</td></tr>
<tr><td><a href="https://github.com/ProgramBench/submissions/tree/d2f842e554f6575b9793a81eb27f4e7cc19ca279/submissions/20261213_mini-swe-agent_gpt-6.3-astra-max/">GPT 6.3 Astra (max)</a></td><td data-label="满分">42 题<small>21.0%</small></td><td data-label="≥95%">137 题<small>68.5%</small></td><td data-label="均分">87.4%</td><td data-label="美元/题">28.74</td></tr>
</tbody>
</table>
<figcaption>表 2　GitHub 提交仓库截至 12 月 28 日的本地重算，按满分数列前四。费用为公开记录的总额除以 200，含估算值。</figcaption>
</figure>

Opus 5.6 比 GPT 6.3 多拿了 11 个满分，均分却低了将近 19 个百分点。两份提交都有完整的 200 个分数。Opus 满分和零分各 53 个，GPT 只有 8 个零分。

把 200 题按有没有得分拆开，差距几乎全在其中 **51 题**。这 51 题只有一方得分，48 题是 GPT，3 题是 Opus。GPT 在其中 22 题上通过了至少 95% 的测试，`jq` 和 `ripgrep` 都在里面。

剩下 149 题里，有 5 题两边都拿了零分。另外 144 题双方都有得分，Opus 平均 93.07%，GPT 平均 93.13%。这 144 题合计只拉开总均分 0.046 个百分点，前面 51 题拉开了 18.849 个百分点。

<figure class="pb-figure" id="pb-compare">
<div class="pb-panel" hidden>
  <div class="pb-controls">
    <div class="pb-heading"><strong>同一批 200 个程序</strong><button type="button" id="pb-reset">恢复默认</button></div>
    <div class="pb-pills pb-sources" role="group" aria-label="数据来源">
      <button type="button" data-source="repo" aria-pressed="true">GitHub · 48 组</button>
      <button type="button" data-source="site" aria-pressed="false">官网 · 39 组</button>
    </div>
    <div class="pb-choices">
      <div><label for="pb-a">A</label><select id="pb-a" aria-label="提交 A"></select><a id="pb-la" aria-label="查阅提交 A 的来源">来源</a><small id="pb-info-a"></small></div>
      <div><label for="pb-b">B</label><select id="pb-b" aria-label="提交 B"></select><a id="pb-lb" aria-label="查阅提交 B 的来源">来源</a><small id="pb-info-b"></small></div>
    </div>
    <div class="pb-criterion">
      <span>单题达标条件</span>
      <div class="pb-pills" role="group" aria-label="单题达标条件">
        <button type="button" data-cut="100" aria-pressed="true">100%</button>
        <button type="button" data-cut="99" aria-pressed="false">≥99%</button>
        <button type="button" data-cut="98" aria-pressed="false">≥98%</button>
        <button type="button" data-cut="95" aria-pressed="false">≥95%</button>
        <button type="button" data-cut="0" aria-pressed="false">非零</button>
      </div>
    </div>
  </div>
  <div class="pb-results">
    <div class="pb-pair" aria-live="polite" aria-atomic="true" id="pb-totals"></div>
    <div id="pb-strip" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    <div class="pb-groups" role="group" aria-label="按达标情况筛选下方项目">
      <button type="button" data-group="all" aria-pressed="true">全部<b>200</b></button>
      <button type="button" data-group="0" aria-pressed="false">都达标<b></b></button>
      <button type="button" data-group="1" aria-pressed="false">仅 A<b></b></button>
      <button type="button" data-group="2" aria-pressed="false">仅 B<b></b></button>
      <button type="button" data-group="3" aria-pressed="false">都未达标<b></b></button>
    </div>
    <div id="pb-means" aria-live="polite"></div>
    <div class="pb-project">
      <label for="pb-task">逐题查看</label>
      <select id="pb-task"></select>
      <a id="pb-link">题目</a>
    </div>
    <div id="pb-points" aria-live="polite"></div>
  </div>
</div>
<div id="pb-fallback">GitHub 快照中，Opus 5.6 与 GPT 6.3 同时满分的有 28 题，分别独占 25 和 14 题。把门槛降到 95%，同时达标的有 107 题，分别独占 11 和 30 题。</div>
<figcaption>图 3　选“非零”，再选“都达标”，可逐题查看这 144 个程序。“非零”表示得分大于 0。缺分在汇总时按 0 计，逐题查看时单独标出。分组使用未舍入的数值。</figcaption>
</figure>
<script defer src="../assets/programbench/scores.js"></script>
<script defer src="../assets/programbench/compare.js"></script>

这 144 题是看过分数后才挑出来的，不能据此断言两个模型水平相当。至于另外 51 题为什么差这么多，[Opus 5.6](https://github.com/ProgramBench/submissions/blob/d2f842e554f6575b9793a81eb27f4e7cc19ca279/submissions/20261222_mini-swe-agent_opus-5.6-max/submission.yaml) 和 [GPT 6.3](https://github.com/ProgramBench/submissions/blob/d2f842e554f6575b9793a81eb27f4e7cc19ca279/submissions/20261213_mini-swe-agent_gpt-6.3-astra-max/submission.yaml) 都只报了每题一次的成绩，没有公开解题轨迹。两份提交同用 mini-SWE-agent，推理档位、开销和运行条件也有差别。

<details markdown="1">
<summary>Vals AI 的 90.0% 和 Kimi 模型卡的 31.5，各指什么？</summary>

[Vals AI](https://www.vals.ai/benchmarks/programbench) 把逐题通过率的算术平均叫作 Raw Pass Rate。它独立评测的 GPT-6.3 Astra 是 90.0%，有 139 题达到 95%，37 题满分。官网相应的三个数是 87.4%、137 题和 42 题。这是两次独立运行。

[Kimi K3.1 Pro 模型卡的 Coding 脚注 4](https://huggingface.co/moonshotai/Kimi-K3.1-Pro#coding-benchmarks)写得很清楚，Kimi 使用 Claude Code，每题通过至少 95% 的测试就记 1 分。所以表里的 31.5 应当放在 Almost 一栏理解。它与表 2 里 Opus 5.6 的满分率 26.5% 衡量的是两件事。

</details>

<details markdown="1">
<summary>官网、GitHub 和论文里哪些数对不上？</summary>

官网和仓库中同名的行也可能有差异。例如 Claude Sonnet 4.6 的 Almost 在官网是 1.0%，仓库重算为 1.5%。[编榜脚本](https://github.com/ProgramBench/submissions/blob/d2f842e554f6575b9793a81eb27f4e7cc19ca279/scripts/compile_leaderboard.py#L63-L69)允许两种输入。逐用例的布尔记录可以重新应用忽略清单，只有一个小数的旧记录只能沿用原分数。没有更细的记录，无法确定每一处差异的成因。

[论文 §2.3](https://arxiv.org/pdf/2605.03546v1#page=4)报告 248,853 条测试，每题中位数 770。我按官网的 200 个题目 ID 遍历[固定版本的任务目录](https://github.com/facebookresearch/ProgramBench/tree/895f65916bc5ba34a915d36da321fde0301125ad/src/programbench/data/tasks)，先排除整组忽略的分支，剩下 1,832 个分支、313,289 条记录。再排除 65,845 条单独忽略的测试，得到 **247,444 条，每题中位数 761**。这是该版本的应测规模。历史提交的实际分母仍要查它自己的运行记录。

</details>

## 失分诊断与 Agent 优化

上面 51 题的差距可以从分数复算出来，原因得从日志里找。Opus 5.6 没有公开轨迹。我改查另一次有记录的提交。

[Opus 5.5（xhigh）](https://programbench.com/run/claude-opus-5-5-xhigh/)有 5 题缺分，7 题明确记了 0。我找出[这 7 份验收报告](https://github.com/ProgramBench/20261005_mini-v2.4.5_opus-5.5-xhigh/tree/000167aa3a0aa830fb98bf79a6fcad41bea7e4dc)，逐份对照解题轨迹。

**7 份全停在构建阶段。** 其中 3 份连 `compile.sh` 都找不到。以 [tree-sitter](https://programbench.com/trace/claude-opus-5-5-xhigh/tree-sitter__tree-sitter.5e23cca/) 为例，第 284 次 API 调用以 `BadRequestError` 结束。[评测器](https://github.com/ProgramBench/20261005_mini-v2.4.5_opus-5.5-xhigh/blob/000167aa3a0aa830fb98bf79a6fcad41bea7e4dc/tree-sitter__tree-sitter.5e23cca/tree-sitter__tree-sitter.5e23cca.eval.json)没找到构建脚本，1,888 条原始测试全是 `not_run`。

七次运行中，四次止于请求错误，三次止于反复出现的格式错误。直接把“构建失败”当训练标签，很容易想到补写构建脚本的数据。我更想先查中断前有没有一个能用的版本。

Agent 可以在主流程跑通时先存一版，此后只在干净构建和回归测试通过后更新。[ProgramGym 的 Program-Agent](https://arxiv.org/pdf/2610.13395v1#page=6)用的就是逐版检查、失败时回退的做法。

<details markdown="1">
<summary>剩余 token 要不要显示给 Agent？</summary>

[Anthropic 的系统卡 §8.10.1，第 230–231 页](https://www.anthropic.com/document/claude-opus-5-6-sonnet-5-6-system-card#page=230)记录了一个简单的改动。给 Opus 5.6 一个 100 万 token 的上下文窗口，却不告诉它还剩多少时，有 52% 的任务在提交前耗尽上下文。每一步都显示剩余 token 后，隐藏测试通过率从 78.6% 升到 95.4%。同样的提示对 Opus 5.5 几乎没有影响，91.2% 变成 91.1%。

报告删去了参考程序通过率低于 90% 的 34 题，在其余 166 题里也只统计参考程序通过的测试，还取消了 6 小时的限制。少数任务触发了备用模型。这个实验适合拿来设计预算提示的对照组，不能解释上面 53 个零分各自的成因。

Hu 等人在[消融实验（图 11–12）](https://arxiv.org/pdf/2609.32459v1#page=9)中把每题上限设为 300 步。在 Qwen3.7-Max 上，单独加入结构化工具或专门分工的子 Agent，各自提高了 4.57 和 5.91 个百分点，单独开启上下文压缩却下降 4.86 个百分点。这里引用的是该文的 ProgramBench 得分，不能当成满分率的增量。如果要重做这个实验，可以比较两种摘要，一种只记调试进度，另一种额外保留可重放的反例、命令和期望输出。

</details>

<details markdown="1">
<summary>报告里只有 9 条通过，没写失败，能算满分吗？</summary>

我给[官方评分函数](https://github.com/facebookresearch/ProgramBench/blob/895f65916bc5ba34a915d36da321fde0301125ad/src/programbench/eval/eval.py#L132-L190)传入两份人工构造的 JUnit XML。应测清单相同，第一份报告有 10 条通过，第二份只写了 9 条通过，没写任何失败。第一份得 100%，第二份得 **90%**。评分器对照清单，把少掉的那条补成了 `not_run`。

把一批提交包、镜像和应测清单全部固定，先反复跑参考程序，再让新旧评测器分别重放同一批提交。逐条对齐程序 ID、测试分支和用例名，分开统计通过、断言失败、运行错误、跳过、未运行和系统错误。把明确通过或断言失败的用例数除以应测数，就能看到有多少测试真正给出了判定。这个比例仅用于排查问题。

[这版命令行](https://github.com/facebookresearch/ProgramBench/blob/895f65916bc5ba34a915d36da321fde0301125ad/src/programbench/cli/main.py#L33-L65)把题间并发与题内分支并发分开，默认每题同时跑一个分支。构建脚本有 [900 秒](https://github.com/facebookresearch/ProgramBench/blob/895f65916bc5ba34a915d36da321fde0301125ad/src/programbench/eval/eval.py#L559-L571)，分支测试脚本有 [3,600 秒](https://github.com/facebookresearch/ProgramBench/blob/895f65916bc5ba34a915d36da321fde0301125ad/src/programbench/eval/eval.py#L704-L724)。这些是验收时限，跟论文里 Agent 的 6 小时分属两个阶段。

可以先只调分支并发，观察耗时的第 95 百分位、超时率和判定缺失率。再单独验证增量保存报告是否减少了中断造成的结果丢失。预先约定哪些基础设施错误允许重试，保留每次尝试。上游对特定的 [pytest-xdist 工作进程崩溃](https://github.com/facebookresearch/ProgramBench/blob/895f65916bc5ba34a915d36da321fde0301125ad/src/programbench/eval/eval.py#L731-L840)按崩溃次数选择结果。按得分挑最好的一轮会把更多尝试带来的收益算到模型头上。

</details>

**程序能跑，先把失败用例按行为归组。** 比如读文件时各种参数都对，换成从管道读却集体失败，值得去查两条输入路径在哪里分岔。

`gron` 的错误更隐蔽。它能把 JSON 拆成赋值语句，加 `-u` 又能还原。[Opus 5.5 的解题记录](https://programbench.com/trace/claude-opus-5-5-xhigh/tomnomnom__gron.88a6234/)里有 200 次模型调用，也有拿两份程序对照反向转换结果的操作。只要每次都写 `gron -u`，换多少份输入也看不出调用名的作用。

我在 Mac 上编译了[题目指定的版本](https://github.com/facebookresearch/ProgramBench/blob/895f65916bc5ba34a915d36da321fde0301125ad/src/programbench/data/tasks/tomnomnom__gron.88a6234/task.yaml)，用 `ln -s gron ungron` 给它添了个名字。接着把同一行 `json.a = 1;` 喂给三个命令。

<figure class="pb-figure">
<table class="pb-probe">
<thead><tr><th>调用方式</th><th>退出码</th><th>实际行为</th></tr></thead>
<tbody>
<tr><td><code>./gron</code></td><td>3</td><td>尝试读取 JSON，向标准错误输出报错</td></tr>
<tr><td><code>./gron -u</code></td><td>0</td><td>还原出 <code>{"a": 1}</code></td></tr>
<tr><td><code>./ungron</code></td><td>0</td><td>与上一行的输出逐字节相同</td></tr>
</tbody>
</table>
<figcaption>同一份二进制文件、同一份标准输入。表中 JSON 省略了换行和缩进。输入是我自己写的。</figcaption>
</figure>

第三个命令没带 `-u`，输出却和第二个一模一样。[手册](https://github.com/tomnomnom/gron/blob/88a6234ea2d0c487090988182ad9a7cdf6def924/README.mkd#L55-L63)建议给 `gron --ungron` 起个 shell 别名。别名会替你补参数，软链接可不会。

<details id="pb-explore">
<summary>再换两个名字，my-ungron 和 ungron-copy 哪个能还原 JSON？</summary>
<div class="pb-figure" id="pb-probe">
<div class="pb-panel" hidden>
  <div class="pb-controls">
    <label for="pb-stdin">标准输入</label>
    <select id="pb-stdin">
      <option value="0">json.a = 1;</option>
      <option value="1">{"a":1}</option>
    </select>
    <div class="pb-heading">
      <span>调用名</span>
      <label><input type="checkbox" id="pb-flag"> 加上 -u</label>
    </div>
    <div class="pb-pills" role="group" aria-label="调用名">
      <button type="button" data-bin="gron" aria-pressed="false">gron</button>
      <button type="button" data-bin="ungron" aria-pressed="true">ungron</button>
      <button type="button" data-bin="my-ungron" aria-pressed="false">my-ungron</button>
      <button type="button" data-bin="ungron-copy" aria-pressed="false">ungron-copy</button>
    </div>
  </div>
  <div class="pb-terminal" aria-live="polite" aria-atomic="true">
    <div><strong id="pb-command"></strong><span id="pb-status"></span></div>
    <div id="pb-channel"></div>
    <pre id="pb-replay"></pre>
  </div>
</div>
<div class="pb-note">这里回放同一份二进制文件的 16 次实测记录。四个名字都指向它，输入末尾都有换行。先不加参数，轮流试两个带连字符的名字，再勾选 -u 对照。</div>
<noscript>关闭脚本时可以直接看结论。输入赋值语句且不加 -u 时，my-ungron 能还原 JSON，ungron-copy 报错。</noscript>
</div>
</details>
<script defer src="../assets/programbench/gron.js"></script>
<script defer src="../assets/programbench/replay.js"></script>

答案在[入口函数的四行代码里](https://github.com/tomnomnom/gron/blob/88a6234ea2d0c487090988182ad9a7cdf6def924/main.go#L140-L143)。程序还读了 `os.Args[0]`。调用名以 `ungron` 结尾，反向模式就会打开。`my-ungron` 可以，`ungron-copy` 不行。

<details markdown="1">
<summary>查看 gron 的基本用法</summary>

`gron` 是个处理 JSON 的小工具。它能把嵌套的 JSON 拆成一行行赋值语句，方便用 `grep` 搜索。加上 `-u`，又能把搜出来的几行拼回 JSON。

```sh
printf '{"a":1}\n' | ./gron
# json = {};
# json.a = 1;

printf 'json.a = 1;\n' | ./gron -u
# {
#   "a": 1
# }
```

</details>

<figure class="pb-figure">
<div class="pb-impact">
  <div><strong>没有可验收的版本</strong><span>查终止原因、提交文件和构建日志，保留最近能构建的版本。</span><b>看按时提交率和构建成功率</b></div>
  <div><strong>判分记录不完整</strong><span>比对应测清单，在相同环境重放提交，单列平台故障。</span><b>看未运行用例占比</b></div>
  <div><strong>一组功能都失败</strong><span>按行为归类失败用例，在独立训练项目里补同类任务。</span><b>看该类通过率和整体 RPR</b></div>
  <div><strong>只差少量边界行为</strong><span>固定其余条件，只改一处输入，收集能区分两种实现的反例。</span><b>看回归用例和满分率</b></div>
</div>
<figcaption>图 4　按运行证据选择下一步实验。只有分数、没有日志时，无法判定零分的成因。</figcaption>
</figure>

提交、构建或判分出了问题，先固定模型重放现场。多个项目反复漏掉相似的功能，或者模型总找不到能推翻当前实现的反例，就值得考虑补训练数据。

## 训练环境的规模化构造

每道训练题都要有可查询的原程序、看不到源码的工作区，以及能区分不同实现的测试。训练仓库要与 ProgramBench 的 200 个评测项目隔离。

### 仓库筛选与离线构建

[ProgramGen](https://arxiv.org/pdf/2612.03336v1#page=21) 构造了两类训练题。正向题给一份整理好的规格，让模型据此实现一个包。反向题给文档和可以查询的原程序，最接近 ProgramBench。只看反向题，处理 88,000 个仓库版本，最后收下 8,117 个。平均处理约 11 个候选，才能得到一道题。

<figure class="pb-figure">
<div class="pb-yield" role="group" aria-label="ProgramGen 反向任务的构造数量，柱长按初始 88000 个候选计算">
  <div><span>进入构造</span><b>88,000</b><small>100%</small><i style="--amount:100%"></i></div>
  <div><span>能够构建</span><b>29,305</b><small>33.3%</small><i style="--amount:33.3%"></i></div>
  <div><span>验收通过</span><b>8,117</b><small>9.2%</small><i style="--amount:9.2%"></i></div>
</div>
<figcaption>图 5　ProgramGen 反向任务的生产记录。光是安装或编译失败就淘汰了 35,532 个候选。程序能跑以后，又有 17,237 个没通过测试质量检查。<a href="https://arxiv.org/pdf/2612.03336v1#page=21">附录表 9</a>列出了其余的失败原因。</figcaption>
</figure>

更容易低估的是合成成本。仅算最后入选的项目，连同它们自己的重试，平均每题用了 730 万 token。算上半路淘汰的项目，平均每道成题要摊到 **2,900 万 token**。[表 10](https://arxiv.org/pdf/2612.03336v1#page=22) 在这里把输入、缓存输入和模型输出都算了进去。拿这个数乘输出单价会高估费用，拿它当成 SFT 语料量也不对。

[ProgramGym](https://arxiv.org/pdf/2610.13395v1#page=5) 先按语言和项目热度分层取样，去掉 fork、归档、重复项和已知评测项目，检查许可信息、锁定提交，查找构建配置。这样筛出 30,459 个候选。最终发布了 [1,648 个环境](https://huggingface.co/datasets/ProgramGym/programgym-1648)。

Agent 把联网下载和断网编译分给 `download.sh` 和 `compile.sh` 两份脚本。编译成功后，还得实际启动一次，排除缺少动态库等问题。哪一步失败，就把对应的日志退给 Agent 修。

我把四套公开清单合起来，7,376 条记录只对应 7,001 个仓库名。划分训练集和验证集时，同一项目的不同版本应放在同一侧。

<details markdown="1">
<summary>四套任务清单的重合程度与版本差异</summary>

ProgramGen 只取经过复验的反向题，MindForge 去掉同一任务的覆盖率镜像。把仓库名统一成小写，出现了不少熟面孔。比如 `01mf02/jaq` 在 MindForge 的任务名里带着 `9616019`，ProgramLab 的提交号却以 `ebd9d94` 开头。只按提交号切分，这两个版本就可能分到训练集和验证集两侧。

<figure class="pb-figure">
<table class="pb-inventory">
<thead><tr><th scope="col">公开清单</th><th scope="col">纳入条数</th><th scope="col">新增仓库名</th></tr></thead>
<tbody>
<tr><th scope="row"><a href="https://huggingface.co/datasets/Lego-X/ProgramGen/tree/1256c55599596c8a0e6abda6068c68b5475524ef/tasks">ProgramGen</a></th><td>3,905</td><td>3,905</td></tr>
<tr><th scope="row"><a href="https://huggingface.co/datasets/ProgramGym/programgym-1648/tree/f5316a06083461745124f8e12b290b4733356402">ProgramGym</a></th><td>1,648</td><td>1,598</td></tr>
<tr><th scope="row"><a href="https://huggingface.co/datasets/Program-Lab/ProgramLab/tree/c753e0fae3f2cd63c2e420f97caf16457a62fb92">ProgramLab</a></th><td>1,261</td><td>1,125</td></tr>
<tr><th scope="row"><a href="https://huggingface.co/datasets/centre-for-swe/MindForge-27B-Training-Trajectories/tree/110407739408831dd2b093f16e3beb7ad6f54100">MindForge</a></th><td>562</td><td>373</td></tr>
<tr><th scope="row">合计</th><td>7,376</td><td>7,001</td></tr>
</tbody>
</table>
<figcaption>表 3　按表中顺序逐套加入，统计此前没出现过的仓库名。调整顺序会改变每一行的新增数，合计不变。ProgramLab 和 MindForge 单独比较，有 153 个同名仓库。</figcaption>
</figure>

这 7,001 个名字与 ProgramBench 的 200 个名字没有精确重合。换过名字的项目、镜像仓库、移植版和复制出来的代码仍有可能混在里面。实际做训练，我会把同源仓库归到一组，按组划分训练和验证，再抽查代码近邻。公开题解、评测轨迹和隐藏测试要另外排查。文中用 `gron` 解释原理，采集训练数据时要把它留在评测集。

</details>

<details markdown="1">
<summary>公开版的 3,905 题和生产记录的 8,117 题是什么关系？</summary>

8,117 是那一轮生产收下的反向题。[项目发布页](https://huggingface.co/datasets/Lego-X/ProgramGen)提供其中一部分，当前正反向共 6,121 题。复验索引里有 5,931 题，其中反向 3,905 题。公开版还撤过一道正向题及其轨迹，和论文初版相差一条。

即使只看这 3,905 道反向题，索引里仍有 755 题的参考实现分数低于 1，5 题的空提交分数大于 0。同时满足参考满分、空提交零分的有 3,145 题。这里是按发布字段复算，没重跑容器。若准备用这批环境做 RL，可以先用这 3,145 题试跑，其他任务逐一检查失败原因。

[清单和复算脚本](../assets/programbench/learning.zip)还保留了四套数据两两重合的数量、版本字段和筛选方法。许可、镜像可用性和任务协议仍需按项目核实。

</details>

### 隐藏测试的生成与复验

出题的 Agent 可以读源码。ProgramGym 把参数解析、文件读写等功能分给不同的 Agent，各自写黑盒测试。带插桩的原程序跑一遍，标出还没走到的路径。下一轮带着覆盖信息和失败记录补题。它为这批项目调用了 5,918 个出题子 Agent。[源码和构造流程](https://github.com/Acm1011/ProgramGym)可以对照着看。

也可以主动检验测试的质量。假如把 `gron` 里检查调用名的几行删掉，哪条测试能发现？

如果测试全带着 `-u`，这个改动就能蒙混过关。补一条不带参数的软链接调用，再检查退出码和还原出的 JSON，才能把两个版本区分开。

这种检验叫变异测试。[ProgramGen 表 12](https://arxiv.org/pdf/2612.03336v1#page=24) 从反向任务里抽了 100 题，向原实现注入错误。去掉编译不过的变体，余下 764 个，评分器只识别出 242 个，检出率 31.7%。测试通过率再精确，也得问一句它对哪些错误敏感。

<details markdown="1">
<summary>出题后要做哪些复验？为什么论文里还有一个 77.1%？</summary>

[ProgramGen §3.3–3.4](https://arxiv.org/pdf/2612.03336v1#page=6) 对反向题的每一条测试跑两次原程序，检查断言，再换上八个简单替身，包括输出为空、照抄标准输入的程序。任一替身蒙混过关，这条测试就得返工或弃用。最多修四轮，至少留下 200 条计分测试，覆盖八类以上行为。

整题打包后，另起断网容器，再用最终评分器评两次参考实现，反向题两次都应满分。整题的负对照要求替身不能拿满分。这比逐条筛选时的要求宽。换了镜像、依赖或评分脚本，应该把两层检查重新跑一遍。

表 12 的 77.1% 只看有执行轨迹的 75 个 Go 和 Rust 项目，而且只统计测试实际跑到的代码上的变异。它回答的是一旦跑到了这个位置，断言有多大机会发现错误。前面的 31.7% 还包括压根没被跑到的地方。个别变异也可能没有改变外部行为，不能把所有幸存变体都当作已知缺陷。

</details>

### 采样隔离与独立验收

[ProgramLab](https://programlab.blog/) 用这样的环境做强化学习（RL）。每次采样都从新工作区开始。Agent 提交源码后，另一容器重新编译，运行隐藏测试，把通过比例交给训练器。图中的原程序采用 [ProgramGen 的隔离方式](https://arxiv.org/pdf/2612.03336v1#page=6)。

<figure class="pb-figure">
<div class="pb-rl-map">
  <div class="pb-rl-step">
    <strong>① 重置环境</strong><span>固定任务版本、依赖和预算</span><small>新工作区，清空上一次的文件</small>
  </div>
  <div class="pb-rl-loop">
    <div><strong>解题 Agent</strong><span>读文档、写代码、自测</span></div>
    <div class="pb-rl-io"><span>输入与参数 →</span><span>← 输出与退出码</span></div>
    <div><strong>原程序</strong><span>允许查询，源码隔离</span></div>
  </div>
  <div class="pb-rl-transfer">↓　Agent 提交源码和 <code>compile.sh</code></div>
  <div class="pb-rl-step pb-rl-grade">
    <strong>② 独立验收</strong><span>干净构建 → 隐藏测试</span><small>用例和逐条判定留在评测端</small>
  </div>
  <div class="pb-rl-transfer">↓　通过数 / 应测数</div>
  <div class="pb-rl-step">
    <strong>③ 更新策略</strong><span>同题多次尝试，比较奖励</span><small>新策略再从干净工作区开始</small>
  </div>
</div>
<figcaption>图 6　以强化学习为例，前两步完成一次采样和判分。解题过程中能反复获得原程序的反馈。隐藏用例只在提交后运行，训练器获得整次尝试的分数。图中用独立服务提供原程序，ProgramLab 实际用的是只许执行的二进制文件。</figcaption>
</figure>

环境服务给训练器回一个 `failed`，信息就丢了。模型交来的代码编译不过，这次尝试应该得零分。拉取镜像时机器宕机，模型连题都没拿到，就该重新调度这次尝试。

<details markdown="1">
<summary>实现 reset、step 和 submit 时，哪些状态要分开？</summary>

下面是我会采用的训练环境约定。正式跑 ProgramBench 时仍用官方评测器。

- **reset**。任务版本绑定仓库提交、镜像摘要、测试清单和评分脚本。每个采样实例只共享只读依赖，工作区和临时目录独立。不给解题端挂载原仓库、构建缓存、测试或其他实例的输出。固定语言环境、时区与随机种子，记录资源上限。
- **step**。允许查询原程序、编辑文件、编译、运行自测。每次返回可见输出、退出码、剩余时间与 token。对会改文件的命令，记录调用前后的变化。若有多个连续操作依赖同一个文件，在本次尝试中保留状态。切换尝试时清空。
- **submit**。冻结提交内容，校验文件清单，在看不到原程序的环境里重建。从同一份产物分别启动测试分支。评分端保存每个用例的 ID 和结果，训练端拿到标量奖励。应测数在采样前就已确定，漏跑不能缩小分母。
- **失败归因**。候选代码崩溃、超出约定预算和平台故障分别记录。只对事先定义的基础设施故障重试，重试同一份产物，不挑高分。参考实现复跑也失败时隔离这道题，保留原始结果、原因和丢弃比例。
- **采样调度**。用任务版本、策略版本和尝试编号定位一次运行。短任务跑完即可回收容器。长任务记录上下文分段与工作区检查点。组内比较前核对版本和预算，标记迟到或缺失的样本，避免把最慢的一批难题悄悄从训练里滤掉。

[练习包](../assets/programbench/learning.zip)里的 `uniq_env.py` 实现了这三个动作的最小版本。它只允许三条探测输入和两个手写候选，便于检查奖励怎么算，不能用来安全执行任意生成代码。

</details>

## 监督微调与强化学习

让教师模型解题，把它的操作和观察记录下来，就有了监督微调（SFT）的素材。换成当前策略反复尝试，独立验收的分数又能用作强化学习的奖励。两种方法可以共用环境。

<figure class="pb-figure">
<div class="pb-impact">
  <div><strong>监督微调</strong><span>教师解题 → 记录操作和观察 → 选择要学习的动作</span><b>这一步值得模仿吗？</b></div>
  <div><strong>强化学习</strong><span>当前策略多次解题 → 独立判分 → 比较同一道题的奖励</span><b>测试能把两种实现区分开吗？</b></div>
</div>
<figcaption>图 7　同一个错误动作，在监督微调时要判断它是否值得模仿，在强化学习时要检查它会不会改变最终奖励。</figcaption>
</figure>

### 教师轨迹的采集与恢复

[ProgramGen 表 13](https://arxiv.org/pdf/2612.03336v1#page=25) 专门数了数教师模型在第一次改文件之前跑过的 shell 命令。按规格写包，中位数是 10 条。可以试原程序的反向题，中位数是 **74 条**。后者整条轨迹的中位长度接近 26 万 token。

我从 [ProgramGen 的公开轨迹](https://huggingface.co/datasets/Lego-X/ProgramGen/tree/1256c55599596c8a0e6abda6068c68b5475524ef/trajectories/data/reverse/gamache__jsonxf.ab914dc__7zX2RLB/agent)里找了另一个处理 JSON 的工具 [jsonxf](https://github.com/gamache/jsonxf)。它负责美化和压缩 JSON。教师先拿对象、数组和带空格的字符串试了几轮，随后单独输入一个右花括号 `}`。

按 JSON 语法，这当然不合法。原程序却返回了退出码 0，标准错误为空，输出是一个换行、一个 `}`、再一个换行。如果打算先让标准 JSON 解析器读完整份输入，解析失败就报错，这一个字符足够推翻这个方案。

这份文件只有一行 JSON。我拆开看了看，最后一次请求里装了 252 条消息。按工具调用顺序数，第 45 次是用编辑器创建 `/tmp/model.py`，第 76 次是创建 `/workspace/src/lib.rs`。中间那些试验，在最终提交的 Rust 文件里很难找全。

<details markdown="1">
<summary>一行 JSON 里，怎样对齐 126 次工具调用？</summary>

252 条消息里有一条系统指令、一条用户消息、124 条助手消息和 126 条工具返回。有两轮助手一次发出了两个工具调用。按相邻两行配对，到第一次并行调用就会出错。按 `tool_call_id` 连接，能对齐 109 次终端调用和 17 次文件编辑器调用。最后的 `finish` 动作在响应里，另算。

一次终端调用可能执行一整段 shell 循环，所以工具调用次数也不能直接当成命令数。上面的 74 是论文整批反向轨迹的命令数中位数，这里的 126 是单条轨迹里的工具调用数。

我还把[轨迹索引](https://huggingface.co/datasets/Lego-X/ProgramGen/tree/1256c55599596c8a0e6abda6068c68b5475524ef/trajectories)与[两个任务索引](https://huggingface.co/datasets/Lego-X/ProgramGen/tree/1256c55599596c8a0e6abda6068c68b5475524ef/tasks)按 `task_id` 对了一遍。2,584 条轨迹里，2,570 条在训练任务索引里有对应项，其余 14 条在两个任务索引里都没找到。有记录可以读，不等于能从清单定位镜像、重放操作和重新判分。

</details>

[MindForge](https://arxiv.org/pdf/2607.27146v2#page=3) 用 GLM-5.2 扮演解题者。每次给它一个干净工作区，让它自己试原程序、写实现、编译。模型显式宣布完成，提交的脚本又确实能构建出可执行文件，这趟尝试就有资格留下。作者没给所有项目定一个统一的通过率门槛。

假设第 180 步遇到 API 中断，前 179 步写过的文件怎么办？MindForge 会退到最后一个正常步骤，在新环境里重放此前的工具调用，恢复工作区后再继续采样。只把聊天记录发回去，模型下一步很可能要打开一个根本不存在的文件。

最终，562 个项目留下了 [1,001 条完整轨迹](https://huggingface.co/datasets/centre-for-swe/MindForge-27B-Training-Trajectories)，按 256K 训练长度筛过后，用上了 973 条。[论文表 3](https://arxiv.org/pdf/2607.27146v2#page=5) 报告，Qwen3.6-27B 微调后，ProgramBench 平均通过率由 37.98% 升到 49.51%。评测用 mini-SWE-agent、512K 上下文，每题跑一次。

[ProgramGym](https://arxiv.org/pdf/2610.13395v1#page=36) 用 DeepSeek-V4-Flash-0731 采了 64,505 个训练片段。Claude Code 每次重置或切换上下文都会产生新片段。比较语料规模，还得看独立项目数、完整尝试数和参与计算损失的 token 数。

<details markdown="1">
<summary>如果自己采集，哪些字段值得从第一次运行就开始记？</summary>

同一个项目下，我会把任务、尝试、上下文片段和工具调用分四层编号。下面是建议的记录格式，字段名可按自己的框架调整。

```text
task      repo · commit · image_digest · verifier_version · split
episode   policy · harness · seed · budget · stop_reason · submitted_tree
segment   episode_id · parent_segment · context_version · prefix_length
turn      action · args · exit_code · stdout · stderr · workspace_diff
grade     build_status · expected · passed · not_run · failure_kind
```

原始工具输出按内容存一份，轨迹里记引用和当时模型实际看见的截断版本。重放时，核对关键文件摘要、退出码和可观察输出。时间戳、临时目录和随机数造成的差异要提前约定比较方式。重放对不上，单独标记这一段，避免把环境漂移教成一次成功修复。

数据规模大时，按任务保留不可变的依赖镜像，给每次尝试单独的可写层。构建、采样和判分分别排队。重新派发同一次尝试时带上原编号，已经验收的产物按版本复用。这样既能在断点恢复，也能查清重复写入了多少轨迹。[ProgramGen §3.5–3.6](https://arxiv.org/pdf/2612.03336v1#page=6)描述了构造阶段的恢复和并发控制。

</details>

### 监督微调的数据选择

上面那条 `jsonxf` 轨迹，最后得了 99.27%。如果只收满分，它就没了。我把 [ProgramGen 公开的 1,295 条反向轨迹](https://huggingface.co/datasets/Lego-X/ProgramGen/tree/1256c55599596c8a0e6abda6068c68b5475524ef/trajectories)按最终奖励数了一遍，正好满分的只有 405 条。其余 **890 条**都超过了 90%，却会被同一条规则删掉。这批数据发布前已经筛过一轮，不能拿 405 / 1,295 估计教师在新题上的满分率。

把门槛放宽成按得分取前一半，也有麻烦。几百行的小工具容易拿满分，几万行的项目即使实现了大部分功能也可能只有七成。混在一起挑，难题会越挑越少。

作者在[另一组规模实验](https://arxiv.org/pdf/2612.03336v1#page=22)里尝试按项目大小分档。先给每个环境取最近一次有提交的教师尝试，共 9,560 条。查过违规读取源码、环境故障等问题，剩 7,636 条。再去掉工具请求没有返回值等记录残缺的样本，剩 7,265 条。剔除超过 524,288 token 的样本，剩 7,239 条。

接下来才按分数挑。正反向各自按源码行数取对数，划成十档，在每档里保留排名靠前的一半，同时要求通过率至少 60%。最后有 1,462 条正向、2,170 条反向轨迹可供抽样。源码行数只能粗略估计难度，但至少一个大项目的七成分有机会留下来。

用哪种轨迹做微调，还取决于准备让模型解决哪类问题。ProgramGen 比较了按规格写包的正向轨迹和探查原程序的反向轨迹，最值得对照的是语料规模相近的两组。

<figure class="pb-figure">
<table class="pb-tuning">
<thead><tr><th scope="col">训练轨迹</th><th scope="col">token</th><th scope="col">平均通过率</th><th scope="col">Almost</th></tr></thead>
<tbody>
<tr><th scope="row">初始模型</th><td>—</td><td><span style="--amount:48.0%">48.0%</span></td><td>4.0%</td></tr>
<tr><th scope="row">正向 1,000 条</th><td>145M</td><td><span style="--amount:55.0%">55.0%</span></td><td>0.5%</td></tr>
<tr><th scope="row">反向 500 条</th><td>126M</td><td><span style="--amount:61.7%">61.7%</span></td><td>5.5%</td></tr>
<tr><th scope="row">反向 1,000 条</th><td>250M</td><td><span style="--amount:61.6%">61.6%</span></td><td>6.5%</td></tr>
<tr><th scope="row">反向 2,000 条</th><td>503M</td><td><span style="--amount:63.1%">63.1%</span></td><td>7.0%</td></tr>
<tr><th scope="row">各 500 条</th><td>197M</td><td><span style="--amount:60.6%">60.6%</span></td><td>7.5%</td></tr>
</tbody>
</table>
<figcaption>图 8　<a href="https://arxiv.org/pdf/2612.03336v1#page=23">ProgramGen 表 11</a> 选行。Qwen3.8-27B，统一微调 8 轮，OpenHands 评测。横条从 0 画到 100%。token 是语料规模，没有乘训练轮次。最后一行正反向各 500 条。</figcaption>
</figure>

把 145M token 的正向数据换成 126M token 的反向数据，轨迹少了一半，平均通过率反倒高了 6.7 个百分点。可在给定规格写仓库的 NL2Repo-Bench 上，正向那一组又以 42.6% 对 38.6% 领先。目标只看 ProgramBench 时，我会先采反向轨迹。要兼顾按规格写仓库的能力，正向数据仍值得保留。

同样值得留意的是，反向轨迹从 500 条加到 2,000 条，语料扩大约四倍，均分只从 61.7% 变成 63.1%。这几行数据还不足以拟合一条规模曲线。两类语料的语言和项目构成不同，训练步数也随语料量变化，无法把分差全归给模型写代码前的探索。

<details markdown="1">
<summary>模型试错的那几步要不要算 loss？</summary>

以 `gron` 为例，第一次沿用 `-u` 没有发现差异，第二次换掉程序名才找到反例。两次命令都合法，第一次提供了对照。只因第一次没发现新问题就删掉它，第二步反而难懂了。

另一种情况是模型反复调用环境里根本没有的工具。[ProgramGym 附录 D.1](https://arxiv.org/pdf/2610.13395v1#page=36)保留上下文，把这些无效动作的损失权重设成零。系统指令、用户输入和工具返回也不作为预测目标。这样模型能看到报错，并学习下一步如何恢复。

[ProgramGen 表 3](https://arxiv.org/pdf/2612.03336v1#page=11) 用同一批 500 条反向轨迹做过对照。屏蔽 5,334 个格式错误、反复无效操作等回合后，评测时每千回合被标记的问题从 10.8 次降到 4.4 次，平均通过率从 60.7% 变成 61.7%。SWE-bench Verified 从 77.4% 变成 77.0%。这次改动对工具使用习惯的影响，比对最终分数的影响明显得多。

论文[主结果表 2](https://arxiv.org/pdf/2612.03336v1#page=9)另采了一批数据，教师换成 DeepSeek-V4.1-Flash-1017，要求分数大于 0.9，取 2,585 条轨迹。那组的均分从 48.0% 升到 61.0%，Almost 从 4.0% 升到 10.0%。不能把它当作上图里继续加数据的下一个点。

</details>

### 强化学习的奖励设计

ProgramLab 团队拿 Qwen3.6-35B-A3B 做单 Agent 训练，在 GitHub Copilot CLI 中每题采 16 次，每次最多 2 小时、128K 上下文，共更新 60 步。训练完换到 Claude Code，给 256K 上下文，仍然每题 2 小时，跑全 200 题。[作者报告的通过率](https://programlab.blog/)从 13.7% 升到 24.0%。换成 mini-SWE-agent，涨幅缩到 4.1 个百分点。

[CodeMidas](https://arxiv.org/pdf/2609.22068v1#page=5) 则从 3,185 个代码库里挖掉核心实现，保留接口和部分工程结构，得到 5,545 道训练题。每道题用六个干净容器验收，缺实现的版本两次都得失败，放回原实现后四次都得成功。再让模型试答，复核判分是否合理，留下在筛选预算下既有人做对、也有人做错的题。

CodeMidas 用二值奖励做 GRPO，每题采 32 次。[MiMo-V2.5 的结果](https://arxiv.org/pdf/2609.22068v1#page=7)是 ProgramBench **Almost 从 4.5% 升到 21.5%**。补全大块实现练到的能力迁移到了整程序重写。不过，这个结果没告诉我们平均通过率涨了多少。两组实验用的模型、任务和指标都不同，也分不出哪种奖励更好。

要在自己的训练集上比较，我会给每题采几次，同一批提交算两遍分。一遍按比例，一遍只有全部通过才给 1 分。比如四次通过率是 30%、55%、75%、90%，二值奖励全是 0，比例奖励还能给出次序。要是四次的通过率也全是 0，得先查构建、任务难度和测试本身。

<details markdown="1">
<summary>长轨迹压缩过上下文，怎么接回训练器？</summary>

[ProgramLab 的实现说明](https://programlab.blog/)里，Agent 通过本地代理请求模型。代理记录每次请求的输入 token、实际采到的 token 和对应的对数概率。相邻请求共享前缀时可以合并，重复出现的历史不再算一遍损失。训练只覆盖模型生成的部分。

假如第 80 轮以后，框架把对话压缩成一段摘要，第 81 轮模型看到的输入就变了。此时要另起一段，保存新输入和它所属的原尝试。ProgramLab 把生成摘要的那次调用也纳入训练。新片段仍然属于同一次提交，统计奖励时要避免把一局长任务按片段数重复加权。

执行与参数更新可以异步进行。要记录行为策略版本，限制采样和更新之间能隔多少版参数。ProgramLab 报告用了滞后限制，未在该节给出具体上限。[CodeMidas 表 A1](https://arxiv.org/pdf/2609.22068v1#page=15)在自己的配置里给的是 8。两者的调度方式和任务时长可能不同。

</details>

奖励有时候区分不了好坏，原因就藏在生成的测试里。我用系统自带的 `uniq` 做了个小实验。只考虑标准输入，每行一个 A 或 B。假如第一回试出来的结果是 `A A B` 变成 `A B`，下面两种写法都说得通。一个记住所有见过的行，另一个只跟上一行比。

<figure class="pb-figure">
<ol class="pb-trajectory" aria-label="用三次运行区分两种去重规则">
  <li><strong>1　观察</strong><samp>A A B <i>→</i> A B</samp><span>全局去重和相邻去重都能解释这次输出。</span></li>
  <li><strong>2　找反例</strong><samp>A B A <i>→</i> A B <b>A</b></samp><span>把两个 A 分开。最后一个 A 留下了，全局去重的猜想不成立。</span></li>
  <li><strong>3　改完再测</strong><samp>A B B A <i>→</i> A B A</samp><span>改成只比较相邻行。重复的 B 合并，首尾的 A 都保留。</span></li>
</ol>
<figcaption>图 9　每个字母代表一行，箭头右侧是本机运行结果。例如第二步可用 <code>printf 'A\nB\nA\n' | uniq</code> 复现。这是独立的教学示例。</figcaption>
</figure>

把两种写法当成同一道题的两次提交。探索时只允许试上面三个例子，判分用另外一批输入，每个有 5 到 7 行。奖励取答对的比例。

第一套测试里，所有的 A 都排在 B 前面。两种实现都过了全部 12 条。现在保留每个用例里 A 和 B 的个数，只把一部分 A 移到末尾。点一下“分开 A”就能看到区别。

<figure class="pb-figure" id="pb-uniq">
<div class="pb-panel" hidden>
  <div class="pb-controls">
    <div class="pb-heading"><strong>换一套测试，重算奖励</strong></div>
    <div class="pb-pills" role="group" aria-label="选择给两种实现打分的测试集">
      <button type="button" data-suite="blocks" aria-pressed="true">A 在前</button>
      <button type="button" data-suite="split" aria-pressed="false">分开 A</button>
      <button type="button" data-suite="all" aria-pressed="false">全部排列</button>
    </div>
    <div class="pb-u-nav"><button id="pb-uniq-prev" type="button">上一例</button><span id="pb-uniq-index"></span><button id="pb-uniq-next" type="button">下一例</button></div>
    <div class="pb-u-case" aria-live="polite" aria-atomic="true">
      <span>输入</span><samp id="pb-uniq-input"></samp>
      <span>实测输出</span><samp id="pb-uniq-answer"></samp>
    </div>
  </div>
  <div class="pb-results" aria-live="polite" aria-atomic="true">
    <div class="pb-candidates">
      <div class="pb-candidate">
        <strong>全局去重</strong>
        <div class="pb-u-out"><samp id="pb-uniq-global-output"></samp><span id="pb-uniq-global-status"></span></div>
        <div class="pb-u-count"><b id="pb-uniq-global-pr"></b><span id="pb-uniq-global-count"></span></div>
        <i class="pb-u-bar" id="pb-uniq-global-bar"></i>
        <div class="pb-u-adv">减去均值后 <b id="pb-uniq-global-center"></b></div>
      </div>
      <div class="pb-candidate">
        <strong>相邻去重</strong>
        <div class="pb-u-out"><samp id="pb-uniq-adjacent-output"></samp><span id="pb-uniq-adjacent-status"></span></div>
        <div class="pb-u-count"><b id="pb-uniq-adjacent-pr"></b><span id="pb-uniq-adjacent-count"></span></div>
        <i class="pb-u-bar" id="pb-uniq-adjacent-bar"></i>
        <div class="pb-u-adv">减去均值后 <b id="pb-uniq-adjacent-center"></b></div>
      </div>
    </div>
    <div id="pb-uniq-why"></div>
  </div>
</div>
<div id="pb-uniq-fallback">当 A 全在 B 前面时，两种算法各通过 12 条。分开 A 后，全局去重通过 0 条，相邻去重通过 12 条。穷举 224 种输入时，两种算法分别通过 36 条和 224 条。</div>
<figcaption>图 10　两种手写实现与本机 <code>/usr/bin/uniq</code> 对比。“相同”或“不同”指当前一例，百分比按整套测试计算。下方的数是各自奖励减去两个奖励的平均值。第三套包含前两套。</figcaption>
</figure>
<script defer src="../assets/programbench/uniq.js"></script>

如果训练时用同题两次采样的平均奖励作基线，第一套测试给出的相对信号都是 0。第二套是 −0.5 和 +0.5。改动全在出题这边，两种算法才分出了高下。

当然，第二套专挑全局去重会出错的例子。拿它检查这个 bug 很合适，拿它估计日常表现就偏了。我另外穷举了 5 到 7 行的 224 种排列。全局去重答对 36 例，相邻去重答对 224 例。两种算法写法不同却给出相同结果的 36 例，恰好都是字母至多切换一次的输入。固定长度为 `n` 时有 `2n` 种，三个长度加起来是 `10 + 12 + 14`。

做大项目也会遇到同样的取舍。假如一套测试有 90 条检查格式化，10 条检查文件覆盖，模型只做完格式化就能拿九成奖励。训练时可以多采文件覆盖相关的题，把失败例加进下一轮出题清单。比较两轮模型时，要留一套分布不变、没参与选题的测试，否则分数变动有多少来自换题就说不清了。

## 优化效果的验证

假设训完模型，顺手又升级了 Agent，均分从 34.87% 涨到 56.25%。这 21.38 个百分点里，多少该算给新数据？

[ProgramGym 表 2](https://arxiv.org/pdf/2610.13395v1#page=8) 正好做全了四组实验。

<figure class="pb-figure">
<table class="pb-inventory pb-cross">
<thead><tr><th scope="col">运行框架</th><th scope="col">原模型</th><th scope="col">微调后</th><th scope="col">差值</th></tr></thead>
<tbody>
<tr><th scope="row">Claude Code</th><td>34.87%</td><td>42.84%</td><td>+7.97</td></tr>
<tr><th scope="row">Program-Agent</th><td>55.71%</td><td>56.25%</td><td>+0.54</td></tr>
</tbody>
</table>
<figcaption>表 4　相同的两份 Qwen3.8-27B 权重，每题限时 8 小时，8 核 CPU、16 GB 内存。每行只换模型，每列只换框架。最后一列是平均通过率相差的百分点。</figcaption>
</figure>

只换权重，在 Claude Code 下涨了 7.97 个百分点，在 Program-Agent 下只差 0.54 个百分点。与此同时，Claude Code 下均分提高的同时，过 95% 的程序从 7 个减到了 3 个，满分也从 1 个变成了 0 个。如果目标是增加满分题，单看均分会误判这次微调的收益。

Program-Agent 把探查、实现和复核拆开。探查者只读文档、跑原程序，把观察到的行为写给实现者。实现者看不到原程序。复核时再拿两个版本对照，找到反例，交给下一轮修。要判断这种分工和微调教会的能力重叠多少，还得逐题查记录。

**下一轮采样的预算**可以先在独立开发集上估算。下面是一套实验建议。

按语言、项目规模和通过率分层抽 100 题。固定模型和工具，每题试 4 次，用这 400 份记录估计成本，看看多少题能拉开组内分数，再决定哪些类型值得每题采 16 次。实际训练另选仓库，只复用选题规则。

<details markdown="1">
<summary>一套能把数据、训练和工具收益分开的实验设计</summary>

先做**数据对照**。从同一份基座开始，在相同训练仓库上构造两份语料。A 保留文档、最终实现和自测。B 用一部分配额换入含原程序查询、反例、修复和回归的轨迹。保持训练步数、每步打包 token 数、仓库权重与长度分布接近，另报实际参与损失的 token 数。若有效监督量明显不同，再做一次匹配有效 token 的对照。

再做**工具对照**。让 A、B 各自在同一框架下开启和关闭预算提示，得到四组。固定上下文、时间、工具权限、采样温度和尝试次数。100 个开发项目每种配置试 4 次，合计 1,600 次。先用试采记录估计每题的输入、缓存、生成、容器时长和验收开销，再决定是否值得全跑。

做**奖励对照**时，旧提交只能检验奖励是否有区分度。要测策略能否因此进步，得从同一个 SFT 检查点出发，用同一批训练任务分别做比例奖励和二值奖励的在线训练。固定总采样预算和更新步数，记录组内全同分的比例、每百万生成 token 得到的有效组数，以及单位容器小时带来的开发集增益。

评测时逐题保存所有尝试，先在题内求均值，按项目配对重采样估计差值区间。一起报平均通过率、Almost、满分率、零分数、按时提交率、干净构建率、每题成本和耗时的第 95 百分位。多次尝试的均值与挑最好一次分别报告。冻结选题、配方和阈值后，再评保留集。

</details>

回到开头的两道题。`tree-sitter` 先要确认中断前有没有留下能构建的版本。`gron` 则要确认模型能识别一条未写在常见调用示例里的规则。我会把下面两种调用放进同一组回归测试。

```sh
ln -s gron my-ungron
ln -s gron ungron-copy
printf 'json.a = 1;\n' | ./my-ungron
printf 'json.a = 1;\n' | ./ungron-copy
```

第一次调用能还原 JSON，第二次必须报错。将来有人把后缀判断改成字符串包含，第一条测试照样能过。能抓住这次回归的，恰好是那个本来就应该报错的名字。
假如下一版 `tree-sitter` 通过了九成测试，满分数仍然不变。假如 `gron` 补齐了最后一条，均分又几乎不动。下一轮该把时间花在哪儿，取决于要让更多程序先跑起来，还是要让已有实现兼容最后那几种用法。
如果只看满分率，很容易漏掉 `tree-sitter` 从没能构建到能跑通大部分测试的进展。如果只看均分，`gron` 的最后一次修复又几乎看不见。逐题保留构建结果、分数和失败用例，下一轮才知道时间该花在哪儿。

---

[下载训练资料和实验脚本](../assets/programbench/learning.zip) · [下载榜单复算包](../assets/programbench/reproduce.zip)

<details markdown="1">
<summary>如何离线核对数字、复现小实验？</summary>

训练资料包里的 `research.md` 逐项列出了论文版本、表号、实验设置和清单差异。解压后运行以下命令，需要 Python 3.9 或更新版本，默认离线。

```sh
python3 inventory.py
python3 uniq_env.py --export trajectories.jsonl
```

第一条复算训练仓库的重合数量、参考分数分布、轨迹索引和 `jsonxf` 工具调用统计。第二条用实测输出回放两种手写策略，导出六条教学轨迹。加 `--live` 可在装有 `/usr/bin/uniq` 的机器上逐条复验。要从固定版本重新获取四套公开清单和一条 `jsonxf` 教师记录，可执行 `python3 inventory.py --refresh indexes`。

在榜单复算包里运行以下命令。

```sh
python3 recount.py results
```

`results/scores.csv` 每行是一份提交，空白表示缺分，数字 0 是显式零分。`results/tasks.csv` 记录每题的测试分支数、原始条数和计分条数。脚本同时核对两张表的汇总、交集和分组均值。

要从源头重建数据，使用[评测器 895f659](https://github.com/facebookresearch/ProgramBench/tree/895f65916bc5ba34a915d36da321fde0301125ad)与[提交仓库 d2f842e](https://github.com/ProgramBench/submissions/tree/d2f842e554f6575b9793a81eb27f4e7cc19ca279)，按包内说明运行 `rebuild.py`。`verify_case.py` 可复算 `gron` 的原始报告和缺失用例实验，也能对自行编译的 `gron` 重放 16 组输入、调用名和参数组合。加上 `--audit-zeros zeros.csv` 可以重新核对 Opus 5.5 的七份零分记录，文件中附有每道题的轨迹和验收报告链接。

本文在本地核对了两份榜单、评分函数、公开任务清单和命令行示例。训练效果引自各团队的报告，没有在本地训练模型或重跑整套评测。

</details>
