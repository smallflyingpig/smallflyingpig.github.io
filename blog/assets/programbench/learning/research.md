# ProgramBench 训练资料核对笔记

核验日期 2026-12-30。随文脚本可重算任务清单、逐题成绩和小型命令行实验。下列训练效果引自作者，未重训模型。

## 范围与证据边界

检索范围包括 ProgramBench 原论文、官方评测器、提交仓库、面向程序重建的环境与训练论文、数据卡和项目报告。检索组合包括 ProgramBench、program reproduction、from scratch、reverse mode、trajectory、test pass rate、environment、RL 和 verifier。另沿论文中的引用查验任务形式与实验设置。优先保留同时公开任务构造方法和 ProgramBench 对照结果的工作。下表给出能直接回到的实验或数据位置。

这份笔记关心三个问题。一条记录代表一个仓库、一次尝试，还是一段上下文？评分器能否把两种实现分开？更换数据或奖励后，哪些指标真的变了？泛用修复任务与竞赛题的训练经验不直接作为整程序重建的效果证据。单独的企业实验保留原始协议。公开提交只有结果时，不能倒推出厂商的训练数据或每次失败的原因。

## Taxonomy 与技术脉络

| 训练任务 | 能看到的材料 | 监督或奖励 | 与 ProgramBench 的差别 |
|---|---|---|---|
| 按规格重建，如 ProgramGen forward | 整理后的说明与接口 | 仓库原有测试，按任务规则验收 | 不用自己探测原程序 |
| 查询原程序再重建，如 MindForge、ProgramGym、ProgramGen reverse | 文档、可运行实例、工具返回 | 教师采样后监督微调。筛选方式各异 | 最接近解题界面，但仓库集合与运行时不同 |
| 黑盒重建的在线 RL，如 ProgramLab | 同样可以试运行原程序 | 当前策略采样，提交后按通过比例给分 | 训练和评测的工具、时限需分开写 |
| 恢复被移走的核心实现，如 CodeMidas | 任务说明、残留接口和脚手架 | 合成测试给二值结果 | 训练时保留部分项目结构，ProgramBench 只看 Almost 的迁移 |

四种办法可以共用依赖镜像和构建日志。原程序能否被查询、教师答案如何筛选、哪个测试决定最终奖励，分别决定了模型能练习什么。仅用“仓库级训练”概括，容易漏掉这些差别。

## 方法与系统比较

