'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const post = readFileSync(path.join(root,'_posts/2026-12-31-long-context-inference.md'), 'utf8');
const {figures,render,data,capacity,positions,choices,moved,burden,resample,comparePool} = require('../blog/assets/long-context/experiments.js');
const plain = (s) => s.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
const draw = (name,state) => plain(figures[name].draw(state));

test('Static fallbacks, numbered captions and the standalone estimate are present', () => {
  assert.equal(Object.keys(figures).length,9);
  assert.equal((post.match(/^## /gm)||[]).length,8);
  assert.deepEqual([...post.matchAll(/<figcaption><b>图 (\d+)<\/b>/g)].map(a=>Number(a[1])),Array.from({length:11},(_,i)=>i+1));
  assert.deepEqual([...post.matchAll(/<figcaption><b>表 (\d+)<\/b>/g)].map(a=>Number(a[1])),[1,2,3,4,5,6]);
  for(const name of Object.keys(figures)){
    assert.ok(post.includes(render(name)),name+' has drifted from its static figure');
    assert.ok(post.includes('id="lc-'+name+'"'));
  }
  assert.equal(new Set([...post.matchAll(/arxiv\.org\/pdf\/(\d+\.\d+v\d+)/g)].map(a=>a[1])).size,57);
  assert.doesNotMatch(post,/@@figure|__DATA__|\/Users\/|file:\/\/|localhost|\/private\/tmp/);
});

test('Every control combination renders finite values and valid bar widths',()=>{
  let tested=0;
  for(const [name,fig] of Object.entries(figures)){
    const states=fig.controls.reduce((a,[k,,v])=>a.flatMap(s=>v.map(([t])=>({...s,[k]:String(t)}))),[{}]);
    for (const s of states){
      const out=fig.draw(s);
      assert.doesNotMatch(out,/undefined|NaN|Infinity|>null</);
      for(const match of out.matchAll(/width:\s*([-.0-9]+)%/g)){
        const w=Number(match[1]);assert.ok(w>=0&&w<=100.000001,name+' width '+w);
      }
      tested++;
    }
  }
  assert.equal(tested,47);
});

test('The 128K comparison uses private and combined memory denominators separately',()=>{
  const {T,F,R,slots}=capacity(128,56);
  assert.equal(T,18*2**30);
  assert.equal(F,2.5*2**30);
  assert.equal(R,10.3125*2**20);
  assert.deepEqual(slots,[3,2,3]);
  assert.deepEqual(capacity(128,112).slots,[6,5,6]);
  assert.equal((100*(1-R/F)).toFixed(2),'99.60');
  assert.equal((100*(F-R)/(T+F)).toFixed(2),'12.15');
  assert.equal(528*data.mla.dim*data.mla.layers*data.mla.bytes,1824768);
});

test('Only committed positions older than 512 recent ones and outside the 16 sinks are eligible',()=>{
  for (const t of [0,1,15,16,17,512,527,528,529,800,1023,1024,1025,131072]){
    const x=positions(t);
    assert.equal(x.start+x.recent+x.eligible,t);
    assert.equal(x.start+x.recent,Math.min(t,528));
    assert.equal(x.end-x.start,x.eligible);
    assert.equal(x.pick,Math.min(Math.max(0,t-528),496));
    assert.equal(x.pick+x.start+x.recent,Math.min(1024,t));
  }
  assert.deepEqual(positions(529),{start:16,recent:512,eligible:1,pick:1,end:17});
});

test('Greedy verification stops on the first mismatch and adds the target token',()=>{
  assert.match(draw('verify',{mode:'zero'}),/推进 1 个位置/);
  assert.match(draw('verify',{mode:'two'}),/timeout_ms.*推进 3 个位置/);
  assert.match(draw('verify',{mode:'four'}),/推进 5 个位置/);
});

test('Increasing verification length can lose throughput despite better acceptance',()=>{
  for(const a of [.35,.60,.85])for(const c of [.15,.65,2]){
    for(const row of choices(a,c)){
      const t=Array.from({length:row.m+1},(_,j)=>a**j).reduce((x,y)=>x+y);
      assert.ok(Math.abs(t-row.tau)<1e-10);
      assert.equal(row.ms, row.m?12+row.m*c:10);
    }
  }
  const best=(a,c)=>choices(a,c).reduce((l,r)=>l.rate>r.rate?l:r).m;
  assert.deepEqual([best(.35,2),best(.60,.65),best(.85,.15)],[0,4,15]);
});

test('Page maxima can mislead, and the stable merge respects the mass in both partitions',()=>{
  assert.match(draw('quest',{q:1,n:1}),/91.9%.*0.919.*0.000/);
  assert.match(draw('quest',{q:-1,n:1}),/0.013.*0.000/);
  for(const delta of [-4,-2,0,2,4]){
    const p=1/(Math.exp(delta)+1);
    assert.ok(draw('merge',{delta}).includes(p.toFixed(3)));
  }
  assert.equal(moved(496,'whole').transfer,31*2**20);
  assert.equal(moved(496,'whole').ratio,64);
  assert.equal(moved(496,'gather').transfer,496*1024);
});

test('Figure 2 follows the four chapters and keeps the KV calculator separate',()=>{
  const labels=[...post.matchAll(/^## (.+)$/gm)].map(m=>m[1]);
  const figure=post.split('id="lc-cost">')[1].split('</figure>')[0];
  const jump=Array.from(figure.matchAll(/href="#([^"]+)"/g),m=>m[1]);
  assert.deepEqual(jump,labels.slice(1,5).map(s=>s.toLowerCase().replaceAll(' ','-')));
  assert.ok(post.indexOf('id="lc-cost"')<post.indexOf('## '+labels[1]));
  assert.ok(labels[5].startsWith('Bifocal'));
  assert.equal((figure.match(/class="lc-pathvis"/g)||[]).length,4);
  assert.doesNotMatch(figure,/GiB|TiB|data-lc-controls|131,072|并发请求数/);
  for(const title of labels.slice(1,5))assert.ok(figure.includes('>'+title+'<'));
  for(const steps of [32,128,512])for(const batch of [1,2,4]){
    const state=burden(steps,batch);
    assert.equal(state.live,18*2**30*batch);
    assert.equal(state.reads,state.live*steps);
    assert.equal(state.fits,batch<4);
  }
  assert.match(draw('estimate',{steps:128,batch:1}),/18 GiB.*2.25 TiB.*128 步/);
  assert.match(draw('estimate',{steps:512,batch:4}),/72 GiB.*36.00 TiB.*16 GiB/);
});

const part = name=>post.split('id="lc-'+name+'">')[1].split('</figure>')[0];
test('One scale represents both prompt lengths without a tab or extrapolation to wall time',()=>{
  const g=part('prefill');
  assert.doesNotMatch(g,/button|data-lc-controls/);
  const svg=[...g.matchAll(/<svg[^>]+lc-causal[^>]*>(.*?)<\/svg>/gs)].map(s=>s[1]);
  assert.deepEqual(svg.map(s=>s.match(/<path /g).length),[1,16]);
  assert.deepEqual([...g.matchAll(/class="lc-onerow">(.*?)<\/span>/gs)].map(s=>s[1].match(/<i>/g).length),[1,4]);
  for(const k of [32,128]){
    const n=k*1024;
    assert.ok(g.includes((n*(n+1)/2e8).toFixed(2)+' 亿对'));
    assert.ok(g.includes(n.toLocaleString('en-US')+' 个'));
  }
});

test('Four attention series share the same axes and meet at the exact crossover',()=>{
  const g=part('width');
  const entries={};
  for (const m of g.matchAll(/class="lc-lineage lc-(\w+)"[^>]*>(.*?)<\/div>/gs)){
    const points=[...m[2].matchAll(/top:([\d.]+)%" data-history="(\d+)" data-entries="(\d+)"/g)];
    assert.equal(points.length,5);
    entries[m[1]]=points.map(([,y,k,n],i)=>{
      assert.equal(+k,8*2**i);
      assert.ok(Math.abs(+y-(17-Math.log2(+n))*100/11)<.000001);
      return Number(n);
    });
  }
  assert.deepEqual(entries,{
    dense:[8192,16384,32768,65536,131072],dsa:[2048,2048,2048,2048,2048],
    hca:[64,128,256,512,1024],csa:[512,512,512,512,512]
  });
  assert.equal(entries.csa[3],entries.hca[3]);
  assert.equal(entries.hca[4],2*entries.csa[4]);
  assert.doesNotMatch(g,/100%[，。]|button/);
});
test('The 100-draw example makes the rejected mass and the extra 8 instances of A visible',()=>{
  const x=resample('target'),y=resample('gap');
  assert.deepEqual(x.proposed,[60,30,10]);
  assert.deepEqual(x.kept,[20,30,10]);assert.equal(x.rejected,40);
  assert.deepEqual(x.gap,[0,20,20]);assert.deepEqual(y.add,x.gap);
  assert.deepEqual(x.add,[8,20,12]);assert.deepEqual(x.final,[28,50,22]);
  assert.deepEqual(y.final,[20,50,30]);assert.deepEqual(y.final,y.target);
  for(const t of [x,y]){
    assert.equal(t.final.reduce((a,b)=>a+b),100);
    assert.equal(t.add.reduce((a,b)=>a+b),t.rejected);
  }
  assert.match(draw('sample',{rule:'target'}),/20 \+ 8 = 28 多 8/);
  assert.match(draw('sample',{rule:'gap'}),/20 \+ 0 = 20 正好/);
});

test('Ablations retain signed paired differences and separate attention mass from progress',()=>{
  const s=plain(part('ablate'));
  assert.match(s,/4B JointLSE 1.23% 2.20 −0.002/);
  assert.match(s,/4B Anchor 24.03% 2.61 \+0.57/);
  assert.match(s,/8B JointLSE 4.19% 2.32 −0.001/);
  assert.match(s,/8B Anchor 29.08% 2.65 \+0.47/);
  for(const {v,total} of Object.values(data.latency.rows)){
    assert.ok(Math.abs(v.reduce((x,y)=>x+(y||0),0)-total)<.04);
    const all=plain(part('latency'));
    assert.ok(all.includes([v[6],total-v[6],total].map(n=>n.toFixed(2)).join(' ')));
  }
  assert.match(plain(post),/远端合并 — — — 0.13 主存取回 — — 1.73 —/);
  const b=plain(part('budget'));
  data.budget.pages.forEach((x,i)=>{
    const J=data.budget;
    const c=[x+(x===8?'（默认）':''),J.slots[i].toLocaleString('en-US'),J.five[i].toFixed(2),J.three[i].toFixed(2)];
    assert.ok(b.includes(c.join(' ')));
  });
  assert.ok(b.includes('496 5.64 2.78'));
  assert.match(plain(part('layout')), /8 96.9% 512 KiB 1.03× 64 12.1% 4 MiB 8.26× 496 1.6% 31 MiB 64.00×/);
});

test('Matched concurrency and capacity-limited changes use the same baseline in every pool',()=>{
  const results=[[50,1,0.91,13.48],[50,4,0.12,13.53],[55,1,-0.13,14.40],[55,4,4.56,13.68],[70,1,4.45,4.45],[70,4,1.80,1.80]];
  for(const [pool,s,same,max] of results){
    const c=comparePool(pool,s);
    const d=data.serving[pool];
    assert.equal(c.base,d.a);assert.equal(c.B,d.aB);
    assert.equal(c.matched.b,d.aB);assert.equal(c.upper.b,d.bB);
    assert.equal(c.both,pool===70);
    for(const [r,v] of [[c.matched,same],[c.upper,max]]){
      assert.equal(Number(r.percent.toFixed(2)),v);
      assert.equal(Number(((r.rate/c.base-1)*100).toFixed(2)),v);
      assert.ok(draw('throughput',{s}).includes((v<0?'−':'+')+Math.abs(v).toFixed(2)+'%'));
      assert.ok(post.includes(r.rate.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})));
    }
  }
});

test('The old anchors still work even when a figure became a table or a note',()=>{
  const ids=['estimate','prefill','cost','quest','width','verify','sample','length','life','capacity','merge','layout','timeline','routes','ring','ablate','latency','throughput','budget','experiment'];
  for(const id of ids)assert.equal(post.split('id="lc-'+id+'"').length,2,id);
  const names=['life','layout','routes','ablate','latency','budget'];
  names.forEach((v,i)=>{
    const f=part(v);
    assert.ok(f.includes('表 '+(i+1)+'</b>'));assert.ok(f.includes('<table '));
    assert.doesNotMatch(f,/<button/);
  });
  assert.equal((post.match(/<details\b/g)||[]).length,14);
  assert.ok(plain(part('ring')).includes('2,000'));
  assert.match(draw('ring',{t:529}),/第 16 号位置.*借读 1 /);
});
