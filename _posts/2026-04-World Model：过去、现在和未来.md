---
title: World Model：过去、现在和未来
title_en: World Models: Past, Present, and Future
date: 2026-04-01
category: longform
tags: [世界模型, 强化学习, 视频生成, 具身智能]
excerpt: 机器在行动前能试算哪些未来？从认知地图和 Dyna 讲起，用两条线索比较 Dreamer、V-JEPA、Genie 和 GPT-Ada，再回到真实任务，检验世界模型能帮我们省下多少次试错。
cover: ../assets/covers/world-model.webp
cover_alt: 蓝绿和金色的点阵从离散序列中展开，形成远近交叠的网格山峦。
cover_width: 1774
cover_height: 887
---

<link rel="stylesheet" href="../assets/world-model/reader.css">
<script src="../assets/world-model/choice.js?v=20261231" defer></script>

<p class="wm-edition">修订于 <time datetime="2026-12-31">2026 年 12 月 31 日</time></p>

给迷宫添一堵墙，走惯了老路的人很快就会知道。把一堵墙拆掉，反倒可能很久都没人发现。

Sutton 和 Barto 在《强化学习导论》里讲过一个[捷径迷宫的实验](https://web.stanford.edu/class/psych209/Readings/SuttonBartoIPRLBook2ndEd.pdf#page=218)。智能体从墙的左端绕过去，就能到达终点。走到第 3,000 步，研究者在墙的右端开了一条近路。老路仍然畅通，每走一次，沿途的观察都和记忆吻合。三种算法中，有两种直到实验结束还在绕远。

如果它有一张地图，能在出发前把各种走法都算一遍，情况会好一些吗？这要看地图上那堵墙还在不在。

**世界模型（World Model）是对环境如何随时间变化的一种内部描述。** 当它还能接受动作作为输入，智能体就可以从同一个路口出发，分别推演向左和向右的后果。图上的墙如果一直没人去查，算得再仔细，也只会一遍遍算出原来的路线。

研究棋局、生成视频和训练机器人的人，现在都在谈世界模型。读这些工作时，我会先问两件事。**模型需要预测什么？给定一个动作，谁来推演它的后果？** 前一个问题解释了为什么有的模型需要生成整段视频，有的只需估计胜负。后一个问题能帮我们看清，[GPT-Ada](#gpt-ada-与可执行的世界模型) 参与制作游戏世界时，究竟承担了哪一部分工作。

## 世界模型的由来

### 从认知地图到预测控制

1943 年，Kenneth Craik 在《解释的本质》[第五章](https://www.markhuckvale.com/research/hp/Craik_NOE_Chapter_5.pdf#page=6)里提出，生物如果能在内部建立一个缩小的外部世界，连同自己的可能行动一起表示，就能先在其中尝试几种选择。把行动者自己也放进模型里，这个细节很重要。它让“接下来会发生什么”变成了“我这样做，接下来会发生什么”。

1948 年，Edward Tolman 在[《大鼠和人的认知地图》](https://psychclassics.yorku.ca/Tolman/Maps/maps.htm)中回顾了一组迷宫实验。老鼠学会沿固定路线去取食。实验者堵住原路，换上向四周放射的新通道。老鼠分别试探后，选择最多的是 6 号通道，它指向原先食箱入口附近。只记住“跑到这里向左转”，很难解释为什么第一次遇到一组新路，也会偏向那个方向。

一张地图记住了地点之间的关系。再往前走一步，要让机器能在行动前试算，它还得知道哪些东西会随动作改变。推一下门，门会不会开？如果刚才有人把门锁上了，回答就得依赖那件已经离开视野的事。

在过程控制里，提前试算很早就有实际用途。[Richalet 等人 1978 年的论文](https://doi.org/10.1016/0005-1098%2878%2990001-8)描述了工业装置上的预测控制。比如调一次阀门，设备要过一阵子才充分响应。控制器借助过程模型预估未来的输出，选择一段控制量，先执行开头的一步。新的测量值到了，再把预测窗口往前移。后来机器人论文里常见的模型预测控制（MPC），沿用的正是这种滚动决策方式。

### 从经验中学习环境模型

把问题换成一台刚进入陌生环境的机器人，难处在于它连模型也得自己学。1990 年前后，两项工作给出了很不一样的做法。

在 [Richard Sutton 的 Dyna 架构](https://mlanthology.org/icml/1990/sutton1990icml-integrated/)里，一次真实经历可以用好几遍。比如智能体第一次从路口向右走到终点，既更新了“在这个路口向右走有多好”，也记下了“向右会到哪里、得到多少奖励”。之后它可以从记忆中取出更早的路口，用模型提供下一步和奖励，更新那些路口的价值。这样，远处的好消息有机会在下一次出发之前就传回起点。

几乎同时，[Jürgen Schmidhuber 的技术报告](https://people.idsia.ch/~juergen/FKI-126-90ocr.pdf)让两个循环网络分工。一个学习环境怎样响应动作，另一个学习怎样行动。环境的真实反应未必可微，学出的预测网络却能提供梯度，让控制器知道先前哪一步值得调整。Dyna 让模型提供额外经验，这里的模型还提供了改进动作的方向。

<figure id="wm-shortcut" class="wm">
<div class="wm-panel">
<div class="wm-heading">拆掉一格墙，地图什么时候才会变？</div>
<div class="wm-controls" role="group" hidden aria-label="选择迷宫变化的阶段"><button type="button" data-case="0" aria-pressed="false">原来的墙</button><button type="button" data-case="1" aria-pressed="true">刚开缺口</button><button type="button" data-case="2" aria-pressed="false">探过缺口</button></div>
<div class="wm-pair">
<div class="wm-map wm-ground" data-gap="1">
<div class="wm-map-label"><span>实际最短路线</span><strong><span data-steps>9</span> 步</strong></div>
<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="实际最短路线，从下方起点绕到右上方终点，最短路线 9 步" viewBox="0 0 306 170" width="306" height="170">
<defs><pattern id="wm-cell-ground" width="34" height="34" patternUnits="userSpaceOnUse"><path d="M34 0H0V34" fill="none" stroke="var(--wm-grid)" stroke-width="1.4"/></pattern></defs>
<rect width="306" height="170" fill="var(--wm-paper)"/><rect width="306" height="170" fill="url(#wm-cell-ground)"/>
<rect x="34" y="68" width="238" height="34" fill="var(--wm-wall)" rx="2"/>
<g class="wm-old">
<rect x="271" y="68" width="35" height="34" fill="var(--wm-wall)" rx="2"/>
<path class="wm-route" d="M119 153H17V17H289"/>
<path class="wm-arrow" d="M9 89 17 76 25 89Z"/>
</g>
<g class="wm-new">
<rect class="wm-gap" x="274" y="70" width="30" height="30" rx="2"/>
<path class="wm-route" d="M119 153H289V17"/>
<path class="wm-arrow" d="M281 89 289 76 297 89Z"/>
</g>
<g class="wm-node"><circle cx="119" cy="153" r="13"/><text x="119" y="158">起</text></g><g class="wm-node"><circle cx="289" cy="17" r="13"/><text x="289" y="22">终</text></g>
</svg>
</div>
<div class="wm-map wm-memory" data-gap="0">
<div class="wm-map-label"><span>按记忆规划</span><strong><span data-steps>15</span> 步</strong></div>
<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="按记忆规划，从下方起点绕到右上方终点，最短路线 15 步" viewBox="0 0 306 170" width="306" height="170">
<defs><pattern id="wm-cell-memory" width="34" height="34" patternUnits="userSpaceOnUse"><path d="M34 0H0V34" fill="none" stroke="var(--wm-grid)" stroke-width="1.4"/></pattern></defs>
<rect width="306" height="170" fill="var(--wm-paper)"/><rect width="306" height="170" fill="url(#wm-cell-memory)"/>
<rect x="34" y="68" width="238" height="34" fill="var(--wm-wall)" rx="2"/>
<g class="wm-old">
<rect x="271" y="68" width="35" height="34" fill="var(--wm-wall)" rx="2"/>
<path class="wm-route" d="M119 153H17V17H289"/>
<path class="wm-arrow" d="M9 89 17 76 25 89Z"/>
</g>
<g class="wm-new">
<rect class="wm-gap" x="274" y="70" width="30" height="30" rx="2"/>
<path class="wm-route" d="M119 153H289V17"/>
<path class="wm-arrow" d="M281 89 289 76 297 89Z"/>
</g>
<g class="wm-node"><circle cx="119" cy="153" r="13"/><text x="119" y="158">起</text></g><g class="wm-node"><circle cx="289" cy="17" r="13"/><text x="289" y="22">终</text></g>
</svg>
</div>
</div>
<div class="wm-message" role="status">右端已经能通行。只沿原路走，记忆里的墙就一直是完整的，计划仍要多走 6 步。</div>
</div>
<figcaption><b>图 1</b>　同一个起点和终点，每次只能上下左右走一格。深色横条是墙，虚框是新开的缺口。根据<a href="https://web.stanford.edu/class/psych209/Readings/SuttonBartoIPRLBook2ndEd.pdf#page=218">第二版草稿例 8.3</a>改绘，步数是简化地图上的最短路长度。</figcaption>
</figure>

开头的迷宫揭示了反复利用经验的代价。原路上的每一步都能验证地图的一部分，唯独验证不了那个新开的缺口。Dyna-Q+ 在模拟更新时，给很久没在真实环境里试过的动作加一点额外奖励。它让智能体偶尔愿意付出绕路的代价，去检查一条可能过期的记忆。发现近路的那一步，仍然得在迷宫里走。

### 如何从图像中估计状态

2011 年的 [PILCO](https://icml.cc/2011/papers/323_icmlpaper.pdf) 已经能用少量试验学会控制真实的倒立摆。它用高斯过程学习动力学，向前推演时把预测的不确定性也传下去。这里有一个很强的前提，研究者已经选好了描述系统的状态量，包括小车位置、摆杆角度和相应的速度。

在迷宫里，程序也替我们确定了什么叫“同一个路口”。换成摄像头，向前走一步，几乎所有像素都变了。反过来，同一个球在上升和下落时经过同一高度，单看照片又可能完全一样。研究者得同时解决两个问题。历史里有什么需要记住？记住的东西会怎样随动作改变？

2015 年，[Oh 等人](https://arxiv.org/abs/1507.08750)在 Atari 游戏中用过去的画面和按键预测接下来的画面。2016 年，[Finn 和 Levine](https://arxiv.org/abs/1610.00696)把类似的想法用在机器人推物体上。操作者在图像里点出物体上的一点，再标出它该去的地方。机器人可以试算多种推法，比较那个点在各段预测视频里将移向何处。这时，生成未来画面已经有了一个明确的用途。

2018 年，David Ha 和 Jürgen Schmidhuber 把论文直接命名为 [World Models](https://arxiv.org/abs/1803.10122)。他们把视觉压缩、环境预测和动作选择拆给三个模块。视觉编码器 V 把一帧图像压成向量，记忆模型 M 根据历史与动作预测下一个向量的分布，控制器 C 用当前向量和记忆选动作。要训练一个新控制器，可以让它先在 M 生成的环境里练习。

他们挑了一个很适合检验这种做法的游戏。控制器先在模型中练习躲避火球，然后回到原游戏，看看能活多久。

作者调节模型的采样温度，改变同样的动作可能遇到的情形。温度很低时，怪物几乎不发射火球。在这样一个环境里练出来的高手，换个场地会怎样？

<figure id="wm-transfer" class="wm">
<div class="wm-panel">
<div class="wm-heading">同一个控制器，换个环境能活多久？</div>
<table class="wm-bars" aria-label="Take Cover 不同训练温度下的模拟与原游戏生存时间">
<thead><tr><th scope="col">温度 τ</th><th scope="col">模拟环境</th><th scope="col">原游戏</th></tr></thead>
<tbody>
<tr><th scope="row">0.10</th><td><strong>2,086</strong><small> ± 140</small><i aria-hidden="true"><i style="width:99.3333%"></i></i></td><td><span>193</span><small> ± 58</small><i aria-hidden="true"><i style="width:9.1905%"></i></i></td></tr>
<tr><th scope="row">0.50</th><td><span>2,060</span><small> ± 277</small><i aria-hidden="true"><i style="width:98.0952%"></i></i></td><td><span>196</span><small> ± 50</small><i aria-hidden="true"><i style="width:9.3333%"></i></i></td></tr>
<tr><th scope="row">1.00</th><td><span>1,145</span><small> ± 690</small><i aria-hidden="true"><i style="width:54.5238%"></i></i></td><td><span>868</span><small> ± 511</small><i aria-hidden="true"><i style="width:41.3333%"></i></i></td></tr>
<tr><th scope="row">1.15</th><td><span>918</span><small> ± 546</small><i aria-hidden="true"><i style="width:43.7143%"></i></i></td><td><strong>1,092</strong><small> ± 556</small><i aria-hidden="true"><i style="width:52.0000%"></i></i></td></tr>
<tr><th scope="row">1.30</th><td><span>732</span><small> ± 269</small><i aria-hidden="true"><i style="width:34.8571%"></i></i></td><td><span>753</span><small> ± 139</small><i aria-hidden="true"><i style="width:35.8571%"></i></i></td></tr>
</tbody></table>
<div class="wm-foot">单位为时间步。两列横条都从 0 到 2,100，粗体标出各列最高均值。</div>
</div>
<figcaption><b>图 2</b>　<a href="https://arxiv.org/pdf/1803.10122v4#page=10">World Models 表 2</a>中的 Take Cover 实验。每一行是一个训练温度，同一行是该控制器的两次评测。数字沿用原表，横条只画均值。</figcaption>
</figure>

如果按模拟成绩挑控制器，会选到第一行。它回到原游戏后平均只活了 193 步，随机策略的均值还有 210 步。第四行的控制器在模拟里只能活 918 步，回到原游戏反而平均活了 1,092 步。这里比较的是均值，论文也报告了相当大的单局波动。

这个实验把建模的难处暴露得很彻底。只要某个预测错误能稳定带来高分，策略就有动力一次次走到那里。对普通录像无关紧要的误差，到了需要行动时，可能恰好决定成败。

## 世界模型需要预测什么

对躲避火球的玩家来说，怪物长什么样可以画得粗略一些，怪物会不会发射火球却不能算错。换成一台要穿过门的机器人，门把手上的划痕、门缝的宽度、推开门要花的时间，又该保留哪些？

<figure class="wm" id="wm-routes">
<div class="wm-panel">
<div class="wm-heading">同一扇门，三种预测目标</div>
<table class="wm-routes" aria-label="同一个开门任务的三种预测目标">
<thead><tr><th scope="col">预测目标</th><th scope="col">模型给出什么</th><th scope="col">怎样检验</th></tr></thead>
<tbody>
<tr><th scope="row"><a href="#奖励与价值">任务回报</a><small>MuZero</small></th><td>推、拉、绕行各自的预期收益</td><td>优先试高分的动作，能否更快通过</td></tr>
<tr><th scope="row"><a href="#在特征空间里预测">未来特征</a><small>V-JEPA 2-AC</small></th><td>推门后的状态在特征空间里的位置</td><td>能否区分门开了一条缝和已经够宽</td></tr>
<tr><th scope="row"><a href="#生成未来的画面">可见画面</a><small>DIAMOND</small></th><td>门把手转动、走廊逐渐露出的画面</td><td>换个动作，画面中的门是否跟着变</td></tr>
</tbody></table>
</div>
<figcaption><b>表 1</b>　开门是用来比较预测目标的假想任务。左列列出代表工作。一个模型可以同时学习多个目标。</figcaption>
</figure>

以一个从经验中学习、能按指定动作向前推演的模型为例。用 $o_t$ 表示当前观测，$a_t$ 表示动作，$s_t$ 表示综合了历史的内部状态。模型有两种工作方式。

$$s_t=E(s_{t-1},a_{t-1},o_t)$$

$$\hat s_{t+1}\sim p_\theta(\cdot\mid s_t,a_t)$$

第一行用刚看到的画面修正记忆。第二行描述推演，未来的画面还没到来，模型可以从同一份记忆出发，把不同的 $a_t$ 分别代进去。真正的分歧是怎样给预测打分。

### 奖励与价值

如果目的很明确，可以只要求模型保留影响决策的信息。一盘棋还要下很久，但现在要下哪一步，可以先看几种走法的胜负前景。

2019 年的 [MuZero](https://arxiv.org/abs/1911.08265) 在棋类和 Atari 游戏中学习即时奖励、局面价值和下一步的策略分布，供蒙特卡洛树搜索使用。训练目标里没有要求它画出下一张棋盘图。如果两个局面接下来的好走法、得分和胜负前景都一样，可以把它们的细微差别略去。当然，一旦改了计分规则，原来省掉的差别可能又重要起来。

[PlaNet](https://arxiv.org/abs/1811.04551) 和 [Dreamer](https://arxiv.org/abs/1912.01603) 则同时学习图像重建和奖励预测。在这两个系统里，尝试还原画面有助于学到状态，选动作时主要关心未来能拿多少回报。

以 PlaNet 的循环状态空间模型（RSSM）为例，一部分状态随时间递推，保留历史信息，另一部分是随机变量，用来表达仅凭历史和动作还无法确定的变化。训练时，模型能看着新图像推断状态，也要学会只靠过去去预测它。这两个结果之间的差距就能用作学习信号。

真正站到门前，两个系统的做法分开了。PlaNet 现场采样多段动作，在模型里分别往前推，按预计累计奖励排序。它用高分候选重新估计采样分布，反复筛选后只执行第一步。这就是交叉熵方法（CEM）与滚动规划的组合。

Dreamer 把大量推演提前到了训练阶段。策略在想象轨迹里尝试动作，价值网络估计后续回报，策略借此改进。部署时，已有的策略读入更新后的状态就能给出动作，省去了每一步重新搜索的时间。

### 在特征空间里预测

回报能告诉模型哪些区别值得保留，但一段随手拍下的开门视频，通常既没有任务奖励，也没有电机关节的位置。这是另一条路线的起点。

Yann LeCun 在 2022 年的[自主机器智能设想](https://openreview.net/forum?id=BZ5a1r-kVsf)中讨论了联合嵌入预测架构（JEPA）。[I-JEPA](https://arxiv.org/abs/2301.08243) 给出图像中的一部分，要求预测被遮住区域的特征。[V-JEPA](https://arxiv.org/abs/2404.08471) 把这个任务扩展到视频中的时空区域。目标编码器先把被遮住的内容变成特征，预测器只需在这个空间里对上答案。门后树叶怎样随风摆动，未必值得逐个像素猜出来。

这种方法要先防止一个极端结果。如果编码器把所有画面都映成同一个向量，预测任务会变得非常容易。以 I-JEPA 为例，训练时用上下文编码器参数的指数移动平均更新目标编码器，梯度只沿预测器和上下文分支回传。遮挡区域的大小和上下文的选取同样会影响学到的特征。

用这种表征选择动作，还要补一段训练。遮住视频中的几帧，再利用前后画面补出特征，与只给过去画面、问“如果现在往前推 3 厘米会怎样”有不同的信息条件。[V-JEPA 2](https://arxiv.org/html/2506.09985v1#S3) 先用大规模视频学表征，再用不到 62 小时的 DROID 机器人视频训练动作条件预测器，得到 V-JEPA 2-AC。这个小时数只覆盖后一个阶段。论文把这些视频叫作“无标注”，因为训练不用任务名称、奖励和成败标签。每帧仍有机械臂末端的位置、朝向和夹爪状态，取相邻帧的差就得到了动作。

用这种办法来规划开门动作，可以把门已经打开的照片编码成目标特征。规划器比较几种推法，挑预测表征离目标较近的那一种。新的困难随之出现。一个善于区分“房间”和“走廊”的表征，对把手刚刚滑出夹爪这件事，可能很不敏感。

<details class="wm-note">
<summary>只学下一个词元，模型也能学出一张地图吗？</summary>
<p>先看一个规模较小的世界。<a href="https://arxiv.org/abs/2210.13382">Li 等人</a>用黑白棋的落子序列训练了 Othello-GPT。他们能从网络内部读出棋子分布，干预这份表征还可以改变模型接下来偏好的落子。</p>
<p>能读出状态，离用好状态还有多远？<a href="https://arxiv.org/pdf/2406.03689v1#page=9">Vafa 等人的表 2</a>给了一个直观的检验。用曼哈顿路网的最短路径训练 Transformer，正常行驶时，生成的路线有 99% 合法。如果在每个路口以 10% 的概率把模型的选择换成一个随机的合法方向，并保证还有路可走，整条路线合法的比例就跌到 9%。</p>
<p>用随机游走路线训练的另一个模型，在同一测试中得到 100% 的合法率。两组的模型大小和数据量都不同，不能把差别全归给采样方式。更有说服力的是第一个模型自己那两次成绩。开错一个路口，才知道它还认不认得周围的街道。</p>
</details>

### 生成未来的画面

做决策可以省掉很多细节。如果使用模型的是一个靠眼睛看游戏画面的玩家，或一个已经训练好、只能接收摄像头图像的驾驶系统，世界模型就得把未来重新画出来。哪些细节可以丢，由下一个观察者决定。

[DIAMOND 的图 5](https://arxiv.org/pdf/2405.12399v2#page=8)里有个好例子。在 Atari 的 Asterix 游戏中，橙色的敌人和红色的奖励外形相近。一段对照模型 IRIS 生成的短片里，同一个物体一会儿是敌人，一会儿又变成了奖励。变色的像素很少，玩家的动作却刚好相反。看见敌人要躲，看见奖励要追。DIAMOND 用扩散模型预测下一帧，在这组例子里保住了关键区别。

大规模视频生成把问题拓宽了。OpenAI 在 2024 年的 [Sora 技术报告](https://openai.com/index/video-generation-models-as-world-simulators/)中，把压缩后的视频切成时空块，用扩散 Transformer 学习生成。摄像机移动时，模型有时能保持场景结构，物体短暂被挡住后也能重新出现。报告同样展示了吃过东西却没有留下正确缺口、玻璃破碎不符合预期等情形。外观连续和物体经历了什么变化，可以分开检验。

这里常有人把自回归和扩散画成两条平行的技术路线。其实，**自回归描述生成的顺序，扩散描述生成样本的方法。** 系统完全可以沿时间逐帧往前走，每一帧再去噪几次。DIAMOND 就是这样的例子。

三种目标可以共存。Dreamer 要重建画面，也要估计回报。换个方向看，即便目标完全相同，系统内部的做法也可能大相径庭。

## 谁来推演动作的后果

现在把目标固定下来。玩家推开门，屏幕上要出现一段连续画面。一种系统根据过去的画面和动作预测下一帧。另一种先算门绕轴转过几度，再按这个角度把场景画出来。两种系统都能让玩家看见门后的走廊。区别在于，门的角度是谁算的。

### 从数据中学习动力学

上一章的第二个式子，描述的就是模型从数据中学到的动力学。训练时给它一段历史画面、一个动作，再用实际发生的变化校正预测。推演时可以用预测的结果接着往前算。这里有一个前提，录像得能告诉模型，刚才发生的变化对应哪个动作。

2023 年的 [UniSim](https://arxiv.org/abs/2310.06114) 把多种数据用到了一起。人类操作视频里有丰富的物体和动作，机器人轨迹里则有精确的控制记录。模型既能根据“打开抽屉”这样的指令生成结果，也能接受更细的控制信号。

如果录像里连动作记录都没有，还能从中学到什么？[Genie 的图 2 和图 7](https://arxiv.org/html/2402.15391v1)把训练和交互的区别画得很清楚。训练时，它能同时看前后两帧，从已经发生的变化里推断一个离散的潜在动作。交互时，下一帧还不存在，用户选择一个动作编码，模型据此生成下一帧。这样，没有按键记录的视频也能教会模型一种控制方式。要把某个编码解释成确定的转向角，还需要额外的标定。

这和 V-JEPA 2-AC 恰好形成一个对照。两边都用到了常被称为“无标注”的录像。Genie 要从变化中反推动作，V-JEPA 2-AC 则能从机械臂的状态记录算出动作。数据里有没有这项信息，决定了交互时一个控制量具体指什么。

### 用程序记录和更新状态

玩家走到走廊尽头再回来，刚才推开的那扇门应该还开着。中间隔了几千帧，有没有必要把“门开着”这件事逐帧往后传？

一种办法是把图像连同拍摄位姿一起存下来。World Labs 的 [RTFM](https://worldlabs.ai/blog/rtfm) 在生成新视角时，会从空间记忆里取回附近视角的图像。哪怕已经绕着楼走了两分钟，门口那张旧照片仍可能比上一秒拍到的楼背面更有用。[Atlas](https://worldlabs.ai/blog/atlas) 则把文本、图像、视频和三维信息放在同一空间上下文里，允许用户直接指定相机的位置和方向。

这类方法擅长回答“站到另一边能看到什么”。至于门有没有被后来的人关上，还得知道这两分钟发生了哪些事件。

也可以把门的角度和锁的状态单独存下来。状态一旦明确，接下来的问题就是谁负责更新它。研究者可以指定状态的组织方式，把相互作用留给模型学习，也可以把更新规则直接写成程序。

2020 年的 [图网络模拟器 GNS](https://proceedings.mlr.press/v119/sanchez-gonzalez20a.html) 把流体、刚体或可变形材料表示成粒子，邻近粒子之间用图上的消息传递来计算相互作用。研究者指定了状态怎样组织，具体的动力学依然从数据中学。

[WorldCoder](https://arxiv.org/abs/2402.12275) 让语言模型根据交互经验编写 Python 世界模型，拿它做规划，再用新经验修正程序。

2026 年的 [Code World Model](https://arxiv.org/abs/2608.25927) 把这条思路接到了视频生成上。代码更新物体的位置、关系和事件，轻量渲染器把这些变化画成简化画面，视频模型据此补出外观。这里可以分别检查两件事。门锁变量有没有更新？最终画面有没有忠实反映这个变量？如果程序漏掉了门闩卡住的条件，渲染器就可能忠实地画出一扇本该纹丝不动的门被推开。

### GPT-Ada 与可执行的世界模型

还有一种分工更接近传统游戏开发。模型参与制作场景，玩家开始操作以后，接下来的碰撞和运动主要由现成的物理引擎计算。

2026 年 12 月 21 日，OpenAI 在 [Voyager](https://openai.com/index/voyager/) 计划中公布了 GPT-Ada。它在游戏开发中承担的工作，可以从一只木鸭说起。

在游戏 [Bite Size Town](https://openai.com/index/next-generation-game-development/#asset-creation-scaling-and-physics) 里，玩家可以把木鸭咬碎。做一段木鸭碎裂的视频，只需要安排好这一次碎片怎么飞。做成游戏，开发者事先并不知道玩家会从什么角度咬第一口，第二口又会碰到剩下的哪一块。

GPT-Ada 根据设计参考做出了木鸭的三维模型、16 个大块和 37 个更小的碎片。碎片内侧的木纹、材料和碰撞形状都要事先准备好。开发者和模型一起调整断裂方式，模型把大小碎片按层级组织起来。等玩家真的咬下去，Unreal Engine 的 Chaos 物理系统接手计算破坏过程。按 OpenAI 的记录，木鸭的建模和动画制作花了约 4 小时。团队随后把类似的制作方法用到了另外约 600 个物体上。

<figure id="wm-runtime" class="wm">
<div class="wm-panel">
<div class="wm-heading">玩家按键后，谁来计算后果？</div>
<div class="wm-flow">
<div class="wm-stages"><span>输入</span><span>推演变化</span><span>输出画面</span></div>
<div class="wm-lineup">
<strong>初代 Genie</strong>
<div class="wm-stages"><span>历史画面<br>潜在动作</span><b>神经网络<br>预测新帧词元</b><span>解码器<br>还原画面</span></div>
</div>
<div class="wm-lineup">
<strong>Code World Model</strong>
<div class="wm-stages"><span>当前状态<br>交互意图</span><b>编程智能体<br>用代码更新</b><span>视频模型<br>细化粗画面</span></div>
</div>
<div class="wm-lineup">
<strong>GPT-Ada 与 Unreal Engine</strong>
<div class="wm-stages"><span>预制资产<br>玩家动作</span><b>物理引擎<br>计算碰撞</b><span>游戏引擎<br>渲染碎片</span></div>
</div>
</div>
</div>
<figcaption><b>图 3</b>　按<a href="https://arxiv.org/html/2402.15391v1#S2.F7">初代 Genie 图 7</a>、<a href="https://arxiv.org/pdf/2608.25927v1#page=3">Code World Model 图 2</a>和<a href="https://openai.com/index/next-generation-game-development/#asset-creation-scaling-and-physics">木鸭案例</a>整理。中间一栏是运行时决定变化的环节。第三行里，GPT-Ada 的工作主要发生在玩家按键之前。</figcaption>
</figure>

初代 Genie 要在玩家按键后预测下一帧。Code World Model 用代码更新状态，生成模型负责画出结果。在木鸭这个例子里，GPT-Ada 是环境的建造者。到了运行时，由物理引擎推演碰撞。

**我认为 GPT-Ada 对世界模型最直接的影响，是让制作可反复使用的交互环境变得更便宜。** 给游戏里的每件物品设计内部结构、碎片和碰撞体，原本是很费工的活。把这部分工作交给模型，开发者就可以试更多种交互规则。但写出一个能运转的环境和还原现实中的物理过程，验收办法相差很远。

在 OpenAI 的[红围巾短片](https://openai.com/index/animating-worlds/)里，创作者先指定结局，希望围巾从集市飘到山羊的角上。GPT-Ada 安排作用在围巾上的力，物理模拟器算出布料一路怎样运动。

如果换成一次预测实验，就要先给定一阵实测的风，让系统预报围巾会落在哪里。两种工作都可能用到同一个布料模拟器，检验它们却需要不同的证据。

## 今天的世界模型有多可靠

对于玩家，能按自己的意愿探索一个连贯的世界，本身就有价值。对于要在现实中行动的机器人，世界模型还得经受另外几项检验。把截至 2026 年底的几组结果放在一起看，就能发现同一个模型在不同任务上需要经受怎样的考验。

<figure id="wm-evidence" class="wm">
<div class="wm-panel">
<div class="wm-heading">四种用途，四个待解的问题</div>
<table class="wm-routes" aria-label="四种用途的实验结果与未来研究问题">
<thead><tr><th scope="col">用途</th><th scope="col">实验观察</th><th scope="col">研究问题</th></tr></thead>
<tbody>
<tr><th scope="row"><a href="#交互生成能持续多久">交互生成</a></th><td>Genie 3 展示了数分钟的实时探索</td><td><a href="#长期记忆如何更新">离开再返回，哪些变化应当保留？</a></td></tr>
<tr><th scope="row"><a href="#模拟训练的收益能否迁移">策略训练</a></th><td>Dreamer 4 的铁镐获得率从 16.9% 提高到 29.0%</td><td><a href="#哪些交互数据值得采集">还值得补采哪些动作？</a></td></tr>
<tr><th scope="row"><a href="#预测准确规划为何失败">动作规划</a></th><td>用原模拟器推演 5 步，目标变远后成功率从 92% 降到 41%</td><td><a href="#推演预算如何分配">多试几种动作，还是多算几步？</a></td></tr>
<tr><th scope="row"><a href="#模拟成绩能否代替实测">策略评估</a></th><td>TwinTrial 中，约一半模拟试验与真机的成败相符</td><td><a href="#如何校准大批模拟环境">如何用实测校准模拟器？</a></td></tr>
</tbody></table>
</div>
<figcaption><b>表 2</b>　点选左列可以查看实验和原始出处，右列通向下一章相应的研究方向。</figcaption>
</figure>

### 交互生成能持续多久

2025 年的 [Genie 3](https://deepmind.google/blog/genie-3-a-new-frontier-for-world-models/) 已经展示了从文字描述出发，以 720p、每秒 24 帧实时探索，场景能在几分钟内保持一定连贯性。

2026 年 10 月公布的 [Genie 4](https://deepmind.google/blog/genie-4-a-new-generation-of-world-simulation/) 又把声音、对话和多步事件引入交互。根据 DeepMind 的介绍，Gemini 会观察生成的画面，把用户要求拆成步骤，再检查事件进展。系统能演完一段情节，既可能因为生成器学会了局部变化，也可能因为另一个模型一直在跟踪情节。[模型卡](https://deepmind.google/models/model-cards/genie-4/)仍将长时间探索中的物体恒存、空间精度和复杂物理交互列为局限。

另一种长时间演示来自 [Code World Model 2.0](https://arxiv.org/html/2611.22925v1)。作者展示了 30 分钟的赛车画面。赛车的位置和视角等信息有外部提供的连续引导，论文重点考察渲染器能否长期跟随这些输入，保住车身和场景外观。

两段演示都可以按分钟计时。要检验系统能把一扇开过的门记多久，还得问一句，画面之外有没有别的程序一直在告诉它门开了几度？

### 模拟训练的收益能否迁移

回到前面的[火球实验](#wm-transfer)。既然控制器可能钻模拟器的空子，最值得看的成绩，就是把它送回原环境以后还有多少进步。

[DreamerV3 的 Nature 论文](https://www.nature.com/articles/s41586-025-08744-2)用同一套超参数在 8 个领域、150 多项任务上做了实验。它说明一套学习方法能适应很不同的观测和奖励尺度。每个任务仍要收集自己的经验、训练自己的模型。

[Dreamer 4](https://arxiv.org/abs/2509.24527) 提出了一个更苛刻的问题。假设只能拿到一批过去的操作录像，训练中的智能体没有机会回到游戏里试错，它能靠在模型里练习，超过直接模仿录像的水平吗？

团队用带键鼠操作的 Minecraft 游戏录像训练世界模型。先让策略学着模仿玩家，再让它在模型生成的轨迹里做强化学习。把想象训练前后的策略都放回游戏，比较它们能拿到哪些物品。

<figure class="wm" id="wm-mine">
<div class="wm-panel">
<div class="wm-heading">在想象中继续训练，哪些操作进步最大？</div>
<table class="wm-numeric wm-items" aria-label="Dreamer 4 想象训练前后的物品获得率">
<thead><tr><th scope="col">物品</th><th scope="col">训练前</th><th scope="col">训练后</th><th scope="col">差值</th></tr></thead>
<tbody>
<tr><th scope="row">木镐</th><td>97.3%</td><td>96.6%</td><td>−0.7</td></tr>
<tr><th scope="row">石镐</th><td>89.4%</td><td>90.1%</td><td>+0.7</td></tr>
<tr><th scope="row">铁矿石</th><td>62.9%</td><td>66.7%</td><td>+3.8</td></tr>
<tr><th scope="row">铁锭</th><td>27.8%</td><td>39.5%</td><td>+11.7</td></tr>
<tr><th scope="row">铁镐</th><td>16.9%</td><td>29.0%</td><td>+12.1</td></tr>
<tr><th scope="row">钻石</th><td>0.0%</td><td>0.7%</td><td>+0.7</td></tr>
</tbody></table>
<div class="wm-foot">差值为百分点。每行都按各自的 1,000 局计算，分母不随上一行变化。</div>
</div>
<figcaption><b>表 3</b>　<a href="https://arxiv.org/html/2509.24527v1#S4.SS1">Dreamer 4 第 4.1 节</a>与<a href="https://arxiv.org/pdf/2509.24527v1#page=28">附录表 7</a>，选取 WM+BC 与 Dreamer 4 两列中的六种物品。每局从随机世界、空物品栏开始，时限 60 分钟。训练仅用离线经验，评测在游戏中进行。</figcaption>
</figure>

拿木镐、石镐这两项，光靠模仿就有约九成把握，继续训练改变不大。到冶炼和制作铁制工具，差别就出来了。每 1,000 局里，拿到铁镐的局数从 169 增加到 290。再往后，真正拿到钻石的只有 7 局。世界模型里的练习已经能帮策略走得更远，但这条长任务里仍有许多容易失败的环节。

OpenAI 的[机器人练琴演示](https://openai.com/index/voyager/#robotics-title)里，真实反馈又回到了练习中。研究者听过一遍演奏，给出反馈，模型在模拟器里试几种手的动作，再让机器人回到钢琴上验证。它和 Dyna 有一处相通。一次真实经历可以换来许多次代价更低的练习。

### 预测准确，规划为何失败

假如我们把预测误差彻底消掉，规划是不是就容易了？再看一次迷宫。这次地图完全正确，目标就在墙后。只给两种候选，一种留在原地，另一种先往下走，从墙底绕过去。

<figure class="wm" id="goal-choice">
<div class="wm-panel" data-mode="0">
<div class="wm-heading">地图完全正确，为什么还会走错？</div>
<div class="wm-controls" role="group" hidden aria-label="选择推演步数和终点评分方法"><button type="button" data-case="0" aria-pressed="true">看 2 步</button><button type="button" data-case="1" aria-pressed="false">看 8 步</button><button type="button" data-case="2" aria-pressed="false">2 步，算绕路</button></div>
<div class="wm-detour">
<div class="wm-scene">
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 238 170" width="238" height="170" role="img" aria-label="起点与终点隔着一道墙。从起点向下走两步，再向下走一步就能从墙底绕过。">
<defs><pattern id="wm-cell-turn" width="34" height="34" patternUnits="userSpaceOnUse"><path d="M34 0H0V34" fill="none" stroke="var(--wm-grid)" stroke-width="1.4"/></pattern></defs>
<rect width="238" height="170" fill="var(--wm-paper)"/><rect width="238" height="170" fill="url(#wm-cell-turn)"/>
<rect x="102" width="34" height="136" rx="2" fill="var(--wm-wall)"/>
<path class="wm-guide" d="M85 51V153H153V51"/>
<path class="wm-rest wm-direct" d="M85 119H153V51"/>
<path class="wm-rest wm-around" d="M85 119V153H153V51"/>
<path class="wm-route wm-short" d="M85 51V119"/>
<path class="wm-route wm-full" d="M85 51V153H153V51"/>
<path class="wm-arrow" d="M77 83 85 96 93 83Z"/>
<circle class="wm-endmark" cx="85" cy="119" r="6.5" fill="var(--wm-key)"/>
<g class="wm-node"><circle cx="85" cy="51" r="13"/><text x="85" y="56">起</text></g><g class="wm-node"><circle cx="153" cy="51" r="13"/><text x="153" y="56">终</text></g>
</svg>
<div class="wm-legend"><span>已推演</span><span>计分距离</span></div>
</div>
<div class="wm-rank">
<div data-score>只数横竖相差几格，忽略墙壁。</div>
<div><span>原地等待</span><b data-wait>2 格</b></div>
<div><span>向下绕行</span><b data-walk>4 格</b></div>
<div class="wm-pick">距离更短的方案　<strong data-pick>原地等待</strong></div>
</div>
</div>
<div class="wm-message" role="status">向下走两步，横竖距离之和从 2 增到 4。按这个标准，原地等待反而更好。</div>
</div>
<figcaption><b>图 4</b>　自拟算例。只比较等待与绕行两条路线，按推演结束时离终点的距离计分。前两种设置用横纵距离之和，第三种用考虑墙壁的剩余最短路。真实任务里，这条最短路往往也要估计。</figcaption>
</figure>

只看前两步，绕路的人离目标反而更远。解决办法有两个。可以多往前算几步，直到看见绕路的好处。也可以改变衡量进展的方式，让它知道走到墙底离成功其实更近。后者正是很多规划系统要学习价值函数的原因。

2026 年 9 月的预印本 [The Planning Limits of Latent World Models](https://arxiv.org/html/2609.39235v1#S5) 在 Meta-World 的 16 项控制任务中做了一组对照。规划器每次都只推演 5 步，研究者从同一回合的专家轨迹里取出较近或较远的状态作为阶段目标。作为对照，他们还让规划器直接调用任务原本的模拟器，用物体和机械手的真实位置给候选动作打分。

<figure class="wm" id="wm-scope">
<div class="wm-panel">
<div class="wm-heading">只推演 5 步，阶段目标放多远？</div>
<table class="wm-numeric wm-limits" aria-label="16 个 Meta-World 任务的闭环规划成功率">
<thead><tr><th scope="col">规划所用的模型</th><th scope="col">5 步后</th><th scope="col">20 步后</th></tr></thead>
<tbody>
<tr><th scope="row">学出的模型</th><td>76%</td><td>40%</td></tr>
<tr><th scope="row">原模拟器</th><td>92%</td><td>41%</td></tr>
</tbody></table>
</div>
<figcaption><b>表 4</b>　根据<a href="https://arxiv.org/pdf/2609.39235v1#page=2">原文图 1</a>整理。两列改变的是专家轨迹上阶段目标的远近，推演均为 5 步。第一行用 V-JEPA 2.1 表征及学习到的动力学，第二行直接用模拟器和物体、机械手的状态距离。两行的评分空间也变了，不能把差值全部归因于预测误差。</figcaption>
</figure>

换上原模拟器，近目标的成功率从 76% 提高到 92%。把目标挪远，两套系统却只差 1 个百分点。即使只看原模拟器那一行，成功率也从 92% 跌到 41%。它能准确告诉规划器五步后在哪里。这个位置值不值得经过，距离函数依然可能打错分。

还有个实际限制。实验中的阶段目标来自专家演示，部署时通常只有“把抽屉里的文件取出来”这样一句话。机器得自己判断，先把抽屉拉到多大、手该退到哪里，才算走对了下一步。这又成了一个需要学习的问题。

<details class="wm-note">
<summary>真机实验中，V-JEPA 2-AC 的到达和抓取成功率差多少？</summary>
<p>每个实验室在每种条件下各做十次。到达指定位置合计成功 20/20，单独抓杯子是 13/20，抓盒子是 5/20。论文还记录了相机位置的影响。单张照片里如果看不到机械臂底座，控制坐标轴的方向就可能有歧义。</p>
<figure class="wm wm-inset">
<picture><source media="(max-width:650px)" srcset="../assets/world-model/tasks-mobile.svg" width="360" height="388"><img src="../assets/world-model/tasks.svg" width="800" height="433" alt="V-JEPA 2-AC 的两个实验室到达任务各成功十次，抓杯子分别成功七次和六次，抓盒子分别成功三次和两次。"></picture>
<figcaption>据 <a href="https://arxiv.org/html/2506.09985v1#S4">V-JEPA 2 第 4 节表 2</a>重绘。每行是独立试验，圆点只表示计数。抓放杯子有两张中间目标图和一张最终目标图，单独抓取只给一张目标图。不能把两行当作同一批试验的前后两个环节。</figcaption>
</figure>
</details>

### 模拟成绩能否代替实测

[Waymo 的世界模型](https://waymo.com/blog/2026/02/the-waymo-world-model-a-new-frontier-for-autonomous-driving-simulation/)从 Genie 3 出发，用驾驶数据继续训练，同时生成相机画面和激光雷达观测。对测试团队来说，可以把一段真实路况改出许多变体。比如前车车顶绑着家具，可以让测试车提前减速，或是稍晚一点换道，分别观察两种传感器会收到什么信号。要估计现实中某种事故有多常见，还得另外知道它在真实交通里的发生频率。

用模型训练策略，哪怕模拟不够准确，最后还可以把练好的策略放回原环境验收。要是直接拿模拟成绩给策略排名，问题就变成了排名本身有多可靠。

[WorldArena](https://arxiv.org/abs/2602.08971) 分开评估了画面质量，以及模型在生成训练数据、评估策略和规划动作时的表现。[WorldArena 2.0](https://arxiv.org/pdf/2605.17912v1#page=9) 进一步比较了不同平台上的结果。按任务成功率给模型排名，在 RoboTwin 和 LIBERO 两个模拟平台上得到的名次呈正相关。拿其中任何一个和真机排名比较，相关性都明显减弱。

2026 年 12 月的预印本 [TwinTrial](https://arxiv.org/html/2612.26425v1#S4.SS2) 把比较细化到了单次试验。3 个机器人策略在 7 项任务上共做了 419 次真机试验。闭环模拟从相应试验的初始条件出发，策略看着模型生成的画面继续行动，最后由同一个评判模型看视频判定成败。

直接给评判模型看真机视频，它和人工标注的[一致率是 97.1%](https://arxiv.org/pdf/2612.26425v1#page=6)。改看五个世界模型生成的闭环视频，与真机成败的一致率落在 **47.5% 到 52.3%** 之间。即便重复真机试验，结果也会有波动，同样布置下两次真机试验的一致率为 71.4%。

假设一个模拟器总把成功率低估二十个百分点，它仍然可能把三个策略排得全对。可要拿它判为失败的录像去教机器人纠错，就会把不少原本正确的操作也改掉。**选哪个策略上线，和挑哪段录像纠错，对模拟器有不同的精度要求。**

<details class="wm-note">
<summary>怎样解读 GPT-Ada 的仿真和真机得分？</summary>
<p>在 OpenAI 公布的<a href="https://openai.com/index/voyager/#robotics-title">机器人实验</a>里，GPT-Ada 还有另一个角色。OpenAI 用 AI 搭建与实验室相似的场景，让物理模拟器计算物体如何响应，GPT-Ada 负责操作机器人。团队在仿真和真机上都考察了同一组 50 项任务，包括用钥匙开锁、给传送带上的积木分类。</p>
<figure class="wm" id="wm-ada">
<div class="wm-panel">
<div class="wm-heading">同一组仿真任务，控制软件也会改变成绩</div>
<table class="wm-numeric wm-harness" aria-label="OpenAI 内部机器人仿真评测的两套控制框架得分">
<thead><tr><th scope="col">控制框架</th><th scope="col">GPT-6.3 Astra</th><th scope="col">GPT-Ada</th></tr></thead>
<tbody>
<tr><th scope="row">Open-RUA</th><td>54.1</td><td>69.1</td></tr>
<tr><th scope="row">OpenAI 内部</th><td>62.7</td><td>83.1</td></tr>
</tbody></table>
</div>
<figcaption><b>附表</b>　选自 OpenAI <a href="https://openai.com/index/voyager/#robotics-title">Voyager 机器人章节</a>的 Internal Robotics Benchmark 仿真图，沿用原图分数（Score）。同一行使用相同控制框架。</figcaption>
</figure>
<p>同样用 Open-RUA，GPT-Ada 比 GPT-6.3 Astra 高 15 分。固定 GPT-Ada，换成内部控制框架，又差了 14 分。这两个差值相当接近。只看模型名字，很容易低估控制软件的影响。</p>
<p><a href="https://openai.com/index/voyager/#robotics-title">真机图</a>给出了 GPT-Ada 的三个测量点。生成的 token 数约为 3,090、7,030 和 13,739 时，对应的平均奖励为 0.227、0.560 和 0.785。平均奖励不能直接换算成任务成功率，也无法与表中的仿真分数相减来估计仿真误差。两组实验都在评估机器人控制系统，无法据此判断 GPT-Ada 内部采用了怎样的动力学模型。</p>
</details>

我会优先让世界模型多提供几种候选方案，多创造一些练习机会。要靠模拟结果淘汰一个机器人策略，我还想知道，模拟器在相同起点上和实测结果对照过多少次，最容易错在哪类动作上。

## 未来的研究方向

假如明年的研发预算多了一倍，我会先看已有的系统错在哪里。绕了一圈就把门的状态忘了，和从来没见过门被卡住，看起来都是把门画错了。前者需要改记忆，后者值得补交互数据。下面四个方向，各自对应上一章的一组实验。

### 长期记忆如何更新

我预计长时间交互会更多地把视觉记忆和事件记录分开。模型需要找回一扇门的外观，也需要知道从上一次拍到它以后，有没有人把它锁上。这两条信息保存在同一段视频里，检索时却很可能要回到不同的时刻。

钥匙归谁保管、哪些物体被搬走、哪些道路临时封闭，这些状态都可以单独记录，供模型查询和修正。图像模型可用这些信息生成从当前位置应当看到的东西。至于布料怎么起皱、水怎样溅开，给每个细节手写更新规则就不划算了。

可以用两次往返检验这类系统。两次都先把钥匙放在桌上。第一次直接离开房间，第二次在离开前当着镜头把钥匙拿走。之后都不再有人进门。逐步延长离开房间的时间，再让模型生成回来时的画面。只记住最早的画面会在第二组失败，一味重新生成则可能两组都错。把两组分开计分，才能同时检查记忆和更新。

### 哪些交互数据值得采集

我更愿意把下一笔专门采集动作的预算花在选择有分歧的地方。这样做有个前提，模型能从大量没有动作记录的录像里学到足够多的常规变化。

[Dreamer 4 第 4.3 节](https://arxiv.org/pdf/2509.24527v1#page=14)里有一组容易被忽略的实验。研究者固定了 2,541 小时的 Minecraft 录像，逐步去掉一部分录像的按键和鼠标记录。再给模型 320 帧历史和接下来的动作，看它能否预测对往后 16 帧。

<figure class="wm" id="wm-data">
<div class="wm-panel">
<div class="wm-heading">录像总量相同，动作标注能省多少？</div>
<table class="wm-numeric wm-labels" aria-label="固定视频量时，短期画面质量相对于全标注改善幅度的百分比">
<thead><tr><th scope="col">有动作的录像</th><th scope="col">PSNR</th><th scope="col">SSIM</th></tr></thead>
<tbody>
<tr><th scope="row">10 小时</th><td>53%</td><td>75%</td></tr>
<tr><th scope="row">100 小时</th><td>85%</td><td>100%</td></tr>
</tbody></table>
<div class="wm-foot">把完全不提供动作时的分数定为 0%，全部 2,541 小时都有动作时的分数定为 100%。</div>
</div>
<figcaption><b>表 5</b>　<a href="https://arxiv.org/pdf/2509.24527v1#page=14">Dreamer 4 图 7 及正文</a>中的两种标注量。PSNR 衡量图像的像素误差，SSIM 衡量结构相似性。表中为各自从无标注到全标注的改善幅度占比。100% 表示追平全标注基线，仍可能与真实画面不同。</figcaption>
</figure>

100 小时约占全部录像的 4%，已经带来了大部分短期画质改善。但表中没有任何一列是铁镐或钻石的获得率。我想看到的下一个对照是，逐步去掉动作记录，再把每个阶段练出来的策略都送回游戏。画面开始失真和策略开始退步，可能出现在不同的标注量上。

网上不缺人推门的视频。可人看到“拉”字就会改用拉的，视频里很少出现有人连续朝错误方向使劲的场景。如果摄像机又拍不清门上的字，模型看到的就只剩下“有人拉门，门开了”。光凭这些成功的录像，很难推断同一扇门往反方向推会怎样。

我会把一部分采集预算用来拍那些人通常不会做的选择。同一扇门、同一个起点，让机器人改变施力方向、力度和接触位置。如果几个模型对同一动作的预测相差很大，就优先去试那一次。再把失败后怎样恢复也录下来。现实中很难精确重置的状态，可以先在可重置的环境里筛选，再把少量有争议的情形拿到真实设备上验证。

一个可行的对照实验是固定总采集时长，一组多走访不同房间，另一组少去一些房间，在每个房间多试几种动作。用从未见过的门测试，分别统计首次操作和失败后第二次操作的成功率。第二次操作应当从相同的失败状态出发，这样才能比较两组数据对纠错能力的影响。

### 推演预算如何分配

我预计规划会越来越有选择性。绕墙的例子里，多想六步和改用绕行距离都能选对路。要是训练时已经学会估计余程，运行时就可以少算一些。

世界模型和策略之间的边界正在变。以 [DreamZero](https://arxiv.org/abs/2602.15922) 为例，模型同时学习生成未来视频和机器人动作。这样可以把预测未来的能力直接用于提出动作。另一种分工是让视觉语言动作模型（VLA）先提出几种可行方案，世界模型只负责比较少量候选。再往前一步，高层模型可以提出“先打开抽屉”这样的阶段目标，让低层模型只推演接下来几次接触。

同一个任务里，不同决策值得花的时间也不一样。走过一条空走廊，每一步都搜索几十条轨迹，收益可能很小。到了岔路，选错一次要绕远十分钟，多比较几个未来就很值。到了门前，如果缺少的是锁有没有扣上的信息，继续增加候选数又不如轻推一下。

比较这几种做法时，我最想看一组曲线。横轴是每次决定可以花费的实际时间，纵轴是回到原环境后完成任务的比例。在相同硬件和观测条件下，一组让策略直接给出动作，一组多试几种候选，另一组把每条轨迹往前推得更远。再按熟悉场景和刚发生变化的场景分别统计，便能看出什么时候值得多想一会儿。

### 如何校准大批模拟环境

如果 GPT-Ada 这类模型继续降低环境制作成本，我认为更多工作会落在校准上。假如十种策略从同一个起点各试一千次，建模费用很容易摊薄。更棘手的问题是，这一万次试验会不会一直在重复同一个错误。

抽屉拉不开，究竟是导轨摩擦太大、抽屉里装了重物，还是有东西卡住了？这三个场景从正面看几乎一样，换个力度去拉，结果可能完全不同。

在控制工程里，根据输入和响应来估计模型参数，叫作系统辨识。[Scalable Real2Sim](https://arxiv.org/abs/2503.00370) 把这件事放进了机器人的抓放过程。相机记录物体的形状，关节力矩传感器提供拿起物体时的受力信息，两者一起用来估计几何和惯性参数。比起再拍几张照片，提起物体一次能告诉模型更多关于质量的事。

这样一来，建模和采集可以相互指导。模型从录像生成几种都说得通的场景，模拟器找出哪次试探最能区分它们，再让机器人去做。校准时只用一部分动作，另留一组从没试过的方向和力度，看模型能否预测物体的位移、接触时刻和任务成败。最后还得算一笔账。在同样的真机时间里，借助这批模拟器训练的策略，能比直接在真机上练习多解决多少新问题？

早期的 Dyna 让一次真实经历可以在模型里反复使用。今天，GPT-Ada 已经能参与建造那个供人反复试错的环境。两者相隔三十多年，却留下了同一个难题。什么时候继续在模型里多想几步，什么时候值得回到现实里再看一眼？

回到开头的迷宫。旧地图把左边那条路算得一点都没错。要把[图 1](#wm-shortcut)中的路程从 15 步缩到 9 步，智能体先得做一件在旧地图上看起来毫无收益的事，去墙的右端走一趟。

<p class="wm-credit">文中的游戏和机器人结果来自所引论文及机构发布的原始图表。两处交互迷宫用于说明原理，步数均按图中的地图计算。</p>
