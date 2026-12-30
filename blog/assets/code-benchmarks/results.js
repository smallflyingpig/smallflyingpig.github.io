/* The data index is local. No network requests are needed to browse or export. */
(() => {
  'use strict';
  const {examples, sources, fields, tokens, rows} = codeBenchmarks;
  const markers = new Map(examples.filter(e=>e.canary).map(e=>[e.benchmark,e]));
  const data = rows.map(row => Object.fromEntries(fields.map((key, i) => [key, tokens[row[i]]])));
  const $ = id => document.getElementById(id);
  const elements = ['level','source','evidence','benchmark','snapshot','metric','query'];
  const controls = elements.map($);
  const defaults = {benchmark:'Terminal-Bench-Science', snapshot:'0.1 官方榜', metric:'解决率'};
  const modes = ['scores', 'examples', 'models'];
  const labels = {
    L1:'局部补全', L2:'程序语义', L3:'独立求解', L4:'跨文件引用', L5:'代码修改',
    L6:'长程工作流', 'L6.1':'通用终端', 'L6.2':'长程软件工程', 'L6.3':'数据与训练',
    'L6.4':'科学计算', 'L6.5':'科研复现', L7:'开放式研究', 'L7.1':'规律重发现', 'L7.2':'方法探索', 'L7.3':'开放后续研究'
  };
  const names = [...new Set(examples.map(e => e.benchmark))];
  const unique = (items,key) => [...new Set(items.map(r => r[key]))];
  const perPage = 24;
  let mode, subset, page = 0, ordering = 0;
  const base = r => r.benchmark;
  const isLimited = r => ['题型说明','未公开原题','官方任务说明'].includes(r.evidence);
  const related = {
    'Terminal-Bench-Science':'ScienceAgentBench',
    Natural2Code:'HumanEval / HumanEval+', 'OpenAI PRs':'SWE-bench-Live',
    CursorBench:'DeepSWE', 'Expert-SWE':'FrontierSWE', 'Rakuten-SWE-Bench':'SWE-Lancer',
    'Kimi Code Bench':'SWE-Marathon', NL2Repo:'NL2Repo-Bench', CoBench:'SWE-bench',
    'KernelGen 1P':'KernelBench', NanoGPT:'RE-Bench', 'LongCat AppDev':'Vision2Web'
  };
  const norm = s => s.toLowerCase().normalize('NFKC').replace(/[\s._·/–—-]/g,'');
  const alias = s => s.replace(/terminal-bench-science/ig,'TB-Science Terminal Bench for Science Terminal-Bench-Science')
    .replace(/terminal-bench$/ig,'Terminal Bench TB').replace(/livecodebench/ig,'LiveCodeBench LCB');
  const search = (haystack, needle) => needle.trim().toLowerCase().split(/\s+/).every(t => norm(haystack).includes(norm(t)));
  const make = (tag, text, cls) => {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  };
  function link(label, url) {
    const a = make('a', label+' ↗');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return a;
  }
  function button(label, fn) {
    const b = make('button', label);
    b.type = 'button'; b.onclick = fn;
    return b;
  }
  function setOptions(id, opts, selected) {
    const select = $(id);
    select.replaceChildren(...opts.map(o => Array.isArray(o) ? new Option(o[1],o[0]) : new Option(o,o)));
    if ([...select.options].some(o => o.value === selected)) select.value = selected;
    select.title = select.selectedOptions[0]?.text || '';
  }
  function inLevel(r) {
    const l = $('level').value;
    return !l || r.level === l || r.level.startsWith(l+'.');
  }
  function fillSources(url) {
    const select = $('source');
    select.replaceChildren(new Option('全部资料',''));
    for (const type of unique(sources,'type')) {
      const opt = make('optgroup'); opt.label=type;
      opt.append(...sources.filter(s=>s.type===type).map(s=>new Option(s.title,s.source)));
      select.append(opt);
    }
    if (sources.some(s=>s.source===url)) select.value=url;
    select.title=select.selectedOptions[0].text;
  }
  function configure(state={}) {
    mode = modes.includes(state.mode) ? state.mode : 'scores';
    const reading = mode === 'examples', scores = mode === 'scores';
    for (const key of modes) $(key).setAttribute('aria-pressed',String(key === mode));
    $('control').dataset.mode = mode;
    $('chooseBench').hidden = reading;
    $('chooseEvidence').hidden = !reading;
    $('chooseSource').hidden = mode !== 'models';
    fillSources(mode==='models' ? state.source : '');
    $('evidence').value = ['limited','located'].includes(state.evidence) ? state.evidence : '';
    $('chooseVersion').hidden = $('chooseMetric').hidden = $('sort').hidden = !scores;
    $('queryLabel').textContent = reading ? '搜索评测、题目、验收或出处' : '筛选模型或框架';
    $('query').placeholder = reading ? '例如  科学计算、C#、TB-Science、工单' : '例如  Qwen、Opus、Codex';
    $('query').value = state.query || '';
    setOptions('level', [['','全部层次'],...Object.entries(labels).map(([l,t]) => [l,l+'  '+t])],state.level);
    const source = $('source').value;
    const allowed = source ? new Set(data.filter(r=>r.source===source).map(base)) : null;
    const benches = unique(examples.filter(e=>inLevel(e) && (!allowed || allowed.has(base(e)))),'benchmark');
    const wanted = state.benchmark === 'TB-Science' ? defaults.benchmark : state.benchmark;
    const benchOptions = benches.map(n => [n, ($('level').value ? '' : examples.find(e=>base(e)===n).level+'   ')+n]);
    if (!scores) benchOptions.unshift(['','全部评测']);
    setOptions('benchmark', benchOptions, wanted ?? (scores ? defaults.benchmark : ''));
    const pool = data.filter(r=>base(r) === $('benchmark').value);
    const snapshots = unique(pool,'snapshot');
    const best = snapshots.find(s=>s.includes('官方榜'));
    setOptions('snapshot',snapshots,state.snapshot || best);
    const metrics = unique(pool.filter(r=>r.snapshot === $('snapshot').value),'metric');
    const first = metrics.find(t=>/^(解决率|得分|平均 pass@1|.*-Average-(EM|pass@1)|全部通过|平均分|总分|综合 RADS|功能验收率 FAR|严格三关全部通过)$/.test(t));
    setOptions('metric',metrics,state.metric || first);
    ordering = [1,2].includes(+state.sort) ? +state.sort : 0;
    if (!scores) ordering = 0;
    $('shortcuts').replaceChildren();
    $('shortcuts').hidden = scores;
    if (!scores) {
      const options = reading ? ['近邻','工单','科学计算','写测试','重现','未公开原题'] : ['Qwen','DeepSeek','LongCat','Kimi','Claude','Gemini','GPT-6','GLM'];
      $('shortcuts').append('试试', ...options.map(q => button(q,()=>{ $('query').value=q; refresh(); })));
    }
    refresh(Math.max(0,(parseInt(state.page,10)||1)-1));
  }
  function state() {
    const o = {mode};
    for (const input of controls) if (!input.parentElement.hidden && input.value) o[input.id] = input.value;
    if (ordering) o.sort = ordering;
    if (page) o.page = page+1;
    return o;
  }
  function save(push=false) {
    const url = new URL(location.href);
    url.search = new URLSearchParams(state()).toString();
    try { history[push ? 'pushState':'replaceState']({},'',url); } catch { /* Some local WebViews prohibit history changes. */ }
  }
  function goToScores(r) {
    save(true);
    configure({mode:'scores',level:$('level').value,benchmark:r.benchmark,snapshot:r.snapshot,metric:r.metric});
    $('reader').scrollIntoView();
  }
  function sample(e,interactive) {
    const article = make('article',null,'case');
    const tag = make('div',null,'tagline');
    const priv = isLimited(e);
    tag.append(make('strong',e.level+'  '+e.benchmark),make('span',e.locator),
      make('small',e.evidence,priv?'private':''),link(priv?'披露出处':'查看出处',e.source));
    article.append(tag);
    const detail = make('div',null,'case-body');
    for (const [k,v] of [[priv?'已知范围':'任务',e.task],[priv?'披露边界':'验收',e.check]]) {
      const p = make('p');
      p.append(make('b',k),v);
      detail.append(p);
    }
    article.append(detail);
    if (e.publication_notice) article.append(make('p',e.publication_notice,'aside'));
    if (priv && related[e.benchmark]) {
      const other = related[e.benchmark];
      const p = make('p','可对照另一套评测的公开案例　','aside');
      const a = make('a',other+' →');
      a.href='?benchmark='+encodeURIComponent(other);
      p.append(a); article.append(p);
    }
    if (interactive) article.append(button('对照这组成绩 →',()=>goToScores(e)));
    return article;
  }
  function refresh(want=0) {
    const b = $('benchmark').value, q = $('query').value;
    const scores = mode === 'scores', reading = mode === 'examples';
    if (reading) {
      const kind = $('evidence').value;
      subset = examples.filter(e => inLevel(e) && (!kind || isLimited(e) === (kind === 'limited')) &&
        search(alias(Object.values(e).join(' ')),q));
    } else {
      const source = $('source').value;
      subset = data.filter(r => inLevel(r) && (!source || source===r.source) && (!b || base(r) === b) &&
        (!scores || (r.snapshot === $('snapshot').value && r.metric === $('metric').value)) &&
        search([r.model_or_system,r.harness].join(' '),q));
    }
    if (ordering) subset.sort((a,b)=>(ordering===1?-1:1)*(Number(a.value)-Number(b.value)));
    $('sort').textContent = ['按数值降序','按数值升序','恢复原顺序'][ordering];
    $('sort').disabled = subset.length<2;
    $('sample').hidden = !scores;
    const sampleKey = JSON.stringify([b,$('snapshot').value]);
    if (scores && $('sample').dataset.current !== sampleKey) {
      $('sample').dataset.current = sampleKey;
      const cases = examples.filter(e=>base(e)===b);
      const matched = cases.findIndex(e=>$('snapshot').value.startsWith(e.locator.split(' · ')[0]));
      if (matched>0) cases.unshift(...cases.splice(matched,1));
      $('sample').replaceChildren(sample(cases.shift(),false));
      if (cases.length) {
        const extra = make('details');
        extra.append(make('summary','再看 '+cases.length+' 道题的任务与验收条件'),...cases.map(e=>sample(e,false)));
        $('sample').append(extra);
      }
      $('sample').append(make('p','样例帮助理解任务。只有披露逐题结果时，才能判断下表中的系统是否做对了这道题。','caution'));
    }
    const n = subset.length.toLocaleString('en-US');
    $('heading').textContent = reading ? '样例与披露范围' : scores ? b+' · '+$('metric').value : '各项成绩';
    $('counter').textContent = reading ? n+' 条记录，其中 '+subset.filter(r=>!isLimited(r)).length+' 条有可定位的示例或构造' :
      scores ? $('snapshot').value+'　/　'+n+' 条成绩，比较前请核对运行条件' :
        unique(subset,'benchmark').length+' 组评测　/　'+n+' 个指标值，不同指标分开解读';
    $('download').disabled = !subset.length;
    page = Math.min(want, Math.max(0,Math.ceil(subset.length/perPage)-1));
    render();
  }
  function displayValue(r) {
    return r.value+(['%','×'].includes(r.unit)?'':' ')+r.unit;
  }
  function reference(r) {
    return r.source_page ? r.source+'#page='+r.source_page : r.source;
  }
  function scoreTable(slice) {
    const table = make('table');
    table.setAttribute('aria-label',$('heading').textContent);
    const head = table.createTHead().insertRow();
    const models = mode === 'models';
    for (const n of ['模型与运行框架',models?'数值与指标':'数值',models?'评测与条件':'题集与运行条件','证据与出处']) {
      const th = make('th',n);
      th.scope = 'col'; head.append(th);
    }
    const body = table.createTBody();
    for (const r of slice) {
      const tr=body.insertRow();
      tr.insertCell().append(r.model_or_system,make('small',r.harness));
      const val=tr.insertCell(); val.textContent=displayValue(r);
      if (models) val.append(make('small',r.metric));
      if (r.unit==='%' && !models) {
        const track=make('div',null,'track');
        track.setAttribute('aria-hidden','true');
        const fill=make('i');
        fill.style.width=Math.min(100,Math.max(0,+r.value))+'%';
        track.append(fill); val.append(track);
      }
      const desc=tr.insertCell();
      if (models) desc.append(make('strong',r.level+'  '+r.benchmark),make('small',r.snapshot));
      desc.append(r.sample,make('small',r.protocol));
      if (r.note) desc.append(make('small',r.note));
      const src=tr.insertCell();
      const loc=r.locator.replace(/\s*\/\s*[\da-f]{8}-[\da-f-]{27}$/i,'');
      const where=r.source_page ? loc+' · PDF 第 '+r.source_page+' 页' : loc;
      src.append(link(r.evidence,reference(r)),make('small',where));
      if (r.crosscheck) src.append(link('交叉核对',r.crosscheck));
      if (models) src.append(button('看样例与同组成绩',()=>goToScores(r)));
    }
    return table;
  }
  function render() {
    const start = perPage*page, portion = subset.slice(start,start+perPage);
    const content = $('content');
    if (!portion.length) content.replaceChildren(make('p','没有匹配记录。可缩短关键词，或重置筛选条件。','blank'));
    else if (mode === 'examples') content.replaceChildren(...portion.map(e=>sample(e,true)));
    else content.replaceChildren(scoreTable(portion));
    $('pagination').hidden = subset.length<=perPage;
    $('previous').disabled = !page;
    $('next').disabled = start+perPage>=subset.length;
    $('page').textContent = (page+1)+' / '+Math.ceil(subset.length/perPage);
    save();
  }
  function download() {
    const output = subset.map(r => {
      const publication = markers.get(r.benchmark);
      const ref = mode === 'examples' ? {} : {source_at:reference(r)};
      return {...r, ...ref, publication_notice:publication?.publication_notice || '', canary:publication?.canary || ''};
    });
    const keys = Object.keys(output[0]);
    const quote = s => '"'+String(s).replaceAll('"','""')+'"';
    const csv = [keys.join(','),...output.map(r=>keys.map(k=>quote(r[k])).join(','))].join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF'+csv+'\r\n'],{type:'text/csv;charset=utf-8;'}));
    const a=make('a');
    a.download='code-benchmarks-'+mode+'.csv'; a.href=url;
    document.body.append(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  for (const key of modes) $(key).onclick = () => {
    if (key === mode) return;
    save(true);
    const opt = {mode:key,level:$('level').value};
    if (key==='scores' && mode==='models') opt.benchmark=$('benchmark').value || undefined;
    configure(opt);
  };
  $('level').onchange = () => configure({mode,level:$('level').value,evidence:$('evidence').value,source:$('source').value,query:$('query').value});
  $('source').onchange = () => configure({mode,source:$('source').value,query:$('query').value});
  $('evidence').onchange = () => refresh();
  $('benchmark').onchange = () => configure({mode,level:$('level').value,source:$('source').value,benchmark:$('benchmark').value,query:$('query').value});
  $('snapshot').onchange = () => configure({...state(), metric:undefined, page:1, sort:0});
  $('metric').onchange = () => { $('metric').title=$('metric').value; ordering=0; refresh(); };
  $('query').oninput = () => refresh();
  $('sort').onclick = () => { ordering=(ordering+1)%3; refresh(); };
  $('download').onclick = download;
  for (const move of [-1,1]) $(move===-1?'previous':'next').onclick = () => {
    page += move; render(); $('output').scrollIntoView();
  };
  $('reset').onclick = () => configure(mode==='scores'?defaults:{mode});
  const loadFromURL = () => configure(Object.fromEntries(new URLSearchParams(location.search)));
  addEventListener('popstate',loadFromURL);
  $('overview').textContent=names.length+' 组评测 · '+examples.length+' 条样例与披露 · '+data.length.toLocaleString('en-US')+' 个指标值';
  $('reader').hidden=false;
  loadFromURL();
})();
