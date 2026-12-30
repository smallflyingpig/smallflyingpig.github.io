// Each character denotes a newline-terminated line. All 224 reference calls returned 0, with empty stderr.
(() => {
  'use strict';
  const root = document.getElementById('pb-uniq');
  if (!root) return;
  const samples = new Map([["AAAAA","A"],["AAAAB","AB"],["AAABA","ABA"],["AAABB","AB"],["AABAA","ABA"],["AABAB","ABAB"],["AABBA","ABA"],["AABBB","AB"],["ABAAA","ABA"],["ABAAB","ABAB"],["ABABA","ABABA"],["ABABB","ABAB"],["ABBAA","ABA"],["ABBAB","ABAB"],["ABBBA","ABA"],["ABBBB","AB"],["BAAAA","BA"],["BAAAB","BAB"],["BAABA","BABA"],["BAABB","BAB"],["BABAA","BABA"],["BABAB","BABAB"],["BABBA","BABA"],["BABBB","BAB"],["BBAAA","BA"],["BBAAB","BAB"],["BBABA","BABA"],["BBABB","BAB"],["BBBAA","BA"],["BBBAB","BAB"],["BBBBA","BA"],["BBBBB","B"],["AAAAAA","A"],["AAAAAB","AB"],["AAAABA","ABA"],["AAAABB","AB"],["AAABAA","ABA"],["AAABAB","ABAB"],["AAABBA","ABA"],["AAABBB","AB"],["AABAAA","ABA"],["AABAAB","ABAB"],["AABABA","ABABA"],["AABABB","ABAB"],["AABBAA","ABA"],["AABBAB","ABAB"],["AABBBA","ABA"],["AABBBB","AB"],["ABAAAA","ABA"],["ABAAAB","ABAB"],["ABAABA","ABABA"],["ABAABB","ABAB"],["ABABAA","ABABA"],["ABABAB","ABABAB"],["ABABBA","ABABA"],["ABABBB","ABAB"],["ABBAAA","ABA"],["ABBAAB","ABAB"],["ABBABA","ABABA"],["ABBABB","ABAB"],["ABBBAA","ABA"],["ABBBAB","ABAB"],["ABBBBA","ABA"],["ABBBBB","AB"],["BAAAAA","BA"],["BAAAAB","BAB"],["BAAABA","BABA"],["BAAABB","BAB"],["BAABAA","BABA"],["BAABAB","BABAB"],["BAABBA","BABA"],["BAABBB","BAB"],["BABAAA","BABA"],["BABAAB","BABAB"],["BABABA","BABABA"],["BABABB","BABAB"],["BABBAA","BABA"],["BABBAB","BABAB"],["BABBBA","BABA"],["BABBBB","BAB"],["BBAAAA","BA"],["BBAAAB","BAB"],["BBAABA","BABA"],["BBAABB","BAB"],["BBABAA","BABA"],["BBABAB","BABAB"],["BBABBA","BABA"],["BBABBB","BAB"],["BBBAAA","BA"],["BBBAAB","BAB"],["BBBABA","BABA"],["BBBABB","BAB"],["BBBBAA","BA"],["BBBBAB","BAB"],["BBBBBA","BA"],["BBBBBB","B"],["AAAAAAA","A"],["AAAAAAB","AB"],["AAAAABA","ABA"],["AAAAABB","AB"],["AAAABAA","ABA"],["AAAABAB","ABAB"],["AAAABBA","ABA"],["AAAABBB","AB"],["AAABAAA","ABA"],["AAABAAB","ABAB"],["AAABABA","ABABA"],["AAABABB","ABAB"],["AAABBAA","ABA"],["AAABBAB","ABAB"],["AAABBBA","ABA"],["AAABBBB","AB"],["AABAAAA","ABA"],["AABAAAB","ABAB"],["AABAABA","ABABA"],["AABAABB","ABAB"],["AABABAA","ABABA"],["AABABAB","ABABAB"],["AABABBA","ABABA"],["AABABBB","ABAB"],["AABBAAA","ABA"],["AABBAAB","ABAB"],["AABBABA","ABABA"],["AABBABB","ABAB"],["AABBBAA","ABA"],["AABBBAB","ABAB"],["AABBBBA","ABA"],["AABBBBB","AB"],["ABAAAAA","ABA"],["ABAAAAB","ABAB"],["ABAAABA","ABABA"],["ABAAABB","ABAB"],["ABAABAA","ABABA"],["ABAABAB","ABABAB"],["ABAABBA","ABABA"],["ABAABBB","ABAB"],["ABABAAA","ABABA"],["ABABAAB","ABABAB"],["ABABABA","ABABABA"],["ABABABB","ABABAB"],["ABABBAA","ABABA"],["ABABBAB","ABABAB"],["ABABBBA","ABABA"],["ABABBBB","ABAB"],["ABBAAAA","ABA"],["ABBAAAB","ABAB"],["ABBAABA","ABABA"],["ABBAABB","ABAB"],["ABBABAA","ABABA"],["ABBABAB","ABABAB"],["ABBABBA","ABABA"],["ABBABBB","ABAB"],["ABBBAAA","ABA"],["ABBBAAB","ABAB"],["ABBBABA","ABABA"],["ABBBABB","ABAB"],["ABBBBAA","ABA"],["ABBBBAB","ABAB"],["ABBBBBA","ABA"],["ABBBBBB","AB"],["BAAAAAA","BA"],["BAAAAAB","BAB"],["BAAAABA","BABA"],["BAAAABB","BAB"],["BAAABAA","BABA"],["BAAABAB","BABAB"],["BAAABBA","BABA"],["BAAABBB","BAB"],["BAABAAA","BABA"],["BAABAAB","BABAB"],["BAABABA","BABABA"],["BAABABB","BABAB"],["BAABBAA","BABA"],["BAABBAB","BABAB"],["BAABBBA","BABA"],["BAABBBB","BAB"],["BABAAAA","BABA"],["BABAAAB","BABAB"],["BABAABA","BABABA"],["BABAABB","BABAB"],["BABABAA","BABABA"],["BABABAB","BABABAB"],["BABABBA","BABABA"],["BABABBB","BABAB"],["BABBAAA","BABA"],["BABBAAB","BABAB"],["BABBABA","BABABA"],["BABBABB","BABAB"],["BABBBAA","BABA"],["BABBBAB","BABAB"],["BABBBBA","BABA"],["BABBBBB","BAB"],["BBAAAAA","BA"],["BBAAAAB","BAB"],["BBAAABA","BABA"],["BBAAABB","BAB"],["BBAABAA","BABA"],["BBAABAB","BABAB"],["BBAABBA","BABA"],["BBAABBB","BAB"],["BBABAAA","BABA"],["BBABAAB","BABAB"],["BBABABA","BABABA"],["BBABABB","BABAB"],["BBABBAA","BABA"],["BBABBAB","BABAB"],["BBABBBA","BABA"],["BBABBBB","BAB"],["BBBAAAA","BA"],["BBBAAAB","BAB"],["BBBAABA","BABA"],["BBBAABB","BAB"],["BBBABAA","BABA"],["BBBABAB","BABAB"],["BBBABBA","BABA"],["BBBABBB","BAB"],["BBBBAAA","BA"],["BBBBAAB","BAB"],["BBBBABA","BABA"],["BBBBABB","BAB"],["BBBBBAA","BA"],["BBBBBAB","BAB"],["BBBBBBA","BA"],["BBBBBBB","B"]]);
  const blocks = [];
  for (let n = 5; n <= 7; n++) {
    for (let a = 2; a < n; a++) blocks.push('A'.repeat(a) + 'B'.repeat(n - a));
  }
  const split = blocks.map(s => 'A' + s.replace(/A/g, '') + s.slice(1).replace(/B/g, ''));
  const suites = {blocks, split, all: Array.from(samples.keys())};
  const policies = {
    global: s => [...new Set(s)].join(''),
    adjacent: s => [...s].filter((x, i) => s[i - 1] !== x).join('')
  };
  const elem = id => root.querySelector('#pb-uniq-' + id);
  const put = (id, value) => { elem(id).textContent = value; };
  const labels = {
    blocks: 'A 全在 B 前，两个算法都能得满分。',
    split: '只把第一个 A 留在开头，其余的 A 移到 B 后。两个算法每次都给出不同的答案。',
    all: '穷举 5 到 7 行的所有 A、B 排列。只要同一个字母隔行再出现，全局去重就会出错。'
  };
  const tabs = root.querySelectorAll('[data-suite]');
  let selection = 'blocks';
  let index = 0;
  const pretty = s => s.split('').join(' ');
  function showCase() {
    const suite = suites[selection];
    const input = suite[index];
    put('index', (index + 1) + ' / ' + suite.length);
    put('input', pretty(input));
    put('answer', pretty(samples.get(input)));
    for (const [id, rule] of Object.entries(policies)) {
      const output = rule(input);
      put(id + '-output', pretty(output));
      const correct = output === samples.get(input);
      put(id + '-status', correct ? '相同' : '不同');
      elem(id + '-status').dataset.match = String(correct);
    }
  }
  function showSuite(key) {
    const old = suites[selection][index];
    selection = key;
    const suite = suites[key];
    index = key === 'all' ? Math.max(0, suite.indexOf(old)) : index % suite.length;
    tabs.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.suite === key)));
    const counts = Object.keys(policies).map(id => suite.filter(x => policies[id](x) === samples.get(x)).length);
    const mean = (counts[0] + counts[1]) / (2 * suite.length);
    Object.keys(policies).forEach((id, i) => {
      const value = counts[i] / suite.length;
      put(id + '-count', counts[i] + ' / ' + suite.length);
      put(id + '-pr', (100 * value).toFixed(1).replace(/\.0$/, '') + '%');
      const centered = value - mean;
      put(id + '-center', centered === 0 ? '0' : (centered > 0 ? '+' : '−') + Math.abs(centered).toFixed(2));
      elem(id + '-bar').style.setProperty('--amount', 100 * value + '%');
    });
    put('why', labels[key]);
    showCase();
  }
  tabs.forEach(b => b.addEventListener('click', () => showSuite(b.dataset.suite)));
  for (const [id, delta] of [['next', 1], ['prev', -1]]) {
    elem(id).addEventListener('click', () => {
      const n = suites[selection].length;
      index = (index + n + delta) % n;
      showCase();
    });
  }
  showSuite(selection);
  root.querySelector('.pb-panel').hidden = false;
  elem('fallback').hidden = true;
})();
