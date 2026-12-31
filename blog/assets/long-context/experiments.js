/* Every control is backed by fixed, local data. The initial view doubles as a static figure. */
((factory) => {
  const lib = factory();
  if (typeof module !== 'undefined' && module.exports) { module.exports = lib; return; }
// Preserve the exact title for copy, search and screen readers while wrapping by phrase.
  const heading=document.querySelector('.blog-detail-title');
  if (heading && document.querySelector('#lc-cost')) {
    const parts = heading.textContent.match(/^(.*?：)(.*?，)(.+)$/u);
    if (parts) {
      heading.classList.add('lc-heading');
      heading.replaceChildren(...parts.slice(1).map(part=>{
        const phrase=document.createElement('span');
        phrase.textContent=part;
        return phrase;
      }));
    }
  }
  // Open a folded table when arriving from a figure link.
  function revealPanel(){
    if (!/^#lc-[a-z-]+$/.test(location.hash)) return;
    const target=document.getElementById(location.hash.slice(1));
    const panel=target?.closest('details');
    if(!panel) return;
    panel.open=true;
    requestAnimationFrame(()=>{
      if(location.hash==='#'+target.id)target.scrollIntoView({block:'start',behavior:'instant'});
    });
  }
  window.addEventListener('hashchange',revealPanel);
  window.addEventListener('load',revealPanel,{once:true});
  for (const el of document.querySelectorAll('[data-lc]')) {
    const name = el.dataset.lc;
    const cfg = lib.figures[name];
    if (!cfg) continue;
    const state = Object.fromEntries(cfg.controls.map(([k,,values])=>[k,String(values[0][0])]));
    const body = el.querySelector('.lc-content');
    function render() {
      for (const b of el.querySelectorAll('[data-set]')) {
        b.setAttribute('aria-pressed', String(state[b.dataset.set] === b.dataset.val));
      }
      body.innerHTML = cfg.draw(state);
    }
    el.addEventListener('click', e => {
      const button = e.target.closest('button[data-set]');
      if (!button || !el.contains(button)) return;
      state[button.dataset.set] = button.dataset.val;
      render();
    });
    el.querySelectorAll('[data-lc-controls]').forEach(group => { group.hidden=false; });
  }
})(() => {
  'use strict';
  const D = {
  "paper": "https://arxiv.org/pdf/2612.47059v2",
  "qwen": {
    "head_dim": 128,
    "q": 32,
    "kv": 8,
    "layers": 36,
    "draft": 5,
    "bpe": 2,
    "sink": 16,
    "local": 512,
    "far": 496,
    "period": 131072
  },
  "mla": {
    "layers": 3,
    "dim": 576,
    "bytes": 2
  },
  "qwen5": {
    "4": {
      "base": 2.61,
      "joint": 2.2,
      "jmass": 1.23,
      "amass": 24.03,
      "random": 2.03,
      "nores": 2.17,
      "nomarkov": 2.07,
      "jdrop": -0.002,
      "adrop": 0.57,
      "near": 0.44,
      "head": 0.53
    },
    "8": {
      "base": 2.65,
      "joint": 2.32,
      "jmass": 4.19,
      "amass": 29.08,
      "random": 2.17,
      "nores": 2.05,
      "nomarkov": 2.15,
      "jdrop": -0.001,
      "adrop": 0.47,
      "near": 0.59,
      "head": 0.5,
      "by_task": [
        3.62,
        2.39,
        3.22,
        2.36,
        2.11
      ],
      "order": [
        "RULER",
        "MRCR",
        "AgentLongBench",
        "MemoryAgentBench",
        "BFCL-v3"
      ]
    },
    "source": "Tables 2,4,8. 5-Bench, T=0, stride=1. mass in first block final draft layer (%) and paired changes in tokens, not differences of rounded means."
  },
  "latency": {
    "source": "Table 10 + Appendix C, Qwen3-8B 5-Bench, B=1, greedy. CUDA events, ms/round. Totals independently rounded. '-' means included elsewhere or absent, not necessarily zero work.",
    "components": [
      "selector",
      "append",
      "near",
      "far_or_fetch",
      "backbone",
      "markov",
      "verify",
      "other"
    ],
    "rows": {
      "bf": {
        "name": "Bifocal-Anchor",
        "v": [
          0.19,
          0.1,
          0.08,
          0.13,
          1.55,
          0.49,
          15.57,
          0.12
        ],
        "total": 18.24
      },
      "gpu": {
        "name": "HiDraft · GPU",
        "v": [
          0.19,
          0.22,
          0.33,
          null,
          1.54,
          0.5,
          15.43,
          0.1
        ],
        "total": 18.31
      },
      "host": {
        "name": "HiDraft · 主存",
        "v": [
          0.2,
          0.29,
          0.33,
          1.73,
          1.54,
          0.5,
          15.43,
          0.12
        ],
        "total": 20.13
      },
      "ds": {
        "name": "DSpark",
        "v": [
          null,
          0.22,
          0.33,
          null,
          1.54,
          0.49,
          15.41,
          0.12
        ],
        "total": 18.11
      },
      "ar": {
        "name": "自回归",
        "v": [
          null,
          null,
          null,
          null,
          null,
          null,
          14.87,
          0.06
        ],
        "total": 14.93
      }
    },
    "uninstrumented": [
      {
        "s": 1,
        "ms": 18.17,
        "tok_s": 145.71
      },
      {
        "s": 4,
        "ms": 18.05,
        "tok_s": 141.38
      }
    ],
    "ratios_vs": {
      "gpu": 1.0261,
      "host": 1.1277,
      "dspark": 1.1317
    }
  },
  "init": {
    "source": "Table 5 and §5.2. Per-GPU concurrency, output limit 128 tokens, input 130560. Initialization latency after target prefill, ms at 128K.",
    "bf": 2.38,
    "gpu": 75.17,
    "full": 85.17,
    "admitted": {
      "56": [
        3,
        2,
        3
      ],
      "112": [
        6,
        5,
        6
      ]
    }
  },
  "serving": {
    "50": {
      "aB": 72,
      "a": 11062.64,
      "bSame": 11162.76,
      "bB": 96,
      "b": 12553.88,
      "hostB": 96,
      "host": 11090.3,
      "ar": 7670.3,
      "pinned": 177.4,
      "s4same": 11075.7,
      "s4max": 12559.43
    },
    "55": {
      "aB": 80,
      "a": 11095.85,
      "bSame": 11081.96,
      "bB": 96,
      "b": 12693.1,
      "s4same": 11601.78,
      "s4max": 12613.6
    },
    "70": {
      "aB": 96,
      "a": 12134.41,
      "bSame": 12674.26,
      "bB": 96,
      "b": 12674.26,
      "hostB": 96,
      "host": 11193.33,
      "s4same": 12353.31,
      "s4max": 12353.31
    },
    "source": "Table 1 and Appendix D. PublicLong-64, LongCat-Flash-Lite, 8 GPUs DP8+EP8, no retractions. Reported decode tokens/s for steps 11–60. a=GPU HiDraft, b=Bifocal, s=1. 0.70 same B across both comparisons. s4same, s4max use stride=4 for Bifocal only."
  },
  "budget": {
    "source": "Table 12. LongCat-Flash-Lite MLA, DP8+EP8. No extra training. Reported means for 5-Bench, 3-Long. No latency supplied for the sweep. P8 is trimmed to 496 slots. Table 12 caption gives more precise paired increments from P8 on 3-Long. Time margins are illustrative proxies only.",
    "pages": [
      0,
      2,
      4,
      8,
      16,
      32
    ],
    "slots": [
      0,
      128,
      256,
      496,
      1024,
      2048
    ],
    "five": [
      2.99,
      5.5,
      5.61,
      5.64,
      5.65,
      5.65
    ],
    "three": [
      2.46,
      2.71,
      2.75,
      2.78,
      2.81,
      2.82
    ],
    "three_paired": {
      "16": 0.026,
      "32": 0.033
    }
  },
  "toy": {
    "target": [
      0.2,
      0.5,
      0.3
    ],
    "keys": [
      [
        [
          5,
          0
        ],
        [
          0,
          5
        ]
      ],
      [
        [
          4,
          4
        ],
        [
          3,
          3
        ]
      ]
    ],
    "values": [
      0,
      1
    ],
    "note": "Two teaching examples, not model observations. Page scores omit the common scale; values are 0 on page A and 1 on B.",
    "length": {
      "ar_ms": 10,
      "draft_ms": 2,
      "candidates": [
        0,
        1,
        2,
        4,
        8,
        15
      ]
    },
    "layout": {
      "selected": 496,
      "slots": 64,
      "bytes": 1024
    },
    "proposal": [
      0.6,
      0.3,
      0.1
    ]
  }
};
  const figures = {};
  const fig=(name,title,controls,draw)=>{figures[name]={title,controls,draw}};
  const fmt=(n,d=0)=>n.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
  const signed=(n,d=1)=>(n>0?'+':n<0?'−':'')+fmt(Math.abs(n),d);
  const pc=(x,d=1)=>fmt(x*100,d)+'%';
  const note=(s)=>`<div class="lc-note">${s}</div>`;
  const key=(s,t='base')=>`<span class="lc-key lc-${t}">${s}</span>`;
  const cell=(heading,value,unit='',tone='base')=>`<div class="lc-cell lc-${tone}"><span>${heading}</span><b>${value}</b>${unit?`<small>${unit}</small>`:''}</div>`;
  const grid=(...s)=>`<div class="lc-grid" style="--cols:${s.length}">${s.join('')}</div>`;
  const band=items=>`<div class="lc-band" aria-hidden="true">${items.map(([n,t])=>n<=0?'':`<i class="lc-${t}" style="flex:${n}"></i>`).join('')}</div>`;
  const group=(k,label,options)=>[k,label,options];
  const lengths=[['128','128K'],['64','64K'],['32','32K'],['8','8K']];
  const ref=(k,label='长度')=>group(k,label,lengths);

  fig('verify','草稿猜错后，还能保留几步？',[
    group('mode','目标模型的判断',[['two','第三处不符'],['zero','第一处不符'],['four','全部通过']])
  ],({mode})=>{
    const k={two:2,zero:0,four:4}[mode];
    const tok=['url',', ', 'timeout', '='];
    const boxes=tok.map((s,j)=>`<div class="lc-token lc-${j<k?'green':j===k?'rust':'muted'}"><span>${s}</span><small>${j<k?'通过':j===k?'拒绝':'作废'}</small></div>`).join('');
    const extra={zero:'path',two:'timeout_ms',four:'30'}[mode];
    return `<div class="lc-prefix">已有前缀　<code>client.fetch(</code></div><div class="lc-tokens">${boxes}</div>
      <div class="lc-code"><span>本轮输出</span><samp>${tok.slice(0,k).join('')}<b>${extra}</b></samp></div>`+
      note(k===4?'四个候选都通过，验证的最后一行还能生成一个新 token。本轮共推进 5 个位置。':
      `连续通过 ${k} 个，目标补上 <strong>${extra}</strong>。后面 ${3-k} 个位置按旧前缀算出，全部作废。本轮共推进 ${k+1} 个位置。`);
  });

  // One fixed prefix, one token. Work in expected counts per 100 trials.
  const words=['A','B','C'];
  function resample(rule){
    const target=D.toy.target.map(x=>Math.round(100*x)), proposed=D.toy.proposal.map(x=>Math.round(100*x));
    const kept=target.map((x,i)=>Math.min(x,proposed[i]));
    const gap=target.map((x,i)=>x-kept[i]), rejected=gap.reduce((a,b)=>a+b,0);
    const add=rule==='gap'?gap:target.map(x=>x*rejected/100);
    const final=add.map((x,i)=>x+kept[i]);
    return {target,proposed,kept,gap,rejected,add,final};
  }
  function rejectionInput(){
    const {target,proposed,kept,gap}=resample('gap');
    const line=(name,v,c='')=>`<tr class="${c}"><th scope="row">${name}</th>${v.map(n=>`<td>${n}</td>`).join('')}</tr>`;
    return `<div class="lc-rinput"><div class="lc-fine">同一前缀抽 100 次，表中为期望次数。</div>
      <table class="lc-sheet lc-reject" aria-label="100 次采样中各个词的期望次数"><thead><tr><th scope="col">次数</th>${words.map(w=>`<th scope="col">${w}</th>`).join('')}</tr></thead>
      <tbody>${line('目标需要',target)}${line('草稿提议',proposed,'lc-overA')}${line('直接接受',kept)}${line('还缺',gap,'lc-deficit')}</tbody></table>
      <div class="lc-rnew">A 被拒了 40 次。<strong>这 40 次怎么补？</strong></div></div>`;
  }
  fig('sample','拒绝后按目标重抽，会怎样？',[
    group('rule','重抽规则',[['target','按目标重抽'],['gap','只补缺口']])
  ],({rule})=>{
    const {target,kept,add,final}=resample(rule);
    const rows=words.map((word,i)=>{
      const diff=final[i]-target[i],label=diff===0?'正好':(diff>0?'多 ':'少 ')+Math.abs(diff);
      return `<div class="lc-rout">
        <b>${word}</b><div class="lc-rbar" aria-hidden="true">
        <i style="width:${kept[i]/.5}%"></i><i style="width:${add[i]/.5}%"></i>
        <span style="left:${target[i]/.5}%"></span></div>
        <span class="lc-add">${kept[i]} + ${add[i]} = <b>${final[i]}</b></span>
        <b class="${diff===0?'lc-match':'lc-off'}">${label}</b></div>`
    }).join('');
    return `<div class="lc-legend">${key('直接接受','blue')}${key('重抽补入','gold')}<span class="lc-aim">目标次数</span></div>
      <div class="lc-routset">${rows}</div>`+
      note(rule==='gap'?'A 已经够了，B 和 C 各差 20 次。被拒后只在 B、C 之间各以 50% 的概率重抽，最终分布回到 <strong>20%、50%、30%</strong>。':
      '按目标分布重抽，A 又分到 40 × 20% = <strong>8 次</strong>。A 的概率从目标的 20% 变成 28%，C 只剩 22%。');
  });

  fig('quest','上界最高的页，权重也最高吗？',[
    group('q','查询向量',[['1','(1, 1)'],['-1','(1, −1)']]),
    group('n','读几页',[[1,'只读上界最高页'],[2,'读两页']])
  ],({q,n})=>{
    const Q=[1,+q],P=D.toy.keys.map((keys,i)=>{
      const dots=keys.map(k=>k[0]+k[1]*Q[1]);
      const bound=Q.reduce((s,x,j)=>s+Math.max(...keys.map(k=>x*k[j])),0);
      return {i,dots,bound,mass:dots.reduce((s,d)=>s+Math.exp(d),0),keys};
    });
    const picked=P.slice().sort((a,b)=>b.bound-a.bound).slice(0,+n);
    const total=P[0].mass+P[1].mass;
    const out=entries=>entries.reduce((s,x)=>s+D.toy.values[x.i]*x.mass,0)/entries.reduce((s,x)=>s+x.mass,0);
    const line=(title,fn)=>`<tr><th scope="row">${title}</th>${P.map(x=>'<td>'+fn(x)+'</td>').join('')}</tr>`;
    const heading=x=>`<th scope="col" class="${picked.includes(x)?'lc-kept-page':'lc-bad-page'}">${'AB'[x.i]} 页 · ${picked.includes(x)?'读取':'跳过'}</th>`;
    return `<table class="lc-sheet lc-quest" aria-label="逐页对照点积上界与两个真实点积"><thead><tr><th scope="col">比较项</th>${P.map(heading).join('')}</tr></thead>
      <tbody>${line('两个 Key',x=>x.keys.map(k=>'<span>('+k.join(', ')+')</span>').join(' '))}
      ${line('点积上界',x=>'<b>'+x.bound+'</b>')}${line('实际点积',x=>x.dots.join('、').replace('-','−'))}</tbody></table>
      <div class="lc-qmass">完整 softmax 下两页的权重</div>
      ${band(P.map(x=>[x.mass,x.i?'gold':'blue']))}
      <div class="lc-qsplit"><b>A 页　${pc(P[0].mass/total)}</b><b>B 页　${pc(P[1].mass/total)}</b></div>
      <div class="lc-qcompare"><span>完整输出 <b>${out(P).toFixed(3)}</b></span><span>${+n===1?'只读 A':'读两页'} <b>${out(picked).toFixed(3)}</b></span></div>`+
      note(+n===2?'两页都读，输出与完整计算一致。此时没有省下 KV 读取。':+q===1?'A 页的上界是 10，最大点积只有 5。只读 A 页会漏掉 <b>91.9%</b> 的权重。':'查询的第二维变号后，A 页的上界可以取到。跳过 B 页只损失 '+pc(P[1].mass/total)+' 的权重。');
  });

const MiB=1024**2,GiB=1024**3;
  function capacity(k,pool) {
    const c=D.qwen;
    const L=k*1024,per=2*c.kv*c.head_dim*c.bpe;
    const T=per*L*c.layers, F=per*L*c.draft,R=per*(c.sink+c.local)*c.draft;
    const g=M=>M/GiB;
    return {T,F,R,slots:[0,F,R].map(d=>Math.floor(pool/g(T+d)))};
  }
  fig('capacity','加入草稿后，还能容纳几条请求？',[ref('k'),group('pool','可用 KV 池',[[56,'56 GiB'],[112,'112 GiB']])],({k,pool})=>{
    const {T,F,R,slots}=capacity(+k,+pool), sz=n=>fmt(n/GiB,2)+' GiB';
    const plan=(i,d,name)=>`<div class="lc-plan"><div><b>${name}</b><strong>${slots[i]} 路</strong></div>
      <div class="lc-band" aria-hidden="true" style="--pitch:${100*(T+d)/(pool*GiB)}%">
        ${Array.from({length:slots[i]},()=>`<i class="lc-blue" style="flex:${T}"></i>`+(d?`<i class="lc-gold" style="flex:${d}"></i>`:'')).join('')}<i class="lc-empty" style="flex:${pool*GiB-slots[i]*(T+d)}"></i>
      </div>
      <small>单路 ${sz(T+d)}　·　池内余 ${sz(pool*GiB-slots[i]*(T+d))}</small></div>`;
    return `<div class="lc-legend">${key('目标 KV','blue')}${key('私有草稿 KV','gold')}${key('剩余空间','empty')}</div>`+
      plan(0,0,'仅目标模型')+plan(1,F,'草稿存完整历史')+plan(2,R,'草稿只存 528 个位置')+
      note(`草稿从 <strong>${sz(F)}</strong> 降到 <strong>${fmt(R/MiB,2)} MiB</strong>。私有部分减少 ${pc(1-R/F,1)}，两份 KV 相加后减少 ${pc((F-R)/(T+F),1)}。${slots[2]>slots[1]?'按容量能多放 '+(slots[2]-slots[1])+' 路。':'省下的空间还放不下另一条同长度请求。'}`);
  });

  function positions(t) {
    const {sink,local,far}=D.qwen;
    const start=Math.min(sink,t),recent=Math.min(local,t-start),eligible=t-start-recent;
    return {start,recent,eligible,pick:Math.min(eligible,far),end:t-recent};
  }
  fig('ring','草稿能看到多少历史？',[
    group('t','已提交的位置数',[[2000,'2,000'],[528,'528'],[529,'529'],[1024,'1,024'],[131072,'128K']])
  ],({t})=>{
    const {start,recent,eligible,pick,end}=positions(+t),total=start+recent+pick;
    const show=(label,a,n,tone)=>`<div class="lc-ring-row lc-${tone}">${key(label,tone)}<span>${fmt(a)}</span><span>${fmt(n)}</span></div>`;
    const idx=eligible===1?'第 16 号位置刚滑出最近窗口。':eligible?`第 16 至 ${fmt(end-1)} 号位置在最近窗口以外，可从目标缓存里选取。`:'开头和最近窗口已经覆盖全部历史，无须借读。';
    const extra=+t===2000?'假如接口定义在第 700 号位置，它已经滑出最近窗口。只有被选中，草稿才能再看到它。':+t===529?'草稿仍然只存 528 个位置，第 529 个名额来自对目标缓存的借读。':+t===1024?'恰好可读完中间的 496 个位置。再多一个，就得开始取舍。':+t===131072?'此时有 '+fmt(eligible)+' 个中间位置竞争 496 个名额，草稿仍只常驻 528 个位置。':'';
    return `<div class="lc-master">${idx}</div>
      <div class="lc-ring-row lc-ring-label"><span>历史分区</span><span>目标留存</span><span>草稿可见上限</span></div>
      ${show('开头',start,start,'blue')}${show('中间',eligible,pick,'green')}${show('最近',recent,recent,'blue')}
      <div class="lc-ring-row lc-total"><b>合计</b><span>${fmt(+t)}</span><span>${fmt(total)}</span></div>
      <div class="lc-div lc-fine">草稿可见历史　·　上限 1,024 个位置</div>
      <div class="lc-occupy" aria-hidden="true">${[[start,'blue'],[pick,'green'],[recent,'blue']].map(([u,tone])=>u?`<i class="lc-${tone}" style="width:${u*100/1024}%"></i>`:'').join('')}</div>
      <div class="lc-legend">${key('私有 '+fmt(start+recent),'blue')}${key('借读 '+fmt(pick),'green')}${key('未用 '+fmt(1024-total),'empty')}</div>`+
      (extra?note(extra):'');
  });

  fig('merge','两段的输出能直接平均吗？',[
    group('delta','近端 Λ 减远端 Λ',[[4,'+4'],[2,'+2'],[0,'0'],[-2,'−2'],[-4,'−4']])
  ],({delta})=>{
    const far=1/(1+Math.exp(+delta));
    return `<div class="lc-pipes">
      <div class="lc-blue"><strong>近端和当前块</strong><span>分段输出 0</span><small>连续读取</small></div>
      <div class="lc-green"><strong>远端历史</strong><span>分段输出 1</span><small>按索引读取</small></div></div>
      <div class="lc-merge">↘　按各自权重合并　↙</div>
      ${band([[1-far,'blue'],[far,'green']])}
      <div class="lc-legend">${key('近端和当前块 '+pc(1-far),'blue')}${key('远端 '+pc(far),'green')}</div>`+
      note(`0 × ${pc(1-far)} ＋ 1 × ${pc(far)} ≈ <b>${far.toFixed(3)}</b>。${+delta===0?'两边的分母一样大，此时才可以简单平均。':'简单平均会得到 0.500。'}`);
  });

function burden(steps,batch) {
    const c=D.qwen, n=c.period, kv=n*c.layers*2*c.kv*c.head_dim*c.bpe;
    return {n,steps,batch,live:kv*batch,reads:kv*steps*batch,fits:kv*batch<=56*GiB};
  }
  fig('estimate','128K 提示的容量和累计读取量',[
    group('steps','后续解码步数',[[128,'128 步'],[32,'32 步'],[512,'512 步']]),
    group('batch','并发请求数',[[1,'1 路'],[2,'2 路'],[4,'4 路']])
  ],({steps,batch})=>{
    const x=burden(+steps,+batch), single=x.live/(GiB*x.batch);
    const vol=x.reads>=1024*GiB?fmt(x.reads/(1024*GiB),2)+' TiB':fmt(x.reads/GiB)+' GiB';
    return grid(cell('提示 KV 占用',fmt(x.live/GiB)+' GiB','全部请求合计','blue'),cell('累计读取',vol,'后续解码合计','green'))+
      `<div class="lc-div lc-fine">${single} GiB × ${batch} 路 = ${fmt(x.live/GiB)} GiB<br>${fmt(x.live/GiB)} GiB × ${steps} 步 = ${vol}</div>`+
      note(x.fits?`56 GiB 的 KV 池能放下这些提示。每条请求的原提示占用不随输出长度变化，累计读取量随步数增加。`:`原提示所需容量已超过 56 GiB 的预算 ${fmt(x.live/GiB-56)} GiB。这里估算的是总需求，四条请求无法同时放入该池。`);
  });

function choices(a,c){
    const toy=D.toy.length;
    return toy.candidates.map(m=>{
      const tau=(1-a**(m+1))/(1-a);
      const ms=toy.ar_ms+(m?toy.draft_ms+c*m:0);
      return {m,tau,ms,rate:tau*1000/ms};
    });
  }
  fig('length','一轮验证几个候选最快？',[
    group('alpha','条件接受率',[[60,'60%'],[35,'35%'],[85,'85%']]),
    group('cost','每多验一个的增量耗时',[[.65,'0.65 ms'],[.15,'0.15 ms'],[2,'2.00 ms']])
  ],({alpha,cost})=>{
    const rows=choices(+alpha/100,+cost);
    const best=rows.reduce((v,w)=>v.rate>=w.rate?v:w),last=rows[rows.length-1];
    return `<div class="lc-fine">估算速度（0–500 token/s）。虚线标出逐个生成的基准速度，星号表示最快的一档。</div>
    <div class="lc-curve lc-speed">${rows.map(r=>`<div class="lc-cpoint lc-${r===best?'green':!r.m?'gold':'blue'}"><span>${r.m?r.m+' 个':'逐个生成'}</span><i aria-hidden="true"><b style="width:${r.rate/5}%"></b></i><strong>${fmt(r.rate,1)}</strong></div>`).join('')}</div>`+
      note(`这几档中，<strong>${best.m?'每轮提议 '+best.m+' 个':'不用草稿'}</strong>最快。${best.m?'平均推进 '+fmt(best.tau,2)+' 个位置，用时 '+fmt(best.ms,2)+' ms。':'猜错得太早，省下的计算时间抵不过起草和验证的额外开销。'}${best!==last?'提议 15 个时，平均推进 '+fmt(last.tau,2)+' 个位置，整轮用时 '+fmt(last.ms,2)+' ms。':'这里的条件接受率很高，多验一个候选的时间又很短。'}`);
  });

  function moved(pages,unit) {
    const s=D.toy.layout, read=s.selected*s.bytes;
    const transfer=unit==='whole'?s.slots*pages*s.bytes:read;
    return {read,transfer,ratio:transfer/read};
  }

// Every bar starts at zero. One percentage point is one twentieth of
  // the chart width, including a negative margin for the 80-request case.
  function comparePool(pool,s){
    const d=D.serving[pool], stride=Number(s);
    const both=d.aB===d.bB;
    const entry=(r,b,n)=>({label:n,rate:r,b,percent:100*(r/d.a-1)});
    const matched=entry(stride===4?d.s4same:d.bSame,d.aB,both?'两者均为':'同并发');
    const upper=entry(stride===4?d.s4max:d.b,d.bB,'按上限');
    return {both,base:d.a,B:d.aB,matched,upper};
  }
  fig('throughput','并发上限如何影响吞吐？',[
    group('s','Bifocal 刷新索引',[['1','每轮一次'],['4','每四轮一次']])
  ],({s})=>{
    const line=(row,tone)=>{
      const {percent:x}=row,left=100*(2+Math.min(0,x))/20,width=100*Math.abs(x)/20;
      return `<div class="lc-gains-row lc-${x<0?'rust':tone}">
        <span>${row.label} <b>${row.b} 路</b></span>
        <div class="lc-gain-track" aria-hidden="true"><i style="left:${left}%;width:${width}%"></i></div>
        <strong>${signed(x,2)}%</strong></div>`;
    };
    const poolRows=pool=>{
      const {B,matched,upper,both}=comparePool(pool,s);
      return `<div class="lc-gains-set"><div class="lc-gain-label"><b>池比例 ${(+pool/100).toFixed(2)}</b><span>HiDraft　${B} 路</span></div>
      ${line(matched,'blue')}${both?'':line(upper,'green')}</div>`;
    };
    return `<div class="lc-gains"><div class="lc-fine">Bifocal 相对 GPU 版 HiDraft 的吞吐变化</div>
      <div class="lc-gains-row lc-gains-axis"><span>Bifocal 并发</span>
      <div>${[0,5,10,15].map(t=>`<span style="left:${(2+t)*100/20}%">${t}%</span>`).join('')}</div><span>增幅</span></div>
      ${[50,55,70].map(poolRows).join('')}</div>`+
      note(+s===1?'池比例 0.55 时，80 路的吞吐几乎持平。Bifocal 增至 96 路，吞吐比 80 路的 HiDraft 高 <b>14.40%</b>。':'池比例 0.55 时，80 路下的增幅变成 <b>4.56%</b>。池比例 0.70 时，两者都能跑到 96 路，两种比较合成一行。');
  });

  function render(name) {
    const {title,controls,draw} = figures[name];
    const initial=Object.fromEntries(controls.map(([k,,values])=>[k,String(values[0][0])]));
    const ordered=(k,v)=>['k','alpha','t','cost','steps','batch','delta'].includes(k)?v.slice().sort((a,b)=>Number(a[0])-Number(b[0])):v;
    const buttons=controls.map(([k,label,values])=>`<div class="lc-choice" role="group" aria-label="${label}"><span>${label}</span><div>${ordered(k,values).map(([val,txt])=>`<button type="button" data-set="${k}" data-val="${val}" aria-pressed="${String(val)===initial[k]}">${txt}</button>`).join('')}</div></div>`).join('');
    return `<div class="lc-panel" data-lc="${name}"><div class="lc-title">${title}</div>${name==='sample'?rejectionInput():''}<div data-lc-controls hidden>${buttons}</div><div class="lc-content" aria-live="polite" aria-atomic="true">${draw(initial)}</div></div>`;
  }
  return {figures,render,data:D,capacity,positions,choices,moved,burden,resample,comparePool};
});
