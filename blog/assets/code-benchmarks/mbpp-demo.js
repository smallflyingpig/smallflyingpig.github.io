// MBPP task 3. The six inputs are examples from the two linked public records.
// The other 102 checks are counted from the full test field, as described in evidence.md.
(() => {
  const target = document.getElementById('mbpp-example');
  if (!target) return;
  const root = target.attachShadow({mode:'open'});
  root.innerHTML = `
    <style>
      :host{display:block;margin:1.6em 0;--good:#176858;--fail:#a8422e;--soft:#f1f5f3;--edge:#d6dddb;--quiet:#536473;--error:#fff4ed}
      *{box-sizing:border-box}
      section{border:1px solid var(--edge);border-radius:8px;padding:18px 20px;line-height:1.55;font-size:15px}
      h4{font-size:18px;margin:0 0 14px}
      .choices{display:flex;gap:7px;margin:10px 0 13px}
      button{padding:8px 12px;border:1px solid var(--edge);font:inherit;color:inherit;background:transparent;border-radius:5px;cursor:pointer}
      button[aria-pressed=true]{color:var(--good);font-weight:650;background:var(--soft);border-color:var(--good)}
      button:focus-visible,input:focus-visible{outline:2px solid var(--good);outline-offset:3px}
      label{display:flex;align-items:center;flex-wrap:wrap;gap:5px}
      input{width:17px;height:17px;accent-color:var(--good);margin:0 5px 0 0}
      table{width:100%;border-collapse:collapse;text-align:start;table-layout:fixed;margin:12px 0}
      th,td{padding:6px 10px;text-align:left;border-bottom:1px solid var(--edge)}
      th{font-size:13px;color:var(--quiet);font-weight:500}
      code,td{font:14px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;font-variant-numeric:tabular-nums}
      code{background:var(--soft);padding:2px 5px;border-radius:3px}
      td:last-child,output{font-family:inherit;font-weight:600;font-size:14px;color:var(--good)}
      tr[data-wrong]{background:var(--error)}
      tr[data-wrong] td:last-child,.miss{color:var(--fail)}
      output{display:block;font-weight:650}
      p{font-size:14px;line-height:1.65;margin:.45em 0 0;color:var(--quiet)}
      @media(max-width:520px){section{padding:14px 12px}button{font-size:13px;padding:8px 4px;flex:1 1 auto}.choices{gap:5px}label{font-size:14px}td,th{padding:5px}code,td{font-size:13px}h4{font-size:16px}}
      @media(prefers-color-scheme:dark){:host{background:#162737;color:#e4edf1;--edge:#3b4c59;--quiet:#bbccd6;--soft:#20383e;--good:#8edbc0;--fail:#ffb299;--error:#482b28}}
    </style>
    <section aria-labelledby="name">
      <h4 id="name">MBPP 第 3 题　换一套测试，原解还能通过吗？</h4>
      <div class="choices" role="group" aria-label="选择测试范围">
        <button type="button">原版 3 项</button>
        <button type="button">修订列表 4 项</button>
        <button type="button">完整 108 项</button>
      </div>
      <label><input type="checkbox">加上判断 <code>if n == 1: return True</code></label>
      <table aria-label="非素数判断的公开输入、期望值和程序返回值">
        <thead><tr><th>输入 n</th><th>应返回</th><th>实际返回</th><th>判定</th></tr></thead>
        <tbody></tbody>
      </table>
      <div aria-live="polite" aria-atomic="true"><output></output><p></p></div>
    </section>`;
  const buttons = [...root.querySelectorAll('button')];
  const check = root.querySelector('input');
  const body = root.querySelector('tbody');
  const score = root.querySelector('output');
  const note = root.querySelector('p');
  // Python's True equals the integer 1. Convert explicitly when illustrating it in JS.
  const pairs = [[2,false],[10,true],[35,true],[37,false],[1,true],[true,true]];
  const literal = x => typeof x==='boolean' ? (x?'True':'False') : String(x);
  function notPrime(value, fixed) {
    const n = Number(value);
    if (fixed && n === 1) return true;
    for (let d=2; d*d<=n; d++) if (n%d===0) return true;
    return false;
  }
  let which = 2;
  function render() {
    buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===which)));
    const n = [3,4,108][which];
    let misses = 0;
    body.replaceChildren();
    for (const [x,want] of pairs.slice(0,n)) {
      const got = notPrime(x, check.checked);
      const tr = body.insertRow();
      if (got!==want) {
        misses++;
        tr.dataset.wrong = 'true';
      }
      for (const value of [x,want,got,got===want?'通过':'失败']) tr.insertCell().textContent=literal(value);
    }
    score.className = misses?'miss':'';
    score.textContent = (n-misses)+' / '+n+' 项通过　·　整题'+(misses?'未通过':'通过');
    note.textContent = [
      '原版只检查这三个数。切到完整测试，看看没有进入循环的输入会怎样。',
      '修订列表增加了素数 37。两种实现仍然都能通过这四项。',
      '表中选出 6 项，另外 102 项在两种写法下都通过。Python 中 True 与 1 相等。'+
        (check.checked?'新增的判断同时处理了两项。':'原解在这两项上都返回了 False。')
    ][which];
  }
  buttons.forEach((b,i)=>b.onclick=()=>{which=i;render();});
  check.onchange=render;
  render();
})();
