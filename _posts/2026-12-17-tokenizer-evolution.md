---
title: 评测只差一个换行，为什么结果会变？从 Token 粘连看 LLM Tokenizer 的演进
date: 2026-12-17
category: longform
tags: [Tokenizer, Token 粘连, 代码补全, 大模型评测]
excerpt: 把换行从题面移到答案，完整程序一个字节都没变，Qwen3 的评分边界错位却从 1 道增至 164 道。从 HumanEval 的配对实验出发，比较 Qwen、DeepSeek 与 Kimi 的 31 份分词器快照，再看 SuperBPE、BytePiece、BLT 和 H-Net 如何选择边界。
---

评测基座模型时，我遇到过三个让人想把输入逐字打印出来看的现象。

- **MMLU** 这类选择题，`Answer:` 后加不加换行，准确率能差出一截。
- **CrossCodeEval** 这类代码补全，方法名就在另一个文件里，光标停在点号后，模型却接不上了。
- **LongEval** 这类长文本检索，给待匹配的值加上一对 `<>`，命中率也会明显变化。

只改了几个字符，为什么分数就变了？三个例子里，点号最适合解释 **Token 粘连**，换行说明它为什么容易被误判，尖括号则提醒我们这套解释的边界在哪里。

[上一篇文章](https://smallflyingpig.github.io/blog/posts/partial-token-problem.html)从点号讲起。这次先看换行。假设一道选择题的正确答案是 B，评测脚本给模型打分时，用的是 `B` 还是前面带一个空格的 ` B`？

把这两个候选分别接在 `Answer:` 后面，用 Qwen3-8B 和 Qwen3.5-397B-A17B 的分词器跑一遍。下表只展示题面末尾和候选，· 代表空格，↵ 代表换行。

| 题面末尾 | 候选 | Qwen3 | Qwen3.5 |
|---|---|---|---|
| `Answer:` | `B` | `[Answer][:B]` | `[Answer][:B]` |
| `Answer:↵` | `B` | `[Answer][:↵][B]` | `[Answer][:][↵][B]` |
| `Answer:` | `·B` | `[Answer][:][·B]` | `[Answer][:][·B]` |
| `Answer:↵` | `·B` | `[Answer][:↵][·B]` | `[Answer][:][↵][·B]` |

第一行里，冒号和 B 合在一起。加上换行，B 就独立出来了。可 [MMLU 原版脚本](https://github.com/hendrycks/test/blob/4450500f923c49f1fb1dd3d99108a0bd9717b660/evaluate.py#L81-L89) 查的是带空格的候选，对应后两行。这里加不加换行，候选都独占一个 token。即使 Qwen3 把冒号和换行合在一起，它们也都在题面内，没有跨过评分边界。

所以，要解释 MMLU 的分差，得看正确选项和最强干扰项的相对排名有没有翻转。换到代码补全，换行本身就可能是答案的第一个字符。这时，评测脚本里一行清理文本的代码就能挪动评分边界。

```python
prompt = prompt.removesuffix("\n")
```

假如两次评测的模型、题目和采样参数都一样，只有这一行不同，分数还可比吗？

拿 [HumanEval](https://github.com/openai/human-eval) 的 164 道题试一下。原始 prompt 全都以一个换行符结尾。把这个换行从 prompt 移到参考答案开头，拼起来的 Python 程序逐字节不变。Qwen3-8B 却从 **1 道题**出现 Token 粘连，变成了 **164 道**。换成 Qwen3.5-397B-A17B，结果反过来，从 1 道降到 0 道。

这里数的是评分边界发生错位的题目。要看它怎么影响分数，得先看评测脚本究竟把哪几个 token 当成了答案。

## 同一份程序，两种评分起点

HumanEval/0 要求判断一组浮点数中是否存在两个数，差值小于给定阈值。题面最后是 Python 文档字符串的结束引号，参考实现第一行是一个循环。下面把 prompt 与答案的分界写成竖线，↵ 表示一个 LF，· 表示空格。

```text
A   换行在 prompt 里    ····"""↵│····for idx, elem in enumerate(numbers):
B   换行在答案里        ····"""│↵····for idx, elem in enumerate(numbers):
```

在 A 中，模型接下来要写缩进。在 B 中，模型还要先写一个换行。两次给模型的条件已经不同。再看 Qwen3 的编码，问题又多了一层。

![HumanEval 首题的换行与评分起点](../assets/tokenizer-evolution/score.svg)

*图 01　蓝绿色表示已知前缀，橙色表示待评分内容。Qwen3 的一个 token 同时覆盖了 B 中的题面末尾和答案开头。*

假设评测代码先编码全文，再用单独编码的 prompt 长度切掉题面，只给剩下的 token 算 loss。

```python
n = len(encode(prompt))
full_ids = encode(prompt + answer)
scored_ids = full_ids[n:]
```

在 B 中，Qwen3 单独编码题面，末项是 `[·"""]`。编码全文时，末项所在位置变成了 `[·"""↵]`。脚本按 n 切一刀，**答案的第一个换行就被当成题面一起遮掉了**。算后面缩进的概率时，模型已经看到了评测本来要求它预测的换行。

换个写法，先分别编码再拼 ID，换行就能计分。但条件序列末尾变回了 `[·"""]`，模型现在需要独立生成 LF。两种写法能解码成相同的程序，却在给不同的预测路径打分。

这就是本文所说的 [Partial Token Problem](https://arxiv.org/abs/2601.23223)。记编码器为 T，题面为 x，答案为 y。如果 T(x) 与 T(x+y) 的前 |T(x)| 个 ID 不同，字符边界就不能直接当作 token 评分边界。

### “不加换行”到底做了什么

下面四行都用同一套参考实现。错位列按上面的前缀定义统计。最后一列只对拼接后的源码调用 Python 的 `compile`，不执行代码。

| 操作 | Qwen3 错位 | Qwen3.5 错位 | 参考程序语法错误 |
|---|---:|---:|---:|
| A　保留原 prompt 末尾 LF | 1 / 164 | 1 / 164 | 0 / 164 |
| B　把 LF 移到答案开头 | 164 / 164 | 0 / 164 | 0 / 164 |
| C　删掉 LF，原答案不变 | 1 / 164 | 0 / 164 | 160 / 164 |
| D　原 prompt 再追加一个 LF | 1 / 164 | 1 / 164 | 0 / 164 |

B 和 C 给模型的 prompt 完全一样。区别在于评测端认为什么才是正确续写。C 把参考实现的第一条语句直接接到了结束引号后面。少数参考实现自带开头换行，才躲过了这个问题。即使所有 token 都严丝合缝，评测也可能已经把参考程序拼坏了。

D 还有另一层提醒。追加空行后，两个模型的错位总数都没变，但上下文已经多了一个空行。**边界对齐只能排除一种错误，不能保证模型的概率分布不变。**

### 哪些变化真的会反映到成绩上

这次实验没有运行生成模型。下面两项已发表实验分别说明了边界错位和输入格式能对指标产生多大影响。

- [Partial Token Problem，表 3](https://arxiv.org/pdf/2601.23223) 在筛出的 5,223 个代码片段上测试 Qwen3-32B。提示回退到完整 token 边界时，局部续写命中率为 88.48%。停在 token 内部时为 5.05%。这是特定片段的短续写任务，不能把 83.43 个百分点套到 HumanEval 的 pass@1 上。
- [EACL 2026 的 MMEB 实验，表 1](https://aclanthology.org/2026.eacl-short.24.pdf) 保留指令末尾标点，只改变换行。在保留原训练格式、取末位置向量且不加 EOS 的配置下，检索组平均 P@1从带换行的 61.2 降到不带换行的 56.7。这里没有待续写的答案，末位置本身就参与构造向量。评测对换行敏感，也可能来自模型读取表示的方式。

遇到两份成绩对不上，先保留模板渲染后的 `repr(prompt[-80:])` 和 `repr(answer[:80])`。生成式评测要对照原始输出、停止条件、截断后的文本和最终送测的程序。条件似然评测则可以直接检查下面两个条件。

```python
prefix_ok = full_ids[:n] == encode(prompt)
target_ok = decode(scored_ids) == answer
```

这里假设使用同一套普通文本编码，关闭自动添加特殊符号。遇到 Unicode 规范化、对话模板或 FIM，还要在实际模型输入上单独核对控制符和字节范围。两个检查里任一个失败，先把该样本的边界打印出来，再解释 loss 差异。

## 光标挪一个字符，结论也会变

原始 HumanEval 只在每道题的文档字符串之后请求一次补全。编辑器里的请求却可能发生在一行中的任意位置。还是第一题，把光标移进参考实现，停在第一个循环的冒号之后。

<a id="cursor-study"></a>

```python
    for idx, elem in enumerate(numbers):
        for idx2, elem2 in enumerate(numbers):
```

![同一行 Python 在三个光标位置的真实编码](../assets/tokenizer-evolution/cursor.svg)

*图 02　竖线是光标，方括号是 token，· 表示空格，↵ 表示 LF。图中只保留光标附近的片段。*

**刚打完冒号。** Qwen3 已把 `):` 编成 ID 1648。若整段一次编码，原处则是 `):\n`，ID 982。常规自回归解码只能往后追加 ID，没法把已经读过的 1648 改写成 982。它仍能另起一个换行 token 拼出正确文本，但此时模型看到的历史与整段编码不同。Qwen3.5 在两条路径上都先读到 `):`，ID 1590，再由 ID 198 表示换行。这一处错位消失了。

**刚按回车。** 此时 Qwen3 已经收齐 `):\n`，两代前缀都与整段相符。Qwen3.5 仍要为换行多用一个位置。假如编辑器只在回车后请求下一行，上一段观察到的好处就用不上了。

**编辑器补齐八个空格。** 单独编码前缀时，两代都把八个空格放在一个 token 里。整段编码却是七个空格加 `[·for]`，最后一个空格归了下一个关键字。此时要接着生成裸的 `for`，不能再按整段路径生成带空格的 `·for`，否则就多缩进一格。若把光标往左挪一个空格，两代又都对齐了。

### 为什么 693 个行尾都错位，原题却只碰到一次

对每道题只看原始 prompt 的末尾，与在参考实现里逐行模拟光标，抽到的是两种不同的位置。下表用相同的前缀判据统计，分母是符合条件的光标数。各行存在重叠。中间一列保留 Qwen3 词表，只禁止标点在预切分时带上随后的换行。

| 光标位置 | Qwen3 | 只改 Qwen3 正则 | Qwen3.5 |
|---|---:|---:|---:|
| 行末 ASCII 标点后、LF 前 | 693 / 693 | 0 / 693 | 0 / 693 |
| 其中，行末冒号后 | 345 / 345 | 0 / 345 | 0 / 345 |
| 再往左一格，停在 `)` 与 `:` 之间 | 104 / 104 | 103 / 104 | 103 / 104 |
| 有缩进的非空行，行首缩进前 | 0 / 1,033 | 0 / 1,033 | 0 / 1,033 |
| 距缩进结束还差一个空格 | 0 / 1,033 | 0 / 1,033 | 0 / 1,033 |
| 缩进全部输入后 | 1,033 / 1,033 | 1,033 / 1,033 | 1,033 / 1,033 |
| 非空行后紧接空行，两个 LF 之间 | 63 / 63 | 63 / 63 | 63 / 63 |
| **原题 prompt 与参考实现的接缝** | **1 / 164** | **4 / 164** | **1 / 164** |

两代原版分词器唯一错位的都是 HumanEval/81。题面最后已有一个 LF，参考实现又以 LF 开头。整段编码会把两个换行放进同一项。类似现象也出现在 [Hugging Face TRL 的 Qwen3.5 讨论](https://github.com/huggingface/trl/issues/5213)中，那里触发问题的是聊天模板里的连续换行。

对照组只去掉标点预切分分支末尾的 `[\r\n]*`。这足以消除 693 处行尾错位，整批编码也从 30,863 增至 32,807 个 token，接近 Qwen3.5 的 32,828 个。两种做法在原题接缝上却有差异。对照组额外遇到的三题都从空格加换行开始，改变标点分支也会改变后续空白能组合的范围。用这条正则可以检验机制，不能据此反推官方训练流程。

**693 个位置的错位消失，不等于 693 次补全从错变对。** 这里测的是普通文本的左前缀兼容性，没有运行模型，也没有测带 FIM 模板的 pass@1。要估计某个编辑器的净收益，还缺它实际发起请求时的光标分布，以及按位置分组的补全接受率、生成延迟和上下文消耗。

### 变量名里的边界会往回走

用 [DeepSeek-V4.1-Flash 的 tokenizer](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash/blob/314113f8a7dadb388215396ba5fbee2c610a04d6/tokenizer.json) 逐字符输入 `return user_identifier`，每敲一个字符，就将到目前为止的整段输入重新编码一次。

![逐字符输入的实测结果。省去始终相同的 return 和带前导空格的 user，只画发生变化的后缀。](../assets/tokenizer-evolution/fig-2.svg)

*图 03　逐字符输入的实测结果。省去始终相同的 return 和带前导空格的 user，只画发生变化的后缀。*

输入 i 后，原来独立的下划线并入 `_i`。敲到 e，下划线又独立了。多敲一个 n，它重新并入 `_id`。再敲一个 t，它又被拆出来。整个过程中光标一直向右走，左边的边界却来回变了好几次。

在这 22 个非空前缀里，只有第 6、11、12、22 个位置的编码恰好是最终 token 序列的前缀。这对应四个完整 token 的末端。即便一个补全系统记住了上一次编码结果，也不能永远只编码新敲进去的字符。

在 [Partial Token Problem](https://arxiv.org/abs/2601.23223) 讨论的这类情形中，训练时模型可能在 `_` 后见过许多次完整的 `identifier`，现在却要在 `_i` 后继续写 `dentifier`。一种修补办法是回退末尾几个 token。后文用结束引号演示回退后如何保留用户输入。

## 为什么分词器会把光标两边合起来

从编辑器里看，冒号、换行、缩进各有用途。从一份静态训练文件里看，它们常常相邻出现，用一个 ID 就能省下几个预测位置。早期分词研究要解决的是如何用有限的词典写下任意文本，用户会在哪个字符后停下来，并没有写进这个目标。

![Tokenizer 研究的三条时间线](../assets/tokenizer-evolution/fig-history.svg)

*图 04　按问题重排的研究史。横向表示发表先后，同列大致对应一个时期。不同路线一直并行发展。*

假设一份语料里反复出现 *play、played、player、players*。把每个词形都记下来，正文很好写，词典却越来越厚。把所有词都拆成字母，词典倒是薄了，每次又得把 *play* 拼一遍。如果要为词典和正文一起付费，记下 *play*、*ed*、*er* 和 *s* 就有了吸引力。

这条思路比今天的神经语言模型古老得多。[Creutz 和 Lagus 在 2002 年的工作](https://aclanthology.org/W02-0603/)研究无监督发现词素，后来发展出 Morfessor 一系方法。它关心分出的单位能否解释语言中的构词规律。另一条线上的 [Gage（1994）](https://jacobfilipp.com/DrDobbs/articles/CUJ/1994/9402/gage/gage.htm) 对词素没有要求，只要相邻符号经常一同出现，替换后能省空间就行。两条线偶尔会得到相同的结果，比如 *play*。换成网址里的 *https://*，它们追求的目标就分开了。

### 语音搜索与机器翻译

日语和韩语语音搜索需要从连续语音中恢复文字，搜索词又经常含有人名、地名和新造词。固定单词词典很快会遇到新词。Schuster 和 Nakajima 的 [Japanese and Korean Voice Search（2012）](https://research.google/pubs/japanese-and-korean-voice-search/) 让一套规模有限的 wordpiece 反复组合，给开放词汇提供了一种实用解法。2016 年的 [GNMT](https://arxiv.org/abs/1609.08144) 把这种做法带到大规模翻译中，同年另一个团队把 BPE 带进机器翻译。后来两者常被一起叫作 subword，这个统称掩盖了它们在学习和编码时的差别。

另一些研究者问，真的有必要替换整套词级模型吗？[Kim 等人（2015）](https://arxiv.org/abs/1508.06615) 用字符卷积构造词向量，语言模型仍按词推进。[Luong 和 Manning（2016）](https://aclanthology.org/P16-1100/) 让词级翻译模型在遇到稀有词时调用字符模型。把常用词一次处理，遇到难拼的名字再逐字展开，这个想法后来在字节模型里又出现了。

### WordPiece 的最长匹配

以 [BERT 原版编码器](https://github.com/google-research/bert/blob/master/tokenization.py) 为例。它先经过 BasicTokenizer，再对每个候选词做最长匹配。词表里的 `##` 标明该片段可以接在词中。它既不表示原文里的两个井号，也不保证后面的片段是语言学上的词缀。原始 WordPiece 的词表学习、BERT 已有词表的推理算法、后来库里重新实现的训练器，是三个常被混写的问题。

考虑一个最小反例。词首有 `ab` 和 `a`，词中只有 `##bc`，没有 `##c`。遇到 `abc`，最长匹配先吃掉 `ab`，剩下的 c 无法匹配，经典 BERT 实现会把整个候选词交给 `[UNK]`。虽然 `a | ##bc` 明明能拼出来，它也不会回头重选。后来的 [Fast WordPiece](https://arxiv.org/abs/2012.15524) 利用前缀树和失配跳转，把这套确定的切分做得更快。保持输出不变而优化速度，同改造切分准则是两种贡献。

### 合并的历史

1994 年，[Philip Gage](https://jacobfilipp.com/DrDobbs/articles/CUJ/1994/9402/gage/gage.htm) 给出过一种数据压缩办法，把最常见的一对相邻字节换成一个新符号。2016 年，[Sennrich 等人](https://aclanthology.org/P16-1162/) 把这个想法用到机器翻译，先把单词拆成字符，再反复合并最常见的相邻片段。这就是后来语言模型里随处可见的 BPE。

看一份只有两个词的微型语料。忽略词尾标记，`low` 出现 5 次，`lower` 出现 2 次。假定并列时先合并 `l o`。

```text
初始       l o w  × 5       l o w e r  × 2
第 1 轮   lo w   × 5       lo w e r   × 2    l + o  出现 7 次
第 2 轮   low    × 5       low e r    × 2   lo + w  出现 7 次
第 3 轮   low    × 5       low er     × 2    e + r  出现 2 次
```

上例最后一轮也有并列。假如选的是 `low + e`，便会得到 `lowe | r`。后面再学多少次，两条路径都已经有了不同的合并历史。

训练结束后，常规 BPE 编码器按学到的合并优先级处理新文本。这个历史顺序很重要。假设有 `ab`、`bc`、`bcd`，其中 `ab` 优先于 `bc`，而 `bcd` 需要先形成 `bc`。输入 `abcd` 时，先合并 `ab` 就可能得到 `ab | c | d`，虽然词表里存在更短的路径 `a | bcd`。这解释了为什么读取词表清单仍不足以复现分词。

与此同时还有另一条思路。经典 [WordPiece](https://github.com/google-research/bert/blob/master/tokenization.py) 编码时从左往右找最长匹配。[Kudo 在 2018 年提出的 Unigram](https://aclanthology.org/P18-1007/) 则把每个片段赋予一个概率，允许我们在看完整段文本之后再选路径。后面讲 BytePiece 时会用到它。常与这些算法一起出现的 [SentencePiece](https://aclanthology.org/D18-2012/) 是个工具，能训练 BPE 和 Unigram。单看空格前的 `▁` 并不能判定用了哪一种。

### 空格本身也是数据

SentencePiece 还有个比“支持两种算法”更重要的想法。早期翻译管线常先用外部工具把原文切成词，再在每个词里学习子词。换成中文或日语，第一步已经需要另一套分词规则。[Kudo 和 Richardson（2018）](https://aclanthology.org/D18-2012/) 让训练器直接接收句子，并把空格显式写成 ▁。这样，解码时知道哪里原来有空格，不必见到两个词就机械地插一个空格。

这里的“原文”仍受规范化配置影响。对普通翻译，合并一串多余空格往往无妨。对 Python，四个空格和八个空格可能决定一行属于哪个代码块。把 SentencePiece 当作一个算法名，就容易漏掉决定这件事的选项。开篇的换行则保留了原始字节，改变的是它和谁共用一个 ID。

### 哪些相邻片段连竞争的机会都没有

[GPT-2 的编码器](https://github.com/openai/gpt-2/blob/master/src/encoder.py) 里有一段相当重要的正则表达式，写在 BPE 之前。读懂它，才知道为什么有些文本无论多高频，都成不了一个 token。

GPT-2 采用字节作为基础单位。A 占一个字节，中占三个，😀 占四个。只要保留 256 种字节，遇到从未见过的字符也有办法拼出来。但在实际编码时，正则先把普通文本切成小段，合并只能在段内进行。比如 `by the way` 会先分成 `by`、` the`、` way`。即使把整句话再重复一亿次，训练器也看不到跨过这两条界线的候选。

## 31 份模型快照里，哪些边界变了

回到开头的换行。要查明变化出在哪一层，可以先检查正则是否允许两个字符相遇，再查词表里有没有这个组合，最后用真实输入验证它是否真的被选中。下面三家模型还有一个容易混淆的变量：用于包围正文的控制符。

![三家模型版本和词表变化](../assets/tokenizer-evolution/branches.svg)

*图 05　版本按基础词表与本次计数分组。DeepSeek 的 Coder 和 LLM 是早期并行分支。数字列给出粒度上限，实际边界还受词表约束。*

下表每列输入完全相同，数的是原始文本 token 总量。用同一批输入测两件事：源码占多少上下文，数学解答需要多少次子词预测。没有加载模型权重，也没有计算答题正确率。

| 代表版本 | Python | C | HumanEval | GSM8K 解答 | MATH 题面 | MATH 解答 |
|---|---:|---:|---:|---:|---:|---:|
| Qwen 1–3 | 79,439 | 33,119 | 30,863 | 163,760 | 35,470 | 109,641 |
| Qwen 3.5–4 | 85,373 | 36,479 | 32,828 | 166,381 | 36,152 | 111,289 |
| DeepSeek Coder | 99,359 | 43,629 | 36,178 | 169,415 | 38,182 | 116,032 |
| DeepSeek 100K | 93,841 | 41,416 | 35,256 | 166,885 | 35,946 | 108,823 |
| DeepSeek V3–4.1 | 81,344 | 36,141 | 30,815 | 135,701 | 33,573 | 100,325 |
| Kimi K2–3.1 | 78,235 | 33,241 | 30,566 | 135,390 | 33,787 | 101,742 |

代码取 CPython 3.13.0 的 [ast.py](https://github.com/python/cpython/blob/v3.13.0/Lib/ast.py)、[_pydecimal.py](https://github.com/python/cpython/blob/v3.13.0/Lib/_pydecimal.py)、[正则解析器](https://github.com/python/cpython/blob/v3.13.0/Lib/re/_parser.py) 和 [listobject.c](https://github.com/python/cpython/blob/v3.13.0/Objects/listobject.c)，每个文件单独编码。[HumanEval](https://github.com/openai/human-eval) 逐题拼接 prompt 与 canonical_solution。[GSM8K](https://github.com/openai/grade-school-math) 取测试集 1,319 条原始 answer，保留计算标注和最终答案。[MATH-500](https://huggingface.co/datasets/HuggingFaceH4/MATH-500) 的 500 个 problem 和 500 个 solution 分开编码。所有输入都不加聊天模板、BOS 或 EOS。

### Qwen 的行尾标点

[Qwen3-8B](https://huggingface.co/Qwen/Qwen3-8B/blob/b968826d9c46dd6066d109eabc6255188de91218/tokenizer.json) 的基础词表中，有 1,924 项同时包含 LF 和至少一个 ASCII 标点。[Qwen3.5-397B-A17B](https://huggingface.co/Qwen/Qwen3.5-397B-A17B/blob/8472618112abcbd45acbcdc58436aff4233c23f7/tokenizer.json) 中为 0。这个统计包含重复标点和多个换行等变体。两代预切分正则都保留了标点分支末尾的 `[\r\n]*`。变的是可供 BPE 选择的组合，单独的双换行 `\n\n` 仍是两代共有的 ID 271。仅凭成品文件，无法区分训练词表时限制了候选，还是后处理时删掉了它们。

Qwen 团队在 [2026 年 2 月 16 日的发布文](https://qwen.ai/blog?id=qwen3.5)中把词表从约 15 万扩到 25 万与多语言效率联系起来，报告多数语言的编解码效率提升约 10%～60%。[模型卡](https://huggingface.co/Qwen/Qwen3.5-397B-A17B)也提到语言和方言覆盖数从 119 增至 201。**没有查到团队对行尾标点这一项的动机说明。** 把它解释成专为 IDE 补全或 FIM 做的优化，目前缺少一手证据。

Qwen-7B 以 tiktoken 发布。Qwen1.5、2、2.5、2.5-Coder、2.5-Math、3 和 3-Coder 的代表快照都保留了 151,643 项基础映射。这八份编码器在上表六列输入上连 ID 序列都一致。仅看 Coder 或 Math 这个后缀，猜不出它有没有专用词表。

Qwen3.5 把基础词表扩到 248,044 项，还把组合标记纳入字母正则。Qwen3.6、3.8 沿用了这套基础映射。到 [Qwen4](https://huggingface.co/Qwen/Qwen4-35B-A3B/blob/main/README-tokenizer.md)，官方又提供了原生 tiktoken 实现和独立的聊天编码协议。这里按原生普通文本路径编码，四份快照在六列上的 ID 序列仍相同。

有个很小的反例能说明这项结论的范围。把 é 写成字母 e 和组合重音 U+0301。Qwen3.8 的 NFC 规范化得到一个 ID 933。[Qwen4 的直接编码路径](https://huggingface.co/Qwen/Qwen4-35B-A3B/blob/main/tokenization_qwen4.py)则得到 68 和 52033。文件名、字符串常量、源码补丁需要逐字节还原时，这个区别比词表大小更有用。

#### 边界更稳定，要多付多少个 token

用 · 表示空格，↵ 表示换行。

```text
    if x != None:
        return {"id": user_id}

Qwen3    [···][·if][·x][·!=][·None][:↵]
         [·······][·return][·{"][id][":][·user][_id][}↵]

Qwen3.6  [···][·if][·x][·!=][·None][:][↵]
         [·······][·return][·{"][id][":][·user][_id][}][↵]
```

一共多了两个位置，恰好每行多一个。查词表，换行的可见字节映射符号是 Ċ。Qwen3 里 `:Ċ` 和 `}Ċ` 的 ID 分别为 510 与 532，Qwen3.6 里都没有。两代正则都允许标点和末尾换行进入同一个预切分片段，但词表给出的选择不同。

上表的 HumanEval 一列里，Qwen3.6 比 Qwen3 多用 1,965 个 token。逐题看，164 道题全部变长。把每一个 LF 单独编码，Qwen3.6 反而少用了 10 个。这里隔离的是全文所有 LF，和开篇只移动题面最后一个 LF 的实验不同。

![三个代码子集隔离换行的对照](../assets/tokenizer-evolution/lf.svg)

三份 Python 合计多出 5,934 个 token。单独编码每个 LF 之后，Qwen3 需要 86,678 个，Qwen3.6 需要 86,633 个。C 和 HumanEval 同样接近持平。这里改变的是允许合并的边界，保留了缩进、空行和全部换行符。它不能区分所有跨行组合的独立贡献，但足以定位这几份代码上长度差异的主要来源。

数学文本中，Qwen3 和 Qwen3.6对小数、科学计数法和分数的切法相当稳定。两者都把 3.14159265 切成 10 项、1.23e-10 切成 8 项。MATH-500 的解答却有 228 条变长、264 条不变、8 条缩短，合计增加 1.50%。两代本来就都逐位切数字，不能把这 1.50% 算给数字规则。

### DeepSeek 的数字与 LaTeX 命令

换行之后，另一个常被评测脚本改动的字符是数字之间的分隔符。以分数为例，分子、分母能省几个位置，既取决于数字怎样分组，也取决于反斜杠能否连上命令名。

![代码和数学的真实分词边界](../assets/tokenizer-evolution/cases.svg)

*图 07　观察反斜杠归谁、花括号有没有连上字母、行末换行是否独立。*

最早的 DeepSeek-Coder-6.7B 使用 32K 基础词表，DeepSeek-LLM、DeepSeek-Math、V2、Coder-V2 的样本使用 100K。以 `getUserID(x)` 为例，早期 Coder 读成 `get | User | ID | ( | x | )`，V2 把前两个片段合成 `getUser`。V3 又拆回 `get | User`，却把左括号和 x 合成了 `(x`。V2 和 V3 都用五个 token，光看长度会漏掉这次变化。

从 V3 到 R1、V3.2、V4-Pro、V4.1-Flash 的 1017 和 1214 快照，基础 BPE 模型字段和预切分规则一致。相应的普通文本计数可以合并到一行。早期 100K 组却有个例外。DeepSeek-LLM 和 V2 在 GSM8K 上总数相同，ID 序列却不同。测试集第 79 条里的 `18 ÷ 3`，LLM 把空格和除号分开，V2 把空格和除号的第一个 UTF-8 字节放在一起。单独解码半个符号会显示替换字符，拼回字节才看得清差异。

#### 只换一条正则

[DeepSeek V3 的第一条规则](https://huggingface.co/deepseek-ai/DeepSeek-V3/blob/main/tokenizer.json) 把连续数字从左往右分为最多三位一组。做一次局部替换，保留它的 128K 词表、合并顺序和其余正则，只将 `\p{N}{1,3}` 改成 `\p{N}`。这是人为构造的 V3 对照，其他字段没有变化。

![固定 V3 词表，只改数字正则](../assets/tokenizer-evolution/number.svg)

GSM8K 解答从 166,885 降到 135,701，少了 31,184 个。V3 换回逐位数字后变为 163,802，回升 28,101 个，约占净差的 **90.1%**。1,319 道题中有 1,312 道缩短，其余 7 道持平。GSM8K 的 `<<...>>` 标注经常在正文之外再写一遍计算式，因此这个比例不能直接外推到普通数学叙述。

MATH-500 解答从 108,823 降到 100,325。逐位对照回升到 105,122，约占净差的 **56.4%**。逐题看，443 道变短，21 道持平，36 道变长。整数以外的部分恰好值得细看。

#### 数学不只有数字

把 `\frac{12345}{6789}` 交给 V2，反斜杠和 frac 分开，九个数字各占一个位置，共 14 项。V3 把 `\frac` 合成一项，分子分母各占两项，全式只剩 8 项。六项差额里，五项来自数字，一项来自命令名。

再看没有多位数的 `\sqrt{x^2+1}`。V2 用 9 项，V3 用 7 项。前者多出来的两项，分别来自 `\ | sqrt` 和 `{ | x`。V3 的一条预切分分支允许 ASCII 标点接英文字母，词表里又正好有这两个组合。这里数字规则没有贡献。

三位一组也有方向问题。`12345 + 6789` 会得到 `123 | 45` 和 `678 | 9`，两个末组分别有两位和一位。按千位右对齐则是 `12 | 345` 和 `6 | 789`。前者省位置，后者方便对齐进位。[Tokenization Counts](https://arxiv.org/abs/2402.14903) 用千位分隔符研究过这种差别，输入格式也随之变化。上面的正则实验只测长度，没有运行算术推理。

### Kimi：普通文本不动，协议在变

Kimi 的原生分词器由两份文件共同定义。[tiktoken.model](https://huggingface.co/moonshotai/Kimi-K3.1-Pro/blob/main/tiktoken.model) 保存字节串和排名，[tokenization_kimi.py](https://huggingface.co/moonshotai/Kimi-K3.1-Pro/blob/main/tokenization_kimi.py) 提供预切分正则。八个版本的文件对象摘要都以 `b6c497a7469b` 开头，完整 SHA-256 相同。解析各版源码得到的正则也逐字符一致。它单独收集汉字，区分大小写组合，数字上限为三位。

| 版本 | 配置显式命名的 ID 数 | 具体变化 |
|---|---:|---|
| K2 Base、Instruct-0905 | 17 | 定义消息边界和工具调用起止符 |
| K2 Thinking | 19 | 加入思考段起止标记 |
| K2.5、2.6、2.7-Code | 23 | 增加媒体边界、内容和填充标记 |
| K3、K3.1-Pro | 16 | 改用 open、close、sep、end_of_msg 等消息标记 |

这里数的是 `tokenizer_config.json` 里 `added_tokens_decoder` 的键，和为控制符预留的位置数不同。K2.7-Code 仍把 `return user_identifier` 编为三项，其中 `_identifier` 是一项。到 K3.1-Pro 也是如此。同期 DeepSeek V4.1 把下划线单独留下，要四项。碰到 `getUserID(x)`，Kimi 和 DeepSeek 都拆开 get 与 User，Qwen 则把两者连在一起。

数学上，Kimi 和 V3 都能合并 `\frac`，两者也都把 `3.14159265` 切成 `3 | . | 141 | 592 | 65`。差异藏在更小的地方。图 07 最后一个示例的 aligned 环境中，DeepSeek 把 `&=` 合成一个 token，Kimi 将其分开。整批 MATH-500 解答里 Kimi 比 V3 多 1,417 项，GSM8K 解答反而少 311 项。一个公式只能说明某种边界存在，不能替整批文本解释差额。

这次对照里有三种变化，恰好落在不同层。Qwen 换了能与换行符合并的词条，DeepSeek 改了数字进入 BPE 前的分组，Kimi 改了包围正文的控制符。只有前两项改变了这批普通文本的长度。判断一个版本是否换了 tokenizer，至少要分别比较规范化、预切分、词表和控制协议。

## 评测、推理与训练，分别能修什么

如果已经拿到一份分数异常的评测日志，先把问题定位到评分、解码或训练。三种做法对结束引号的处理不同。

### 评测时，先明确换行由谁提供

复现原版 HumanEval 应保留数据集给定的 LF。若实验要测模型能否自己写出换行，就把 LF 放进目标，单独报告结果。条件似然评分遇到跨界 token 时，给整项计分会连题面末尾一起计入，整项遮掉又会漏算答案开头。没有一种按整数位置切开 ID 的做法能把半个 token 的概率单独取出来。

### 推理时，回退到可重新生成的边界

以 Qwen3 的结束引号为例。可以回退最后一个 token，要求重新生成的字节必须以原来的空格和三个引号开头。这样，带换行和不带换行的候选都能参与竞争。交给编辑器时只返回光标右侧新增的内容。这个办法常叫 token healing，代价是重算部分前缀并维护候选约束。对中间填空（FIM），还要检查控制符插入前后，前后缀到底是怎样编码的。

如果还想精确计算字符串概率，就得考虑通向同一文本的多条路径。假设解码到 ab 的路径有两条，分别是单个 `ab` 和 `a | b`。如果连同结束符的概率分别为 0.12 和 0.03，在只有这两条路径时，字符串概率就是 0.15。只给默认切法打分会漏掉其中一条。[Cao 和 Rimell（2021）](https://aclanthology.org/2021.emnlp-main.161/) 讨论了如何用边缘似然评估这种情况。

更难的是光标停在 a 后面。此时 `ab` 虽然还没完整出现，也与眼前的前缀相容。[Exact Byte-Level Probabilities（2024）](https://arxiv.org/abs/2410.09303) 研究怎么从已有子词模型恢复字节级条件概率，让不同词表的模型可以在相同的文本单位上比较或组合。它解决推理时的条件分布问题，与训练时增加随机切法并不冲突。

### 训练时，让同一个词有几种拼法

训练里如果 `playing` 总是一个整体，模型很少有机会在这个词内练习从 `play` 续写 `ing`。最自然的补救是让同一份原文多几种切法。2018 年 [Subword Regularization](https://aclanthology.org/P18-1007/) 在完整路径上采样。2020 年 [BPE-Dropout](https://aclanthology.org/2020.acl-main.170/) 在一次编码中随机略过部分可行合并。跳过 `play + ing` 仍可能保留 `play`，跳过更早的步骤就可能暴露更细的字母片段。

随机切分给了模型练习不同续写路径的机会，却无法保证它恰好见过编辑器需要的那种切法。另一种选择是直接重做词表。这时，哪些片段值得一个独立 ID，便成了一个需要权衡的问题。

### 只在建词时有用的片段

拿 `lowest` 做例子。假定 BPE 先学到 `lowe`，再学到 `lowes`，最后得到 `lowest`。训练结束以后，如果语料里几乎每个 `lowes` 都接着 t，构造 `lowest` 时绕不开的 `lowes`，在模型真正看到的序列里却难得单独出现一次。

所以对一个片段至少要数两次频率。第一次是它参与合并时出现了多少次，第二次是全部合并结束后，它还能作为一个独立类别出现多少次。只有后者直接决定它在训练标签里被预测多少次。

[Scaffold-BPE（2024）](https://arxiv.org/abs/2404.17808) 把这类中间产物称为脚手架，在构造更长片段时仍允许它们起作用，输出时减少罕见中间项独立出现。[Picky BPE（2024）](https://arxiv.org/abs/2409.04599) 则在合并过程中跟踪哪些旧片段被新片段吸收，及时精简。两者都要处理一个细节，直接擦掉中间合并规则，后面依赖它的大词也可能跟着消失。

从理论上看，[Zouhar 等人（ACL 2023）](https://arxiv.org/abs/2306.16837) 把 BPE 写成有先后约束的合并序列优化问题。这里的贪心近似讨论针对压缩目标。即使某个算法找到了最能缩短正文的合并顺序，语言模型效果仍是另一个问题。

### 给一种语言的名额，另一种语言就用不上了

同一个词表里，如果某种文字的高频词基本都能一次读完，另一种文字却连完整字符也常常拼不齐，那么两种语言即使分到同样多的训练 token，能读的原文也可能相差很远。[XLM-V（2023）](https://arxiv.org/abs/2301.10472) 在多语言掩码模型中把词表扩到百万级，重新考虑语言之间如何共享容量。[Petrov 等人（2023）](https://arxiv.org/abs/2305.15425) 则把问题放回用户端，用平行文本比较表达同一件事所需的 token 数。

再看存储成本。词表大小 V，隐藏维度 d，一张普通嵌入表有 Vd 个参数。当 d=4096，词表从 128000 增到 256000，一张表就多出 524288000 个参数。输入只查几行，输出却常要对所有类别打分。[Scaling Laws with Vocabulary（2024）](https://arxiv.org/abs/2407.13623) 因此把词表相关参数单独拿出来讨论。[Over-Tokenized Transformer（2025）](https://arxiv.org/abs/2501.16975) 更进一步，分别改变输入与输出侧的容量。可以让模型在读取时利用更丰富的局部组合，同时避免让它每一步都在同样多的类别里做选择。

还有一笔迁移成本。把某个 ID 从 `ing` 改成 `北京`，旧 embedding 里的知识不会随之移动。[WECHSEL](https://arxiv.org/abs/2112.06598) 借助跨语言词向量寻找语义邻居，[FOCUS](https://arxiv.org/abs/2305.14481) 利用新旧词表重叠的部分作为锚点，[ZeTT](https://arxiv.org/abs/2405.07883) 训练一个超网络为新词表生成表示。另有[针对预训练和领域适配的直接实验](https://arxiv.org/abs/2402.01035)讨论何时值得支付继续训练的代价。这也解释了为何新模型发布后，分词文件有时一个字节都没变。

## 合并得更长，还是拆回字节？

在同一个代码模型里，读入整个仓库时希望一行占尽可能少的位置，补全半个变量名时又希望每个字符都能落在合法边界上。下面四种方法对这两个需求做了不同的取舍。

![固定词表和动态主干的区别](../assets/tokenizer-evolution/methods.svg)

*图 09　SuperBPE 和 BytePiece 直接改变预测单位。BLT 与 H-Net 预测字节，只让一部分位置经过全局主干。*

假设每个子词平均占 r 字节，主干每处理一个位置的平均成本为 C，那么每字节的成本约为 C/r。若局部网络每个字节都运行一次，开销为 c，而主干平均每 k 字节才更新一次，成本变成

$$
c+\frac{C}{k}.
$$

以 1,200 字节为例，r = 4 时主干处理 300 个位置。换成 k = 6 的字节模型，主干只处理 200 个位置，局部网络却要处理 1,200 个。要省计算，局部每步的成本就得低于 C/12。这个估算忽略了注意力随长度变化、路由和访存。它解释了为何 [SuperBPE](https://arxiv.org/abs/2503.13423) 合并更多子词和 [BLT](https://arxiv.org/abs/2412.09871) 拆回字节都可能省 FLOPs，也解释了为何两者的延迟不能直接按 token 数换算。

### SuperBPE 把合并范围扩到词外

宇航服头盔在德语中可以写成复合词 **Raumanzughelm**，英语却写成 **spacesuit helmet**。以空格划界，会让德语表达有机会形成一个完整 token，英语表达却始终至少需要两个。这个差别来自书写习惯。

既然如此，把空格限制删掉不就行了？[SuperBPE](https://arxiv.org/pdf/2503.13423) 的作者真的试了。这里值得细看的是他们引入的一个参数 t。它把“永远不允许”和“一开始就允许”变成了同一个实验的两个端点。

SuperBPE 把训练过程分成两段。设最终词表大小为 V，转换点为 t。前 t 个词表位置沿用常规预切分约束。达到转换点后，保留已有的片段和优先级，放开空格边界，再学习剩余的合并。t 越靠前，留给跨词组合的空间越大。

例如第一阶段学到 `by | the | way` 和 `by | the | sea`，第二阶段有机会先合并两处共有的 *by the*，然后再合并更常出现的 *by the way*。这里省去了空格标记。能否学到这些片段，取决于它们在所有候选中的频率。

为什么不从第一轮就取消空格约束？考虑语料里反复出现的 `in the`、`of the` 和 `on the`。早期跨词合并会改变后续统计，有限的词表空间可能较早分给具体搭配。先学可复用的词内结构，再把剩余位置分给短语，可以调节两类模式的竞争。论文通过改变 t 直接测试了这种权衡。

论文表 2 中四个 8.12B 模型均用 200K 词表，训练计算量均为 1.72 × 10²² FLOPs。研究者调整 token 窗口，让每个窗口平均都覆盖约 18.26 KB 原文。这样可以减少上下文覆盖差异对比较的干扰。

| 编码方案 | 字节/token ↑ | 窗口 token 数 | 训练步数 | 推理 GFLOPs/字节 ↓ |
|---|---:|---:|---:|---:|
| BPE | 4.46 | 4096 | 76543 | 3.75 |
| SuperBPE，t=80K | 6.63 | 2756 | 118419 | 2.42 |
| SuperBPE，t=160K | 6.33 | 2884 | 112722 | 2.54 |
| SuperBPE，t=180K | 6.09 | 3000 | 107982 | 2.65 |

![SuperBPE 论文表 2 和第 3 节。左侧看编码效率，右侧看 30 个下游任务相对 BPE 的平均得分变化。](../assets/tokenizer-evolution/fig-3.svg)

*图 10　SuperBPE 论文表 2 和第 3 节。左侧看编码效率，右侧看 30 个下游任务相对 BPE 的平均得分变化。*

以 80K 为例，相同文本的 token 数降幅约为 1 − 4.46 / 6.63 = 32.7%。180K 组留给第二阶段的词表位置只有约 20K，压缩没那么激进，平均任务分数却更好。论文还报告 180K 组在 MMLU 上提高 8.2 个百分点，LAMBADA 则出现显著退步。平均值掩盖了任务间的差异。

表格也说明了为什么不能把全部增益解释为“短语更有语义”。固定计算量后，序列变短，训练步数和消费的原始数据量都变了。论文的 11B 对照进一步匹配数据和计算，但模型规模也随之变化。把短语表示的贡献与多读数据的贡献严格拆开，仍需要额外对照。

还有一个旁证。按原文每字节计算的验证损失，BPE 为 0.7465 bit，180K 组为 0.7482 bit，后者还稍高一点。压缩率、语言建模损失和下游得分，并没有给出一致的排序。[另一项多语言实验](https://aclanthology.org/2024.findings-naacl.247/) 也说明，单靠分词统计量很难预言最终任务分数。

### BytePiece 在整段文本上选路径

SuperBPE 改变了哪些片段可以参与合并，仍沿用 BPE 的优先级。BytePiece 允许同一段字节有多条候选路径，根据每条路径的总代价选择切法。

从变量名中截出四个字符 `a_id`。假设词表里恰好有下面三种拼法，给每个片段标上一个代价。数字是为了演算而设的，越小越好。

![路径 A 的第一步最便宜，C 只需一个 token，总代价最低的却是 B。](../assets/tokenizer-evolution/fig-4.svg)

*图 11　路径 A 的第一步最便宜，C 只需一个 token，总代价最低的却是 B。*

若片段 w 的概率为 P(w)，可以取代价为 −log P(w)。这样一路相加，就等价于把各段概率相乘再取负对数。现在的问题和在地图上选路一样，走到同一个位置之前，无论有多少种走法，只要记住最便宜的那一种就够了。因为在 Unigram 的假设下，后半段的价格与前面怎么走无关。

记前 i 个字节的最小总代价为 D(i)，从空串 D(0)=0 出发，有

$$
D(i)=\min_{j<i,\ x[j:i]\in V}\{D(j)-\log P(x[j:i])\}.
$$

```text
D(1) = 3
D(2) = 2
D(4) = min(D(0)+6, D(1)+2, D(2)+5) = 5
```

记录每个终点的最佳前驱，从 4 回溯到 1 再到 0，就能还原 `a | _id`。这就是 Viterbi 分词。全局最优有一个严格范围，它只对给定词表和片段分数成立。图中只用一个 token 的路径 C 仍然落选。

#### 片段的价格谁来定

有了切法可以数频率，有了频率才能给片段定价，价格又决定切法。这个循环比刚才的最短路径更棘手。[BytePiece 官方实现](https://github.com/bojone/bytepiece) 的 1.0.0 版从 256 个单字节出发，多轮交替进行整段重切和词表生长。每轮估计把相邻片段合起来会怎样改变熵，批量加入有收益的候选，随后再根据删除代价精简词表。

举个例子。Python 文件里换行后经常跟四个空格，合成一个片段可以反复复用。某个目录名也可能在同一个生成文件里重复上千次，但换一个项目就消失了。文档级留一法让训练器有机会区分跨文档稳定出现的结构与单篇文档的局部重复。可选高阶剪枝还会考虑上下文统计，评估去掉一个候选会怎样改变序列的编码代价。

这种训练准则解释了高频片段为什么也可能被删掉。一个组合若能由已有短片段很便宜地表达，单独给它一个词表位置的边际收益就可能很小。

这里的“高阶”容易引起误会。训练时可以用高阶统计估计某个词条值不值得留下，最后导出的仍然是带独立分数的片段。要是到了编码时，每个片段都真的依赖前五段，前面那个只记 D(i) 的递推就不再够用了。

#### 把最小值换成求和

如果同一句话有好几种差不多的切法，训练模型时每次一定要给它看同一种吗？[Subword Regularization](https://aclanthology.org/P18-1007/) 给出的思路是按概率抽一条。只需稍微改一下上面的递推，就能看出为什么 Unigram 很适合做这件事。

令 Z(i) 为覆盖前 i 个字节的所有路径的概率之和，空路径 Z(0)=1。枚举最后一段，可以写成

$$
Z(i)=\sum_{j<i,\ x[j:i]\in V}Z(j)P(x[j:i]).
$$

从终点 i 往回抽样，选中前驱 j 的概率就是上式中对应那一项除以 Z(i)。再从 j 往回抽，直到回到 0。沿途的 Z 恰好连乘相消，剩下整条路径的片段概率之积除以总权重。这就是为什么无需枚举所有可能的分词，也能得到正确的样本。

沿用图 11，假定代价使用自然对数，三条路径的权重分别为 exp(−7)、exp(−5)、exp(−6)。只考虑这三条路径，归一化后概率约为 9%、67%、24%。每次都选最优路径会永远得到 B，按分布采样则偶尔能见到 A 和 C。

#### 在真实文本上能省多少

项目报告使用中文维基、英文维基、GitHub Python 各 32 MB，合计 96 MB，词表 50K。下表摘录压缩调优后的 SentencePiece 对照。数值越高，表示相同字节所需的 token 越少。

| 方法 | 中文字节/token | Python 字节/token | 混合字节/token |
|---|---:|---:|---:|
| SP-Unigram 0.2.3 | 4.505 | 4.473 | 4.435 |
| SP-BPE 0.2.3 | **4.639** | 4.507 | 4.507 |
| BytePiece 1.0.0，order=1 | 4.582 | **5.265** | **4.887** |

Python 上相对调优后的 SP-BPE 约少用 14.4% 的 token，中文上反而约多用 1.2%。因此，语料配比变化足以改变总体收益。官方报告的 BPB-1 衡量一阶统计模型的编码代价，不能与训练完的 8B Transformer 验证集 BPB 横向排名。

BytePiece 的工程吸引力在于保留现有 ID 接口，主干网络无需为变长块重写。但换词表后 ID 的含义变了，旧模型的 embedding 和输出头不能原样照搬。另一个代价与图 03 有关，跨行片段越长，编辑末尾时就越值得测量需要重新编码多长的前缀。

### 如果真能用最少的 token，结果如何

图 11 里只占一个位置的 C 输给了两段的 B。只要把每条边的代价统统改成 1，前面的递推就恰好返回最少 token 数。这正是 [PathPiece 所在的论文《Tokenization Is More Than Compression》](https://arxiv.org/abs/2402.18376)用来检验压缩假设的办法。作者训练了 64 个 350M 到 2.4B 的语言模型，并把预切分、词表构造和最终切分拆开比较。直接把序列长度降到最低，并不保证模型效果最好。

这也让一个较早的争论有了更清楚的表述。[Bostrom 和 Durrett（2020）](https://aclanthology.org/2020.findings-emnlp.414/) 在英语和日语预训练中发现 Unigram 有时能更好地保留构词边界。但“用 Unigram”还没有说清楚候选片段如何产生、如何估计概率、每轮删掉哪些词。传统的做法会根据当前分布计算各片段在多种切法里的期望计数，再更新概率，按删词后可能造成的损失逐轮缩小词表。

[Which Pieces Does Unigram Tokenization Really Need?（2025）](https://arxiv.org/abs/2512.12641) 重新拆解了这套训练流程，指出可以用略高的训练损失换取更强的压缩。[MinGram（2026）](https://arxiv.org/abs/2606.27019) 在六种语言中同时考察压缩和形态边界，还做了下游语言模型训练。把它们同 BytePiece 放在一起，比起问“BPE 和 Unigram 谁赢”，更具体的问题是，改变候选词的来源、剪枝准则、搜索目标，哪一步实际改变了模型看到的文本？

## 让深层网络少算几次

前面两种方法都可能生成更长的 token。对开篇的光标来说，长 token 内部仍有许多可以停下的位置。直接预测字节可以保留这些位置，代价是需要更多预测步骤。能否让昂贵的全局计算少运行几次，决定了这条路线是否划算。

### 字符模型的下采样与动态池化

2019 年的 [Byte-Level Subwords](https://arxiv.org/abs/1909.03341) 在机器翻译里从字节构造子词。其输出仍是一串离散子词。到了 [CANINE（2021）](https://arxiv.org/abs/2103.06874)，研究者直接处理 Unicode 字符，用哈希嵌入控制巨大字符集合的参数量，在较短的下采样序列上运行深层编码器，再恢复字符分辨率。早期工作主要面向编码和理解，可以使用双向上下文。把它搬到生成模型里，必须重新检查切块时有没有偷看后文。

[Charformer（2021）](https://arxiv.org/abs/2106.12672) 提出了一个特别直观的折中。假如一串字节可以按长度 1、2、3、4 分别组成候选块，那么先为每种长度算出表示和分数，再在对应位置加权混合，最后统一下采样。一个位置可以同时借用几种尺度的特征。它学到了在局部该相信哪种跨度，却仍可以按预定比例缩短序列。**表示的跨度可以学习，留下多少个位置却可以预先固定。**

[Nawrot 等人的动态池化研究](https://arxiv.org/abs/2211.09761) 把后一项也放开，比较了子词边界、条件熵突变、语言学边界和可学习的决策。到 2024 年，另两条路线分别选择了不同的简化。[MambaByte](https://arxiv.org/abs/2401.13660) 直接用选择性状态空间模型处理长字节流，试图降低每个位置的成本。[SpaceByte](https://arxiv.org/abs/2404.14408) 则只在特定字节位置动用更大的模块，利用空格、标点等可观察的书写线索省去显式词表。

### BLT 的熵阈值和因果边界

[ByT5](https://aclanthology.org/2022.tacl-1.17/) 已经证明直接预测字节是可行的。麻烦恰好出在前面的成本估算里，如果每个字节都要经过完整的模型，r 就从四五变成了 1。序列变成原来的四倍，完整注意力矩阵的元素数还会变成原来的十六倍。

2023 年的 [MEGABYTE](https://arxiv.org/abs/2305.07185) 给出一个很直观的解法。每 k 个字节打一个包，主干负责包与包之间的关系，小模型负责包里的字节。到这里，我们就得到了上面的分层成本公式。但 k 该怎么选？

设想正在生成一行缩进为四个空格的 Python 代码。打出前三个空格时，第四个也许很好猜。打完第四个，下一个字符可能是 r、i、s，也可能又是空格。如果全局模型只有一次机会参与这两步预测，把它留给哪一步更合算？

[BLT](https://arxiv.org/pdf/2412.09871) 为此另外训练了一个小型字节模型。每读完一段前缀，它就给出下一个字节的分布。用这个分布算一次熵，就有了一个可操作的答案。

$$
H=-\sum_b p(b\mid x_{<t})\log_2 p(b\mid x_{<t}).
$$

如果下一个字节几乎必然是空格，熵接近 0。若有 8 种等可能选择，熵是 3 bit。若 256 种字节等可能，熵是 8 bit。**熵反映模型在看到答案前有多难选择。** 一个冷门字节意外出现时，它自身的负对数概率可以很高，即便模型此前非常确信另一种答案。两者不能混用。

![假设读完 return 和一个空格，下一字节有很多种可能。全局阈值规则在橙色位置结束当前块。数值为示意，省略了其余低熵位置。](../assets/tokenizer-evolution/fig-5.svg)

*图 12　假设读完 return 和一个空格，下一字节有很多种可能。全局阈值规则在橙色位置结束当前块。数值为示意，省略了其余低熵位置。*

这里有个微妙之处，图上的高熵出现在空格**之后**。我们还没看到 u，就要决定是否值得请主干模型来预测它。如果先看到 u，发现猜错了才补算一次，那么训练时这个边界就可能泄露答案。

![全局向量与预测目标错开一块。第一块的全局状态为第二块提供条件，首块使用的初始状态从略。](../assets/tokenizer-evolution/fig-6.svg)

*图 13　全局向量与预测目标错开一块。第一块的全局状态为第二块提供条件，首块使用的初始状态从略。*

局部编码器可以把字节 embedding 与哈希得到的字节 n-gram 特征结合，再通过局部网络和交叉注意力聚合出块表示。全局 Transformer 在较短的连续向量序列上运行。局部解码器再通过交叉注意力读取全局信息，结合已经生成的字节预测下一个字节。

于是，`user` 这一块要预测四次，主干却只需提供一次全局条件。小网络生成 s 时已经看到了 u，生成 e 时又多看了 s。它并没有一次性猜出整个单词。反过来，上一块哪怕只相差一个字节，主干给出的连续向量也可以不同。这是它同静态词表的另一处区别。

论文在控制训练 FLOPs 的设置中报告了与 Llama 3 风格基线相当的表现，部分配置的推理 FLOPs 最高节约约 50%。另一种用法是把节省的预算投入更大的全局模型。对于拼写、语音和低资源翻译等任务，论文也观察到收益。具体部署还受逐字节串行生成、动态批处理和内存访问制约。

BLT 的一个局限来自熵本身。随机 UUID 可能很难猜，却未必值得模型深入推理。一段常见的权限判断代码可能高度可预测，其中一个符号却决定整个函数的行为。局部不确定性和下游任务价值有时会分离。

### H-Net 的路由与梯度

[H-Net](https://arxiv.org/pdf/2507.07955) 的做法可以先用一张图概括。还是 `user_id` 这七个字节。假定一层网络只留下了三个位置，最深处的网络会读到什么？

![一次假设的 H-Net 路由。深绿色是送到深层的向量，底行是回到字节分辨率后的深层分支。](../assets/tokenizer-evolution/fig-7.svg)

*图 14　一次假设的 H-Net 路由。深绿色是送到深层的向量，底行是回到字节分辨率后的深层分支。*

**深层网络取得的是边界处已有的隐藏状态。** 到 h₅，浅层网络才已经读过 user 和下划线。于是一个块的内容可以在下一个边界被带到深层。直接把一整块求平均再填回块首，模型就能偷看将来。

#### 从相似度得到一次离散选择

浅层因果编码器读入字节，得到每个位置的隐藏向量 h。路由模块把当前位置投影为 q，把前一个位置投影为 k，用余弦相似度计算边界概率。

$$
q_t=W_q h_t,\quad k_{t-1}=W_k h_{t-1},\qquad p_t=\frac{1-\cos(q_t,k_{t-1})}{2}.
$$

第一个位置强制保留。若投影向量相似度为 0.8，边界概率就是 0.1。相似度为 −0.6，概率就是 0.8。这里的投影矩阵由训练学习。原始字节是否相同，无法直接决定两个上下文向量是否相似。

图中 p 大于 0.5 的位置留下，其他位置跳过深层网络。这样的选择很干脆，却给训练出了道难题。把 0.8 改成 0.79，选中的位置完全不变。把它改成 0.49，整条深层序列又突然少了一个元素。反向传播怎么知道该往哪个方向调？

#### 在恢复长度时留下梯度

H-Net 把被选中的概率也传了下去。记第 j 个被选中的位置对应的概率为 Pⱼ，主干输出为 zⱼ。上采样前，先做一次指数平滑。

$$
y_j=P_j z_j+(1-P_j)y_{j-1}.
$$

假如上一个平滑状态是 2，新状态是 7，保留位置的概率是 0.8，输出就是 6。稍微调高 P，输出会向 7 靠近。这样概率可以连续地影响后续预测。随后，上采样把最近可用的状态送回原有位置，结合浅层残差，让解码器在相同的深层条件下区分 s、e、r。

论文还引入直通估计器（STE）处理离散选择的梯度，并用比例损失约束平均下采样程度。这个约束有现实原因。若每个位置都保留，深层网络得到了更多计算，却失去了压缩意义。若保留得过少，浅层网络又要承担过多长距离建模。平均预算由研究者指定，预算在不同文本位置上的分布可以学习。

这套操作可以递归使用。浅层读原始字节，第一层挑出一些状态，第二层再从这些状态里挑一次。恢复时沿相反方向逐层展开，各层的局部信息通过残差接回来。即便最深层只看很少的位置，最浅层仍然知道刚才读到的究竟是 s 还是 e。

H-Net 可以递归嵌套，分别控制各层平均序列长度。论文报告，在所测自然语言设置中，两级字节 H-Net 在约 30B 训练字节后超过其 tokenized Transformer 基线的语言建模表现，下游评测达到约两倍模型规模的对照水平。这里的 30B 是字节数，不能当成 30B 个子词。论文另有 DNA 实验，常被引用的接近四倍数据效率来自该领域，不能直接套用到自然语言或代码。

H-Net 省去了独立熵模型，却引入了路由优化和变长张量操作。每条样本留下的位置数不一样，训练时需要高效地收集、打包和恢复向量。即使平均 FLOPs 相同，批内最长序列和内存访问方式也可能改变吞吐。模型学出的边界有助于预测，也未必对应人能读懂的词素或语法单元。

关于具体实现，论文的 [§2.2 与附录 E](https://arxiv.org/pdf/2507.07955) 值得对着[作者代码](https://github.com/goombalab/hnet)一起看。尤其要把“决定保留哪个状态”和“让保留的状态影响哪些输出”分开，两者决定了信息流的方向。

## 未来的分词器还需要固定边界吗

开篇那三个引号和一个换行，放在同一个 token 里能节约一次预测，分开才方便给换行单独计分。分层模型给出了第三种选择：按字节计分，把需要运行深层网络的位置交给模型选择。这个办法能否胜过静态词表，取决于计算预算和数据规模。

2026 年的预印本 [Compute Optimal Tokenization](https://arxiv.org/abs/2605.01188) 用 988 个 50M 到 7B 的 BLT 模型改变平均压缩程度。作者报告，在他们考察的设置中，用训练字节数看规模关系更稳定，而且随计算预算增加，最优的每单位字节数反而下降。这个方向很值得注意。更大的模型可以从更细的处理粒度中受益，和更大的模型可以负担更大的词表，逻辑上并不冲突。前者问每隔多远算一次，后者问能记住多少种模式。

也有不利于动态模型的证据。[Equity with Efficiency（2026）](https://arxiv.org/abs/2606.15044) 在东南亚多语言实验里观察到 BLT 的下游表现落后。作者把低资源数据约束列为可能原因。它提醒我们，取消外部词表并没有免去学习局部文字结构的成本，只是把这项工作交给了网络。

短期内，静态分词仍有一个优势。计算量可以预先确定，训练样本能提前拼装，推理时也容易缓存。SuperBPE 验证了部分开放词界的收益。BytePiece 的全局路径允许跨行合并，Python 代码可能受益，编辑器也可能需要回退更长的前缀。要判断哪一种更适合补全，需要同时观察每个文件的 token 数和随机光标位置的补全命中率。单看整文件压缩率，会漏掉后一项代价。

输入和输出也未必需要同一套词表。[Over-Tokenized Transformer](https://arxiv.org/abs/2501.16975) 允许读取时使用更多局部组合，逐步生成时保留较小的输出空间。对代码来说，输入侧可以利用完整 API 名称的表示，输出侧仍需要拼出训练中没见过的变量名。

### 字节模型能否自己选出重要位置

2026 年的预印本 [Byte Language Models](https://arxiv.org/abs/2610.05978)在标准 Transformer 上结合 token-superposition training 和哈希嵌入，发现部分字节位置会聚合附近的上下文。作者进一步限制部分中间层只使用这些位置，在所测设置下，最多约四分之一的中间层这样处理仍能维持下游表现。研究还报告，投机解码时草稿被接受的单位数量约为子词对照的 3.4 倍。一个字节与一个子词覆盖的文本长度不同，接受数量的倍数不能当作用户看到的加速比。

BLT 用熵选择何时更新全局状态，H-Net 让这个决定接受预测损失的反馈。两者最终都要过同一道测试：相同硬件、上下文和批量下，达到相同的程序通过率或数学正确率，端到端要花多少时间？

### 最后，换行应该算谁的

回到最初那行 `removesuffix("\n")`。即使将来模型逐字节生成，去掉 LF 依然会改变它看到的上下文。字节模型能让换行单独计分，却无法替评测者决定，写出换行究竟算谁的任务。

因此，复现一项补全成绩，最值得随分数一起保存的还有三小段文本：渲染后的题面末尾、实际计分的答案开头，以及拼回去送测的程序。只要把这三处对齐，就能先分清，变的是模型的续写、分词器的边界，还是评测本身。假如两份日志只留下一个平均分，这个区别就很难找回来了。

## 附录：实验材料与模型配置

### 换行配对实验

[脚本与 164 题逐题结果](../assets/tokenizer-evolution/lf-pair.zip) · [光标实验与原始计数](../assets/tokenizer-evolution/cursor-study.zip) · [31 份快照的版本实验包](../assets/tokenizer-evolution/versions.zip)。配对实验使用 Python 3.11 和 tokenizers 1.0.0，关闭自动特殊符号。记录四种处理下的题面末项、整段切点、遮罩后解码是否等于目标，以及参考程序能否通过语法检查。

### 快照与复现

[Qwen-7B](https://huggingface.co/Qwen/Qwen-7B/tree/ef3c5c9c57b252f3149c1408daf4d649ec8b6c85) · [Qwen1.5-7B](https://huggingface.co/Qwen/Qwen1.5-7B/tree/831096e3a59a0789a541415da25ef195ceb802fe) · [Qwen2-7B](https://huggingface.co/Qwen/Qwen2-7B/tree/453ed1575b739b5b03ce3758b23befdb0967f40e) · [Qwen2.5-7B](https://huggingface.co/Qwen/Qwen2.5-7B/tree/d149729398750b98c0af14eb82c78cfe92750796) · [Qwen2.5-Coder-7B](https://huggingface.co/Qwen/Qwen2.5-Coder-7B/tree/0396a76181e127dfc13e5c5ec48a8cee09938b02) · [Qwen2.5-Math-7B](https://huggingface.co/Qwen/Qwen2.5-Math-7B/tree/b101308fe89651ea5ce025f25317fea6fc07e96e) · [Qwen3-Coder-30B-A3B-Instruct](https://huggingface.co/Qwen/Qwen3-Coder-30B-A3B-Instruct/tree/b2cff646eb4bb1d68355c01b18ae02e7cf42d120) · [Qwen3.8-27B](https://huggingface.co/Qwen/Qwen3.8-27B/tree/37561816e66b5b9153b1b64c10968c18c1e6f4a0) · [Qwen4-35B-A3B](https://huggingface.co/Qwen/Qwen4-35B-A3B/tree/c93e56b88723044caa5fb44d752795e41f7a0cc8) · [Qwen3-8B](https://huggingface.co/Qwen/Qwen3-8B/tree/b968826d9c46dd6066d109eabc6255188de91218) · [Qwen3.5-397B-A17B](https://huggingface.co/Qwen/Qwen3.5-397B-A17B/tree/8472618112abcbd45acbcdc58436aff4233c23f7) · [Qwen3.6-27B](https://huggingface.co/Qwen/Qwen3.6-27B/tree/1cda14dd71a3f47115850eb790f416f165da1cb5)

[deepseek-coder-6.7b-base](https://huggingface.co/deepseek-ai/deepseek-coder-6.7b-base/tree/ce2207a8bfef3ee92bd7dd4cc31c52cfa0046912) · [deepseek-llm-7b-base](https://huggingface.co/deepseek-ai/deepseek-llm-7b-base/tree/7683fea62db869066ddaff6a41d032262c490d4f) · [deepseek-math-7b-base](https://huggingface.co/deepseek-ai/deepseek-math-7b-base/tree/036a8c6189aac6e2fc4e07b46e1e57c6b647bca5) · [DeepSeek-V2](https://huggingface.co/deepseek-ai/DeepSeek-V2/tree/4461458f186c35188585855f28f77af5661ad489) · [DeepSeek-Coder-V2-Base](https://huggingface.co/deepseek-ai/DeepSeek-Coder-V2-Base/tree/37fd535b81922b9f67b37866899fdab3abde2390) · [DeepSeek-V3](https://huggingface.co/deepseek-ai/DeepSeek-V3/tree/e815299b0bcbac849fa540c768ef21845365c9eb) · [DeepSeek-R1](https://huggingface.co/deepseek-ai/DeepSeek-R1/tree/56d4cbbb4d29f4355bab4b9a39ccb717a14ad5ad) · [DeepSeek-V3.2](https://huggingface.co/deepseek-ai/DeepSeek-V3.2/tree/a7e62ac04ecb2c0a54d736dc46601c5606cf10a6) · [DeepSeek-V4.1-Flash-1214](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1214/tree/1589ebaad349c28fa53ee02584ff0b48c1728522) · [DeepSeek-V4.1-Flash-1017](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1017/tree/08c8657f02291e11b6f6b63e0e16014f8e748518) · [DeepSeek-V4-Pro](https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro/tree/b5968e9190ef611bbf34a7229255be88a0e937c1)

[Kimi-K2-Base](https://huggingface.co/moonshotai/Kimi-K2-Base/tree/ce72df012259dcc55d945e890f815fe7ef69159c) · [Kimi-K2-Instruct-0905](https://huggingface.co/moonshotai/Kimi-K2-Instruct-0905/tree/ac6c49f04883bd0a0598b790693a72061c676629) · [Kimi-K2-Thinking](https://huggingface.co/moonshotai/Kimi-K2-Thinking/tree/a51ccc050d73dab088bf7b0e2dd9b30ae85a4e55) · [Kimi-K2.5](https://huggingface.co/moonshotai/Kimi-K2.5/tree/94b44e57fb4797fde1c1872bed70aef3c93a07f6) · [Kimi-K2.6](https://huggingface.co/moonshotai/Kimi-K2.6/tree/7eb5002f6aadc958aed6a9177b7ed26bb94011bb) · [Kimi-K2.7-Code](https://huggingface.co/moonshotai/Kimi-K2.7-Code/tree/74797c9c62378b951a1f6fcf5c4631024e9b8bef) · [Kimi-K3](https://huggingface.co/moonshotai/Kimi-K3/tree/0352df43ab9ad7b90c37b473adbcdda2d4a7a66b) · [Kimi-K3.1-Pro](https://huggingface.co/moonshotai/Kimi-K3.1-Pro/tree/c51ef0766d2cef8b78c972f97710245f9866c939)

[下载版本实验包](../assets/tokenizer-evolution/versions.zip) 可查看每份文件的提交号、完整 SHA-256、19 条探针的实际 ID 和切分、逐题长度、分组 ID 摘要以及两组受控实验。Kimi 以各仓库返回的 SHA-256 校验并复用同一份排名表，静态读取各版源码常量，不执行远程模型代码。测试仅覆盖普通文本，聊天模板和特殊符号匹配另计。

以下另取六个家族的 12 份 Hugging Face JSON 快照，比较基础词表、控制符和配置容量。此组含 GLM、Gemma、Mistral 与 GPT-OSS，和文首的跨版本实验各自统计。

### 一个模型有几个词表大小

先从三个数字说起。以 Qwen3.6-27B 为例，基础映射有 248044 项，合入新增项后实际能数出 248070 个不同 ID，文本模型却把词表维度设成 248320。剩下的 250 个位置没有在这份 JSON 里对应新的字符串。只读模型配置，便会把这 250 行也算成“词”。

反过来看 Mistral Large 3。它在 `added_tokens` 中列出 1000 项，基础词表已有 131072 项，合起来仍只有 131072 个 ID。因为新增项还可以给已有 ID 声明特殊匹配行为。**增加一条处理规则，不一定增加一行 embedding。**

下表逐项统计文件里的记录。基础列取 `model.vocab` 条目数，合并列取 `model.merges` 记录数，新增与特殊两列分别是 `added_tokens` 的长度及其中标为 `special=true` 的条数。ID 列取基础和新增映射的 ID 并集。配置列来自文本侧 `vocab_size`，未直接读取权重形状。点击模型名和配置数字可分别检查同一提交中的原文件。

| 模型 | 基础 | 合并 | 新增 | 特殊 | ID | 配置 |
|---|---:|---:|---:|---:|---:|---:|
| [Qwen3-8B](https://huggingface.co/Qwen/Qwen3-8B/blob/b968826d9c46dd6066d109eabc6255188de91218/tokenizer.json) | 151643 | 151387 | 26 | 14 | 151669 | [151936](https://huggingface.co/Qwen/Qwen3-8B/blob/b968826d9c46dd6066d109eabc6255188de91218/config.json) |
| [Qwen3.5-397B-A17B](https://huggingface.co/Qwen/Qwen3.5-397B-A17B/blob/8472618112abcbd45acbcdc58436aff4233c23f7/tokenizer.json) | 248044 | 247587 | 26 | 14 | 248070 | [248320](https://huggingface.co/Qwen/Qwen3.5-397B-A17B/blob/8472618112abcbd45acbcdc58436aff4233c23f7/config.json) |
| [Qwen3.6-27B](https://huggingface.co/Qwen/Qwen3.6-27B/blob/1cda14dd71a3f47115850eb790f416f165da1cb5/tokenizer.json) | 248044 | 247587 | 26 | 14 | 248070 | [248320](https://huggingface.co/Qwen/Qwen3.6-27B/blob/1cda14dd71a3f47115850eb790f416f165da1cb5/config.json) |
| [DeepSeek-V4-Pro](https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro/blob/b5968e9190ef611bbf34a7229255be88a0e937c1/tokenizer.json) | 128000 | 127741 | 1283 | 1230 | 129280 | [129280](https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro/blob/b5968e9190ef611bbf34a7229255be88a0e937c1/config.json) |
| [DeepSeek-V4.1-Flash](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash/blob/314113f8a7dadb388215396ba5fbee2c610a04d6/tokenizer.json) | 128000 | 127741 | 1283 | 1229 | 129280 | [129280](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash/blob/314113f8a7dadb388215396ba5fbee2c610a04d6/config.json) |
| [GLM-5.1](https://huggingface.co/zai-org/GLM-5.1/blob/26e1bd6e011feb778d25ae34b09b07074139d92d/tokenizer.json) | 154820 | 321649 | 36 | 18 | 154856 | [154880](https://huggingface.co/zai-org/GLM-5.1/blob/26e1bd6e011feb778d25ae34b09b07074139d92d/config.json) |
| [gpt-oss-120b](https://huggingface.co/openai/gpt-oss-120b/blob/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/tokenizer.json) | 199998 | 446189 | 21 | 21 | 200019 | [201088](https://huggingface.co/openai/gpt-oss-120b/blob/b5c939de8f754692c1647ca79fbf85e8c1e70f8a/config.json) |
| [gemma-4-31B-it](https://huggingface.co/google/gemma-4-31B-it/blob/842da3794eaa0b77d5f08bae87a17459d91ff475/tokenizer.json) | 262144 | 514906 | 24 | 24 | 262144 | [262144](https://huggingface.co/google/gemma-4-31B-it/blob/842da3794eaa0b77d5f08bae87a17459d91ff475/config.json) |
| [Mistral-Large-3](https://huggingface.co/mistralai/Mistral-Large-3-675B-Instruct-2512/blob/51330c9da67945183568346369a07be224e5e1b0/tokenizer.json) | 131072 | 269443 | 1000 | 1000 | 131072 | — |

Mistral 这份发布快照的标准 `config.json` 路径未取得，留空。合并表也有个陷阱。例如 GLM-5.1 有 321649 条合并记录，远大于基础词表的 154820 项。不同的二元拆法可以指向同一字符串，转换后的规则条数也未必等于训练时执行的轮数。用“合并条数加 256”推词表大小，只在特定构造下成立。

表中省掉了三份内容完全相同的快照。[Qwen3.5-397B-A17B](https://huggingface.co/Qwen/Qwen3.5-397B-A17B/blob/8472618112abcbd45acbcdc58436aff4233c23f7/tokenizer.json)、[Qwen3.5-9B](https://huggingface.co/Qwen/Qwen3.5-9B/blob/c202236235762e1c871ad0ccb60c8ee5ba337b9a/tokenizer.json)、[Qwen3.6-27B](https://huggingface.co/Qwen/Qwen3.6-27B/blob/1cda14dd71a3f47115850eb790f416f165da1cb5/tokenizer.json)、[Qwen3.6-35B-A3B](https://huggingface.co/Qwen/Qwen3.6-35B-A3B/blob/345d467b117d1fd5eda9b879a5988de9ae5f47a7/tokenizer.json) 对应的 tokenizer 文件具有相同的 SHA-256，[GLM-5](https://huggingface.co/zai-org/GLM-5/blob/c183ef8c61faee82855eca1ed9bb3a9a7ce3b0b2/tokenizer.json) 与 GLM-5.1 的两个文件也完全相同。相比之下，DeepSeek-V4-Pro 和 V4.1-Flash 的文件哈希不同，在下面四份文本上的计数却全部一样。文件相同能证明这份切分资产没有变化，几个测试结果相同只能说明这些样本不足以区分它们。

### 规范化与数字粒度

从 [Llama 2](https://arxiv.org/abs/2307.09288) 到 [Llama 3](https://arxiv.org/abs/2407.21783)，Meta 从约 32K 的 SentencePiece 路线转向约 128K 的 tiktoken 路线。OpenAI 的 [tiktoken 定义](https://github.com/openai/tiktoken/blob/main/tiktoken_ext/openai_public.py)也保留了从 r50k、cl100k 到 o200k 的多代正则和词表。把这些模型同今天的公开版本放在一起，可以看到有的团队刻意固定数字的粒度，有的团队选择把字节留作兜底，有的团队改变了词首空格和标点的处理。

| 公开文件 | 普通文本规范化 | 数字处理 | 实测 1234567890 |
|---|---|---|---|
| Qwen3、3.5、3.6 | NFC | 逐位预切 | 1 · 2 · 3 · 4 · 5 · 6 · 7 · 8 · 9 · 0 |
| Mistral Large 3 | 无 | 逐位预切 | 同上 |
| Gemma 4 | 空格替换为 ▁ | 无上述数字正则，开启 byte fallback | 同上 |
| DeepSeek V4 / V4.1 | 空处理链 | 1～3 位，有独立汉字与假名规则 | 123 · 456 · 789 · 0 |
| GPT-OSS | 无 | 1～3 位，区分大小写组合 | 123 · 456 · 789 · 0 |
| GLM-5 / 5.1 | 无 | 1～3 位 | 123 · 45 · 6 · 78 · 9 · 0 |

GLM 这一行很容易猜错。正则允许 456 一起进入 BPE，最后却只留下 45 和 6。预切分规定了最远可以合到哪里，实际能不能合上还要查词表和优先级。反过来，Gemma 4 和 Qwen 在这个数字上的输出相同，形成这个结果的机制却不同。

再输入两种肉眼几乎无法区分的 é。一个用 U+00E9，另一个用 e 加 U+0301。Qwen 的 NFC 把两种写法归一，两个输入都是一个 token。DeepSeek、GLM、GPT-OSS 和 Gemma 4 分别用一个和两个，Mistral 用一个和三个。对检索，统一等价拼写可能很方便。对逐字节还原源文件，原先用的是哪种拼写已经成了无法从归一化文本恢复的信息。

最后看 `byte_fallback`。它在表中大部分模型里为 false，这与它们采用 ByteLevel 并不冲突。字节 BPE 已把字节作为起点。Gemma 4 的 true 表示另一条处理路径，常规符号无法表示时可以退回字节。两种做法都能处理罕见文字，却不保证同一字符消耗相同数量的 token。

### 闭源模型能知道多少

[OpenAI 的公开映射](https://github.com/openai/tiktoken/blob/main/tiktoken/model.py)将 `gpt-5` 映到 `o200k_base`。可以据此复现客户端对普通文本的估算，不能凭这个名称推算服务端所有控制符、路由或实际 embedding 行数。GPT-OSS 的 200019 个可见 ID 也不能移填到 GPT-5 一栏。

[Claude 的计数接口](https://platform.claude.com/docs/en/build-with-claude/token-counting)与 [Gemini 的 countTokens](https://ai.google.dev/gemini-api/docs/tokens) 可以回答一条特定请求占多少 token。仅凭这类接口无法唯一还原合并表与训练语料。Gemma 的开放文件同样不能替 Gemini 回答这些问题。这是下面把对照限定在可下载快照上的原因。

### 同一语料的跨家族对照

这里选取 Universal Dependencies 2.16 测试集的[英文 EWT](https://github.com/UniversalDependencies/UD_English-EWT/blob/r2.16/en_ewt-ud-test.conllu)、[繁体中文 GSD](https://github.com/UniversalDependencies/UD_Chinese-GSD/blob/r2.16/zh_gsd-ud-test.conllu)、[阿拉伯文 PADT](https://github.com/UniversalDependencies/UD_Arabic-PADT/blob/r2.16/ar_padt-ud-test.conllu)，以及 CPython 3.13.0 的 [Lib/ast.py](https://github.com/python/cpython/blob/v3.13.0/Lib/ast.py)。

前三列逐条读取原始 `# text = ` 字段，分别有 2077、500、680 句，每句独立编码，不加入分隔符。最后一列保留换行，整份文件只编码一次。统一用 Hugging Face tokenizers 1.0.0，关闭自动特殊符号，不加载对话模板。下表给出**相同原文所需的 token 总数**，请沿列向下比较。三种语言的语料并非平行译文。

| 模型 | 英文 | 繁体中文 | 阿拉伯文 | Python |
|---|---:|---:|---:|---:|
| UTF-8 字节 | 122626 | 54283 | 238429 | 65254 |
| Qwen3-8B | 30402 | 15654 | 47411 | 14355 |
| Qwen3.5-397B-A17B | 30300 | 13951 | 37722 | 15684 |
| Qwen3.6-27B | 30300 | 13951 | 37722 | 15684 |
| DeepSeek-V4-Pro | 29519 | 14046 | 48576 | 15414 |
| DeepSeek-V4.1-Flash | 29519 | 14046 | 48576 | 15414 |
| GLM-5.1 | 29443 | 17575 | 51791 | 14340 |
| gpt-oss-120b | 28760 | 18142 | 39081 | 14264 |
| gemma-4-31B-it | 30391 | 15239 | 43179 | 17617 |
| Mistral-Large-3 | 31178 | 19415 | 37989 | 15119 |

12 份快照在这些原文上解码后都逐字一致，包括前面使用 NFC 的模型。这和 é 的反例不矛盾，测试集碰巧没有暴露那类差异。它也提醒我们，有限语料上 100% 的往返一致率不能证明所有 Unicode 输入都可逆。

![Qwen 两代分词器的长度差异](../assets/tokenizer-evolution/fig-comparison.svg)

*图 15　以 Qwen3-8B 为基准，负值表示 Qwen3.6-27B 用了更少的 token。每一行比较的是同一份原文。*

Qwen 的基础词表从 151643 项增到 248044 项。英文计数只下降 0.34%，繁体中文下降 10.88%，阿拉伯文下降约 20.44%。轮到 Python 文件，计数却从 14355 增到 15684。对于一份恰好只容纳 15000 个 token 的输入窗口，前者能放下整个文件，后者需要截断。

### 为什么不直接比较 perplexity

假设完全相同的文本共 400 字节。两套模型对各自标准编码路径给出的总负对数似然都是 200 nats，第一套切成 100 个 token，第二套切成 50 个。

| 指标 | 第一套 | 第二套 |
|---|---:|---:|
| 每 token 平均损失 | 2 | 4 |
| Token PPL | 7.39 | 54.60 |
| 每字节比特数 BPB | 0.721 | 0.721 |

计算 BPB 时，将总负对数似然除以 ln(2)，再除以计分文本的 UTF-8 字节数。比较前仍要统一规范化、上下文可见范围、特殊符号和计分区间。两套编码如果连原文都不同，换个分母无法补救。对于可多路径编码的模型，标准切分路径的分数也不等于把所有能生成同一文本的路径概率加总。

这也解释了为什么 [SuperBPE 第 4.1 节](https://arxiv.org/pdf/2503.13423) 在比较不同词表时使用 BPB。若还要比较语言之间的成本，固定字节数也不够。中文的一个常用汉字通常占三个 UTF-8 字节，同一段意思译成另一种语言，原文字节数就会变。[Petrov 等人](https://arxiv.org/abs/2305.15425) 用平行文本研究了这个差异。

[Tokenizer Myths and Where To Find Them（2026）](https://arxiv.org/abs/2611.04215) 给出了另一个简单的检查。把未经训练的模型近似为均匀分布，词表大小为 V，那么每个 token 的代价就是 log₂ V，每字节的代价是 log₂ V 除以平均字节数。此时网络什么也没学，不同 tokenizer 的 BPB 仍可能不同。因此 BPB 可以衡量一套编码与模型合起来的压缩效果，不能单独分离出网络学到了多少。

### 数据与复现

[下载复现包](../assets/tokenizer-evolution/tokenizer-study.zip)。包含 12 个模型的提交号、SHA-256、正则、配置统计和 11 组小样本的 ID 序列，以及四份语料的字节数、计数和往返检查。用 Python 3.11 安装 `tokenizers==1.0.0` 后，在解压目录依次运行 `python measure.py` 和 `python whitespace.py`。脚本使用 curl 下载原始语料及分词文件，不下载模型权重。

### 复现光标实验

下载表中的 DeepSeek-V4.1-Flash 快照，将 tokenizer.json 保存为下方文件名。实测使用 Hugging Face tokenizers 1.0.0，未自动追加特殊符号。例子全是 ASCII，所以可以逐个解码。遇到多字节字符要先拼回完整字节序列。

```python
from tokenizers import Tokenizer

raw = Tokenizer.from_file("DeepSeek-V4.1-Flash.json")
tok = raw.compile() if hasattr(raw, "compile") else raw

s="return user_identifier"
def encode(text):
    return tok.encode(text, add_special_tokens=False).ids

full = encode(s)
for i in range(1, len(s) + 1):
    ids = encode(s[:i])
    assert tok.decode(ids) == s[:i]
    print(i, [tok.decode([j]) for j in ids], ids == full[:len(ids)])
```