| 工作 | 原始单位及筛选 | 学习与评测 | 同一工作内的结果 |
|---|---|---|---|
| [MindForge v2](https://arxiv.org/pdf/2607.27146v2#page=4) | 1,002 个可用环境中，562 个项目产生 1,001 条完整轨迹。保留显式结束且能构建的记录，按 256K 长度筛后用 973 条 | GLM-5.2 教师，Qwen3.6-27B 微调 8 轮。评测 mini-SWE-agent，512K | 平均通过率 37.98% → 49.51% |
| [ProgramGym v1](https://arxiv.org/pdf/2610.13395v1#page=8) | 1,648 个环境。DeepSeek-V4-Flash-0731 采样，重置上下文形成 64,505 个训练片段 | Qwen3.8-27B 微调 2 轮，262,144 token 打包。评测每题 8 小时 | Claude Code 下平均通过率 34.87% → 42.84%，Almost 3.50% → 1.50%，满分率 0.50% → 0%。Program-Agent 下均分 55.71% → 56.25% |
| [ProgramGen v1](https://arxiv.org/pdf/2612.03336v1#page=23) | 规模实验分方向、按项目大小筛选。主实验另用 DeepSeek-V4.1-Flash-1017，2,585 条，576M token | Qwen3.8-27B，8 轮，OpenHands SDK 1.33，评测 512K、最多 1,000 步、6 小时 | 表 2 主实验平均通过率 48.0% → 61.0%，Almost 4.0% → 10.0%。表 11 规模实验另列于下 |
| [ProgramLab 项目报告](https://programlab.blog/) | 1,261 个环境，以隐藏测试通过比例给分。单 Agent 每题 16 条采样，60 个更新步 | Qwen3.6-35B-A3B 在 Copilot CLI 中训练，2 小时、128K。评测 200 题，2 小时、256K | Claude Code 下作者报告的 pass rate 13.7% → 24.0%。mini-SWE-agent 下增加 4.1 个百分点 |
| [CodeMidas v1](https://arxiv.org/pdf/2609.22068v1#page=7) | 3,185 个代码库构造 5,545 题，23 种语言。先做一致性、泄漏与试答审查 | MiMo-V2.5，GRPO，每题 32 次采样，二值奖励。附录 A 列出最大 500 轮、最大策略滞后 8 | ProgramBench 的 Almost 4.5% → 21.5%。未将它换算为平均通过率 |

[ProgramGen 表 11](https://arxiv.org/pdf/2612.03336v1#page=23) 的规模实验用 DeepSeek-V4.1-Flash 采样。把语料 token、轨迹和分数并列，可以看清哪两行的预算相近。

| 正向条数 | 反向条数 | 语料 token | 平均通过率 | Almost |
|---:|---:|---:|---:|---:|
| 0 | 0 | — | 48.0% | 4.0% |
| 500 | 0 | 72M | 45.5% | 1.5% |
| 250 | 250 | 98M | 52.8% | 4.5% |
| 0 | 500 | 126M | 61.7% | 5.5% |
| 1,000 | 0 | 145M | 55.0% | 0.5% |
| 500 | 500 | 197M | 60.6% | 7.5% |
| 0 | 1,000 | 250M | 61.6% | 6.5% |
| 1,000 | 1,000 | 395M | 59.8% | 5.5% |
| 0 | 2,000 | 503M | 63.1% | 7.0% |
| 1,400 | 1,400 | 551M | 60.4% | 7.0% |

语料规模按表中原值，未乘训练轮次。不同模式在语言、题材、长度和测试来源上都有差别。正向 1,000 条与反向 500 条相差 19M token，不能称为严格等算力消融。换到 NL2Repo-Bench，同一对配置的 Pass 分别为 42.6% 与 38.6%，排序相反。只按 ProgramBench 选数据，会错过另一类能力。

## 数据集、Benchmark 与评测协议

[官方评测器](https://github.com/facebookresearch/ProgramBench/tree/895f65916bc5ba34a915d36da321fde0301125ad)决定每道题的计分用例。[编榜脚本](https://github.com/ProgramBench/submissions/blob/d2f842e554f6575b9793a81eb27f4e7cc19ca279/scripts/compile_leaderboard.py#L56-L89)再对 200 个程序汇总。本文用 PR 表示单题通过率，用 RPR 表示逐题等权均值，用 Almost 表示达到 95% 的题目占比，用 Resolved 表示全部通过的题目占比。论文也有 Avg. 或 Tests Passed 的写法。训练数据集内部的分数另依各自评分器计算。

### 四份清单的固定版本

| 项目 | 可追溯输入 | 本次纳入 | 复算要点 |
|---|---|---:|---|
| [ProgramGen](https://huggingface.co/datasets/Lego-X/ProgramGen/tree/1256c55599596c8a0e6abda6068c68b5475524ef/tasks) | tasks/index_verified.jsonl | 3,905 | 只取 reverse，明示 repo 字段。任务 ID 末 7 位仅作版本提示 |
| [ProgramGym](https://huggingface.co/datasets/ProgramGym/programgym-1648/tree/f5316a06083461745124f8e12b290b4733356402) | 顶层任务目录中的 task.toml | 1,648 | 目录名取最后一个点之前的部分，首个双连字符还原为斜线 |
| [ProgramLab](https://huggingface.co/datasets/Program-Lab/ProgramLab/tree/c753e0fae3f2cd63c2e420f97caf16457a62fb92) | instances.jsonl | 1,261 | 用 repo 与 commit，23 行实例名后缀和提交字段不能对上，包括 unknown |
| [MindForge](https://huggingface.co/datasets/centre-for-swe/MindForge-27B-Training-Trajectories/tree/110407739408831dd2b093f16e3beb7ad6f54100) | mindforge_instances.jsonl | 562 | 断言每个实例都有一个 coverage 配对标签，剔除该标签，首个双下划线还原为斜线 |

合计 7,376 行，按忽略大小写的 owner/repo 得 7,001 个名称。6,647 个名称出现于一套数据、333 个出现于两套、21 个出现于三套。按名称和七位版本提示组成的键得到 7,247 个组合，后者只适合初查。目录编码和短版本号无法证明内容一致。程序名相同但归属不同的仓库、别名、镜像、fork、移植和依赖拷贝都可能漏掉。

| 名称交集 | ProgramGen | ProgramGym | ProgramLab | MindForge |
|---|---:|---:|---:|---:|
| ProgramGen | 3,905 | 50 | 44 | 15 |
| ProgramGym | 50 | 1,648 | 96 | 38 |
| ProgramLab | 44 | 96 | 1,261 | 153 |
| MindForge | 15 | 38 | 153 | 562 |

逐对交集之和为 396，其中三重交集的 21 个名称各多减了一次。7,376 − 396 + 21 = 7,001。对照随文固定的 200 个 ProgramBench 名称，精确交集为 0。这个检查不覆盖近重复、语义重合、生成轨迹的来源，亦不涉及任何模型的预训练语料。

### 三处版本或统计单位差异

- [ProgramGen 数据卡](https://huggingface.co/datasets/Lego-X/ProgramGen/blob/1256c55599596c8a0e6abda6068c68b5475524ef/README.md)说明公开版撤下了一个正向任务及其轨迹。论文有 6,122 题、2,585 条主实验轨迹。当前卡片为 6,121 题、2,584 条轨迹。两个任务索引的并集也是 6,121 题，其中 5,931 题在 verified 清单里。训练任务索引有 2,572 个任务 ID。按任务 ID 连接后，2,584 个[轨迹条目](https://huggingface.co/datasets/Lego-X/ProgramGen/tree/1256c55599596c8a0e6abda6068c68b5475524ef/trajectories)里有 2,570 个落在训练任务索引内，14 个在两个任务索引中都找不到。索引没匹配上，不能据此推断轨迹内容有误。按轨迹条目的 reward 字段判断，1,295 条反向轨迹中 405 条满分、890 条超过 0.9 但没到 1。这个比例只描述已筛选的公开记录。不能用任一公开数量替换论文生产阶段的反向 8,117 题。
- [ProgramLab 项目页](https://programlab.blog/)写 187,073 条测试。该版 [instances.jsonl](https://huggingface.co/datasets/Program-Lab/ProgramLab/blob/c753e0fae3f2cd63c2e420f97caf16457a62fb92/instances.jsonl) 的 active_tests 求和为 187,070，和数据卡相符。无法从汇总确定这 3 条差异的原因。
- 复验清单里的反向任务有 755 题的 oracle_reward 低于 1，5 题的 empty_reward 大于 0。3,145 题同时满足两个理想值。这里读取发布字段，没有重新启动 3,905 个容器，也不能用它推断论文实验当天的实际运行状况。


## 关键综合结论

1. 训练语料按可执行操作划分会得到不同的配比选择。ProgramGen 的反向语料在接近的 token 规模下更适合 ProgramBench。它同时改变了语言和题材，仍需同仓库、同预算试验来判断收益有多少来自主动探测。
2. 能构建和有好测试是两道独立门槛。ProgramGen 处理 88,000 个反向候选，29,305 个能构建。其后因评分器质量淘汰 17,237 个。再加 3,951 个其他失败，留下 8,117 个。把失败开销摊回去，每个获收环境消耗约 29M 合成 token。该数含输入、缓存输入和输出，不能直接拿来算训练 FLOPs 或服务账单。
3. 训练数据与运行工具的收益有交互。ProgramGym 同一对权重在 Claude Code 下相差 7.97 个百分点，在 Program-Agent 下相差 0.54 个百分点。两数之差是这四次运行的描述统计。没有配对复跑，不能据此判定哪个框架普遍更好。
4. 验证奖励可先看错误实现拿到了多少分。ProgramGen 的 100 个反向样本中，764 次可计分变异有 242 次被检测到。只统计有执行轨迹的 75 个 Go、Rust 任务里被执行代码上的变异，检出率是 77.1%。样本与分母都变了。讲解实验里的 uniq 只用两种规则，能隔离测试输入顺序的影响，但不能估计大项目收益。

## 局限与开放问题

- 每个数据集的任务单位不同，清单统计不能推出有多少可直接混训的环境。接入前仍需检查上游项目及测试许可、镜像可用性、工具协议和本地复验结果。分割训练集与保留集时先按仓库家族聚类，再检查按行为和代码得到的近邻。
- 公开研究里，基座、上下文、并发、价格、时限、缺分处理和 Agent 版本往往不同。只对比同一个实验中的两行。不能把 SFT、预算提示和 RL 的增量相加。
- 分数提高可能来自更少的中断或更稳的构建。应同时报告每题预算、提交率、干净构建率、全体均分、门槛指标与成本分布。单独看成功子集会带来选择偏差。
- 值得复验的是，在固定独立任务数、训练 token 和工具预算后，用特意构造的反例替换同类重复输入，能否改善陌生项目的尾部行为。另可固定所有提交，比较两版评分器对参考、弱对照和变异实现的识别。以上是实验建议。

## Evidence Matrix

| Claim | Evidence type | Source | Locator | Comparability |
|---|---|---|---|---|
| 200 题、探索与验收分离 | 原论文与代码 | [ProgramBench](https://arxiv.org/pdf/2605.03546v1#page=3) · [评测器](https://github.com/facebookresearch/ProgramBench/blob/895f65916bc5ba34a915d36da321fde0301125ad/src/programbench/eval/eval.py#L857-L904) | §2–3、eval.py | 论文基线与后续榜单分开看 |
| 均分与满分的次序不同 | 原始逐题数据复算 | [官网](https://programbench.com/extended/) · [提交清单](https://github.com/ProgramBench/submissions/tree/d2f842e554f6575b9793a81eb27f4e7cc19ca279/submissions) | 榜单 12 月 22 日，GitHub 12 月 28 日 | 不混合两张表，零分原因须另查 |
| 生成成本包含失败项目 | 论文生产记录 | [ProgramGen](https://arxiv.org/pdf/2612.03336v1#page=21) | 表 9–10，附录 A.5 | 每个获收环境，非每条轨迹 |
| 反向题的正负对照与复验 | 论文方法 | [ProgramGen](https://arxiv.org/pdf/2612.03336v1#page=6) | §3.3–3.4 | 单测筛查和整题复验有不同阈值 |
| 反向与正向轨迹的效果 | 论文消融 | [ProgramGen](https://arxiv.org/pdf/2612.03336v1#page=23) | 表 11、附录 A.6–7、A.11 | 同基座同配方，语料长度不同 |
| 屏蔽无效动作后续行为变化 | 论文消融 | [ProgramGen](https://arxiv.org/pdf/2612.03336v1#page=11) | 表 3 | 500 条反向轨迹，其他评测未必受益 |
| 测试能否检出人为错误 | 论文变异实验 | [ProgramGen](https://arxiv.org/pdf/2612.03336v1#page=24) | 表 12 | 全体与已执行路径的分母不同 |
| 断点恢复、构建筛选与训练 | 论文与数据卡 | [MindForge](https://arxiv.org/pdf/2607.27146v2#page=3) · [数据](https://huggingface.co/datasets/centre-for-swe/MindForge-27B-Training-Trajectories) | §2–4、表 3 | 1,001 条为采集量，973 条参与 SFT |
| 可复用的离线构建与分支出题 | 论文方法与代码 | [ProgramGym](https://arxiv.org/pdf/2610.13395v1#page=5) · [仓库](https://github.com/Acm1011/ProgramGym) | §4、附录 B | 30,459 个候选与 1,648 个环境不同 |
| 训练片段与框架影响 | 论文对照 | [ProgramGym](https://arxiv.org/pdf/2610.13395v1#page=8) · [训练](https://arxiv.org/pdf/2610.13395v1#page=36) | 表 2、附录 D.1 | 同框架对比权重，同权重对比框架 |
| 每题 16 条采样与比例奖励 | 作者技术报告与发布清单 | [ProgramLab](https://programlab.blog/) · [仓库](https://github.com/programlab-agent/ProgramLab) | 图 1、5，Agentic RL 与运行配置 | 单 Agent 2 小时实验。未将五人团队混入 |
| 二值训练向 Almost 迁移 | 论文实验 | [CodeMidas](https://arxiv.org/pdf/2609.22068v1#page=5) | §3.3–4.2、图 4、表 A1 | 初始仓库保留脚手架，未报告此处均分增量 |
| 上下文预算提示 | 厂商对照 | [Anthropic](https://www.anthropic.com/document/claude-opus-5-6-sonnet-5-6-system-card#page=230) | §8.10.1，230–231 页 | 过滤后的 166 题，保留参考能过的测试 |
| 7,001 个名称与版本字段 | 本文清单统计 | [Gen](https://huggingface.co/datasets/Lego-X/ProgramGen) · [Gym](https://huggingface.co/datasets/ProgramGym/programgym-1648) · [Lab](https://huggingface.co/datasets/Program-Lab/ProgramLab) · [MindForge](https://huggingface.co/datasets/centre-for-swe/MindForge-27B-Training-Trajectories) | 上文四个固定 SHA，inventory.py | 名称匹配为初筛 |
| 一条记录的消息、调用和返回不同数 | 本文读取发布数据 | [jsonxf 教师轨迹](https://huggingface.co/datasets/Lego-X/ProgramGen/tree/1256c55599596c8a0e6abda6068c68b5475524ef/trajectories/data/reverse/gamache__jsonxf.ab914dc__7zX2RLB/agent) | traces.py，按工具调用 ID 关联 | 一条反向轨迹的最后请求。只读结构和工具观测，没有执行记录中的指令 |
| 改变输入顺序使两种候选的奖励分离 | 本地教学实验 | [uniq 手册](https://pubs.opengroup.org/onlinepubs/9799919799/utilities/uniq.html) | uniq_env.py、uniq_observations.json | 手写候选，未运行模型 |
