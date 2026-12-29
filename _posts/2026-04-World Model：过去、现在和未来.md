---
title: 世界模型能预测下一帧，就能帮机械臂抓住杯子吗？
date: 2026-04-01
category: longform
tags: [世界模型, 视觉生成]
excerpt: 从 Dreamer、Sora、Genie 到 V-JEPA 2，沿着一只杯子的抓放实验，区分画面预测、动作规划和策略评估。再用一个可交互的反例，检验误差更小的模型是否会选对动作。
cover: ../assets/covers/world-model.webp
cover_alt: 蓝绿和金色的点阵从离散序列中展开，形成远近交叠的网格山峦。
cover_width: 1774
cover_height: 887
---

机械臂已经把夹爪伸到杯口。画面里，杯子、桌面、夹爪的位置都对。下一步该再往左挪一点，还是直接合拢？

这时，一段看上去很像真的抓取视频能帮上多少忙？

[V-JEPA 2 的机器人实验](https://arxiv.org/html/2506.09985v1#S4)里有两个值得放在一起看的数字。模型把夹爪移到目标位置的成功率是 100%，抓起杯子的成功率却只有 65%。把杯子换成盒子，抓取成功率又降到了 25%。相机里只差一点距离，落到任务上，就是夹住杯沿和抓空的区别。

世界模型这个名字，常常同时出现在强化学习、视频生成和机器人论文里。要弄清这些论文究竟做到了哪一步，我会先问三个问题。**模型预测什么？我能指定它推演哪个动作吗？选出来的动作，最后在哪里接受检验？**

## 预测更准的模型，也可能选错动作

先把抓杯子简化成一维定位。夹爪有三种移动幅度，分别叫短移、中移和长移。从同一位置出发，它们实际能到达刻度 2、5 和 8。两个模型各自预测一次。

| 动作 | 实际位置 | 甲的预测 | 乙的预测 |
|---|---:|---:|---:|
| 短移 | 2 | 2 | 0 |
| 中移 | 5 | 7 | 3 |
| 长移 | 8 | 6 | 10 |

甲的三次绝对误差为 0、2、2，平均 1.33。乙每次都差 2。若要选一个模型来预测位置，按平均绝对误差，甲赢了。

现在把杯沿放在刻度 5。控制器挑选预测落点离 5 最近的动作。甲认为长移能到 6，比中移到 7 更好，于是选长移，实际到了 8。乙预测中移能到 3，选了中移，正好碰到杯沿。

<figure id="goal-choice" hidden style="margin:1.6em 0;padding:1.15em;background:#f6f7f6;color:#192f44;border-left:4px solid #0b756e;border-radius:6px;font-size:.94em">
<style>
#goal-choice button{background:white;color:#174840;border:1px solid #7f9d9a;border-radius:5px;min-height:40px;min-width:46px;padding:0 12px;margin:4px 0 4px 6px;font:inherit;cursor:pointer}
#goal-choice button[aria-pressed=true]{background:#0b665e;color:white;border-color:#0b665e}
#goal-choice button:focus-visible{outline:3px solid #a06a1f;outline-offset:2px}
#goal-choice [data-model]{margin:.8em 0 .4em;padding:.65em .9em;background:white;border-radius:6px}
#goal-choice .track{position:relative;margin:26px 22px 17px;height:3px;background:repeating-linear-gradient(to right,#66828e 0 1px,#dce5e9 1px 10%)}
#goal-choice .track span{position:absolute;top:50%;transform:translate(-50%,-50%);box-sizing:border-box}
#goal-choice .goal{height:46px;border-left:2px dashed #b34d2a}
#goal-choice .point{border:1px solid #75909a;width:30px;height:30px;border-radius:50%;background:#f4f7fa;display:grid;place-items:center;line-height:1;font-size:14px}
#goal-choice .selected{background:#0b665e;color:white;z-index:1;border:2px solid white;box-shadow:0 0 0 2px #0b665e}
@media(max-width:540px){
#goal-choice [data-model=a] .track{margin-top:42px;margin-bottom:35px}
#goal-choice [data-model=a] .goal{height:68px}
#goal-choice [data-model=a] .point:nth-child(3){margin-top:-16px}
#goal-choice [data-model=a] .point:nth-child(4){margin-top:16px}
}
#goal-choice output{font-size:.94em;color:#274559}
#goal-choice figcaption{font-weight:600;color:#0b665e}
</style>
<div role="group" aria-label="选择目标位置">目标位置<button type="button" data-goal="2">2</button><button type="button" data-goal="5">5</button><button type="button" data-goal="8">8</button></div>
<div style="font-size:.88em;color:#475c6e">虚线表示目标。圆点表示各动作的预测位置，实心为选中项。</div>
<div data-model="a"><b>甲　平均绝对误差 1.33</b><div class="track" aria-hidden="true"><span class="goal"></span><span class="point">短</span><span class="point">中</span><span class="point">长</span></div><output></output></div>
<div data-model="b"><b>乙　平均绝对误差 2.00</b><div class="track" aria-hidden="true"><span class="goal"></span><span class="point">短</span><span class="point">中</span><span class="point">长</span></div><output></output></div>
<figcaption aria-live="polite"></figcaption>
</figure>

<script defer src="../assets/world-model/choice.js"></script>

把目标换到 2，甲选短移，乙却会选中移。**决定这一步成败的是模型有没有排对候选动作的顺序。** 评估指标还要考虑实际会遇到哪些目标。这里的三组位置是特意构造的反例，和后面的机器人实测分开看。

### 把这个例子换回真实的夹爪

相机只拍到杯子的一侧。夹爪合拢前，我们可能不知道杯壁有多厚、底部是否粘在桌上。两段外观几乎相同的历史，可以对应不同的下一步。一个只会预测最常见后果的模型容易在这里出错。

还有一个数据问题。假如视频中熟练操作者总在对准杯沿后才合拢，模型可能学到“看见合拢，杯子就会升起”。要区分这种相关性和接触本身的作用，需要看到对得不准也合拢、已经对准却没有合拢等不同尝试。换一千种桌布，很难补上这几种动作。

## 世界模型的几条路线在解决什么问题

### 先学一个可以在里面试错的环境

2018 年的 [World Models](https://arxiv.org/abs/1803.10122)把图像压缩成表征，让循环模型学习它随时间怎样变化，再让控制器利用这些信息采取行动。论文中一个大胆的尝试，是让控制器在模型生成的环境里学习，再回到原来的游戏环境测试。如果控制器在想象中得分很高，回到游戏里却频繁失败，就值得检查它是否学会了利用模拟器的错误。

[PlaNet](https://arxiv.org/abs/1811.04551)把预测用于当场决策。给定当前观测，试算多条动作序列，选出预计回报高的方案，只执行前面的一步，然后重新观察。杯子如果比预计滑得更远，下一轮就能从新位置开始规划。

[Dreamer](https://arxiv.org/abs/1912.01603)和 [DreamerV3](https://arxiv.org/abs/2301.04104)把大量试错放在训练策略的过程中。策略在模型想象出的轨迹里学习，部署时可以直接给出动作。两类方案都要预测后果，主要计算开销出现的时间不同。

[MuZero](https://arxiv.org/abs/1911.08265)把问题推得更远。在棋类和 Atari 任务中，它让内部状态支持对奖励、价值以及策略的预测，再用搜索选择动作。只要状态保留了改变决策的信息，系统可以不还原一张完整的未来画面。这条思想后来在机器人规划中也很有用。

### 当预测结果是一段可见的视频

[Sora 的技术报告](https://openai.com/index/video-generation-models-as-world-simulators/)展示了长镜头、物体持续存在等现象，也记录了玻璃破碎和进食后物体状态不正确等失败。拿杯子来说，摄像机绕过桌子以后杯子还在，说明跨视角的一致性有了进展。夹爪碰到杯沿时杯子究竟会不会倾倒，仍要给出具体的作用条件。

[UniSim](https://universal-simulator.github.io/unisim/)同时研究用高层指令和低层控制信号指定接下来的变化。[Genie](https://arxiv.org/abs/2402.15391)从未标动作的视频里学习潜在动作，让用户可以影响接下来的场景。低层控制量、从视频推断的潜在动作和一句“拿起杯子”，给模型的信息精度差别很大。

[Genie 2](https://deepmind.google/blog/genie-2-a-large-scale-foundation-world-model/)展示了用键鼠控制的三维环境。[Genie 3](https://deepmind.google/blog/genie-3-a-new-frontier-for-world-models/)的官方演示进一步报告了 720p、每秒 24 帧和持续数分钟的交互。对虚拟环境，延迟、回到原处能否认出场景、能否稳定响应输入，都直接影响体验。要把它拿来训练机械臂，还得建立输入与实际执行器之间的对应关系。

### 只预测任务需要的表征

[I-JEPA](https://arxiv.org/abs/2301.08243)尝试从图像的一部分预测另一部分的特征。[V-JEPA](https://arxiv.org/abs/2404.08471)把特征预测移到视频上。这让没有动作标签的视频也能用于训练。抓取时还有个问题。哪些对识别一只杯子无关紧要的细节，夹爪靠近杯沿时却必须保留？

[V-JEPA 2 第 3 节](https://arxiv.org/html/2506.09985v1#S3)提供了一条具体路径。先在视频上学习表征，再用约 62 小时的 DROID 机器人交互数据训练带动作条件的预测器，得到 V-JEPA 2-AC。这里的 62 小时指后面这一步。数据里有机器人运动信息，训练不需要人给每一段视频写任务说明。

把几条路线放到同一个系统里，关系会更清楚。

| 组件 | 用杯子做一个检查 | 典型工作 |
|---|---|---|
| 视觉表征 | 光照改变时，能否保留杯沿与夹爪的相对位置 | V-JEPA |
| 动作条件预测器 | 相同画面下，两种位移会得到怎样的状态 | V-JEPA 2-AC、UniSim |
| 策略 | 给定任务和观测，直接提议下一段动作 | [π₀](https://arxiv.org/abs/2410.24164) |
| 交互与评测环境 | 重置场景，执行不同动作，检查最终状态 | [RoboCasa](https://arxiv.org/abs/2406.02523) |

扩散、自回归描述生成过程，像素与表征描述预测对象，是否输入动作又是另一个维度。同一模型可以承担表中的几项职责。只按架构名列一份排行榜，很难看出换掉它会影响系统的哪一步。

## 回到杯子，规划器怎样做决定？

在 [V-JEPA 2 的规划实验](https://arxiv.org/html/2506.09985v1#S4)里，研究者给机器人一张目标图。规划器采样一批候选动作，预测动作执行后的表征，用它和目标图表征之间的距离给候选打分。选出较好的候选后，围绕它们重新采样。执行动作，重新拍照，再算下一步。

这个过程有一个隐含前提。夹爪离杯沿更近时，模型认为的距离也应该变小。论文图 9 固定场景，扫过不同方向的位移，观察预测的代价随动作怎样变化。读一张这样的图，可以检查最低点落在哪里，也可以看几个略有偏差的动作是否会被分到几乎相同的代价。

<figure style="margin:1.5em auto">
<picture>
<source media="(max-width: 650px)" srcset="../assets/world-model/tasks-mobile.svg" width="360" height="388">
<img src="../assets/world-model/tasks.svg" width="800" height="433" alt="V-JEPA 2-AC 两个实验室的到达任务均为 10/10。抓杯为 7/10、6/10，抓盒为 3/10、2/10，抓放杯子均为 8/10。" style="width:100%;margin:0 auto">
</picture>
<figcaption style="font-size:.88em;line-height:1.65;margin-top:.65em">图 1　根据 V-JEPA 2 v1 表 2 重绘。每个实验室、每种任务各做 10 次尝试。点表示成功数量，排列不代表试验顺序。</figcaption>
</figure>

### 为什么抓放杯子有 80%，单独抓取却只有 65%？

两间实验室单独抓杯子分别成功 7 次和 6 次，合计 13/20。抓放杯子则各成功 8 次，合计 16/20。单独读这两行，似乎做完整套动作比做第一步还容易。

回看[实验说明和图 10](https://arxiv.org/html/2506.09985v1#S4)，单独抓取给一张目标图。完整抓放给了**两个中间目标和一个最终目标**。前 4 步追求抓住物体，接下来 10 步把它移到目的地附近，最后 4 步完成放置。各任务还改变了物体位置、起始姿态等条件。

两行来自不同的尝试，目标提示和动作预算也不同。65% 不能充当那 20 次抓放中第一步的通过率。也不能据此说增加中间目标就带来 15 个百分点的提升。要检验中间目标的价值，应在同一批初始状态上只改变是否提供中间图，并固定总动作数。

### 推演一次，要等多久？

[同一篇论文表 3](https://arxiv.org/html/2506.09985v1#S4)在第二间实验室比较两套模型预测控制系统。都使用单张 RTX 4090，规划步长为 1，做 10 轮采样优化。

| 预测器 | 每轮候选数 | 规划一个动作 | 到达 | 抓杯 | 抓盒 |
|---|---:|---:|---:|---:|---:|
| Cosmos 动作条件视频模型 | 80 | 约 4 分钟 | 80% | 0% | 20% |
| V-JEPA 2-AC | 800 | 约 16 秒 | 100% | 60% | 20% |

这里最值得记的是候选数。更便宜的推演给了规划器搜索更多动作的机会。这组配置下，后者每步采样多十倍、耗时约为前者的十五分之一。它比较了两套系统实际能做到什么，若想单独判断哪一个预测器的排序更准，还需要喂给两者相同的候选动作。

两个系统在抓盒子上都只有 20%。论文提到盒子需要足够的夹爪开度，杯子则可能需要一根夹指从杯口内侧抓住杯沿。把物体分开看，能指出接下来要检查哪一个动作维度。每格只有十次尝试，多成功一次就会改变十个百分点。

## 让世界模型当评委，能省掉多少真机测试？

预测模型还有一种用途。把两套机器人策略放进模拟环境各跑一遍，先筛掉表现差的，只把少数候选送上真机。此时“排序正确”和“每次都判对”对使用者的价值完全不同。

2026 年 12 月的预印本 [TwinTrial，第 4.2 节](https://arxiv.org/html/2612.26425v1#S4.SS2)把 3 个策略的 419 次真实试验与模型生成的试验配对。作者从同一次真实试验的初始画面出发，分别做两种检验。

- **开环回放**给模型真实发生的运动，检查它能否重现结果。Ego-100k 对三个策略的总体排序与真机完全一致，但约 46% 的逐次成败判断有误，成功率低估约 43 个百分点。
- **闭环运行**允许策略根据生成的画面继续选择动作。文中五个模型与真实结果的一致率为 47.5% 至 52.3%。重复真实试验之间的一致率也只有 71.4%，说明任务本身就有波动。

一个可能的失败过程是，画面里机械臂准确复现了抬手的动作，杯子却留在桌上。视频看上去很自然，评委判了失败。真实试验中，恰恰是那次短暂的接触把杯子带了起来。

如果用途只是从三套策略中选出一套送测，总体名次有一定参考价值。若要从模拟失败中挖训练样本，误判的那一批会直接改变后续数据。至少应分别保留真机成功却被判失败、真机失败却被判成功的样本，核查两种错误各自集中在哪类接触事件。上面的数字只描述该预印本所测的策略、场景和评审方法。

## 下一批数据，应该多拍些什么？

**第一种是分叉。** 固定同一个初态，记录几种相近但结果不同的动作。让夹爪早合一点、晚合一点，再记录没抓住以后怎样恢复。用同一组候选检查模型能否把成功动作排在前面。若增加分叉只改善画面质量，排序保持原样，就要重新检查动作表示和目标函数。

**第二种是变化了的视角。** [V-JEPA 2 第 4.3 节](https://arxiv.org/html/2506.09985v1#S4.SS3)明确指出，相机看不到机器人底座时，单张画面未必能唯一确定控制坐标轴。实验团队试过不同机位。换相机后保留同一条物理动作，用已知位姿检查模型能否保持方向一致，可以分开诊断几何误差和物体动力学误差。

**第三种是可以回到现实检查的长任务。** 一次推演越长，误差可能逐步累积，候选动作序列也越来越多。可以固定每次决策的总时间，分别改变预测步数、候选数和重新观察的频率。把任务分成接近、接触、持物、放置，记录哪一步最先偏离，再决定是扩展模型、增加搜索，还是补采那一步的失败数据。

回到杯沿前的那一刻。最有用的演示，是从同一张画面出发，让模型先指出向左移动和直接合拢会在哪里产生差别。然后在能重复的环境里把这两个动作分别做一遍。那几毫米的差异，才是这次预测值得交给控制器的理由。

*2026-12-29 修订。更正原版文献与技术分类，撤去无出处的落地时间表。图 1 据论文数据重绘，交互例子是确定性算例。本文没有运行机器人实验。*
