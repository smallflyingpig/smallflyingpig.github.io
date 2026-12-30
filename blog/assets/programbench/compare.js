/* Two frozen sources with a common task order. All comparisons stay in the browser. */
(() => {
  const root = document.querySelector('#pb-compare');
  if (!root || typeof programBenchScores === 'undefined') return;
  const data = programBenchScores;
  const one = selector => root.querySelector(selector);
  const all = selector => Array.from(root.querySelectorAll(selector));
  const groups = all('[data-group]');
  const taskSelect = one('#pb-task');
  const inputs = [one('#pb-a'), one('#pb-b')];
  const indices = data.tasks.map((_, i) => i)
    .sort((a, b) => data.tasks[a].repo.localeCompare(data.tasks[b].repo, 'en'));
  const initialTask = data.tasks.findIndex(t => t.repo === 'tomnomnom/gron');
  let current, choice, threshold, vectors, bins;

  function press(items, key, value) {
    for (const item of items) item.setAttribute('aria-pressed', String(item.dataset[key] === String(value)));
  }

  function fill(select, options, value) {
    select.replaceChildren(...options.map(([label, id]) => new Option(label, id)));
    select.value = value;
  }

  function format(value) {
    if (value == null) return '缺分';
    if (value === 1 || value === 0) return value ? '100%' : '0%';
    if (value >= 0.99995) return '>99.99%';
    if (value < 0.00005) return '<0.01%';
    return (value * 100).toFixed(2) + '%';
  }

  function showProject() {
    const i = Number(taskSelect.value);
    const task = data.tasks[i];
    one('#pb-link').href = 'https://programbench.com/task/' + encodeURIComponent(task.id) + '/';
    one('#pb-points').textContent = 'A　' + format(vectors[0][i]) + '　 /　 B　' + format(vectors[1][i]);
  }

  function filter(group, preferred) {
    press(groups, 'group', group);
    const members = group === 'all' ? indices : bins[group];
    const means = vectors.map(values => members.reduce((sum, i) => sum + (values[i] ?? 0), 0) / members.length);
    one('#pb-means').textContent = '所选 ' + members.length + ' 题均分　A ' + format(means[0]) + ' · B ' + format(means[1]);
    const task = members.includes(preferred) ? preferred : members[0];
    fill(taskSelect, members.map(i => [data.tasks[i].repo, i]), task);
    showProject();
  }

  function update(preferred) {
    press(all('[data-cut]'), 'cut', threshold);
    const rows = choice.map(i => data[current][i]);
    vectors = rows.map(row => data.vectors[row.idx]);
    rows.forEach((row, i) => {
      inputs[i].value = choice[i];
      const zeros = vectors[i].filter(v => v === 0).length;
      const missing = vectors[i].filter(v => v == null).length;
      const cost = row.usd == null ? '费用未公布' : row.usd.toFixed(2) + ' 美元/题';
      one(i ? '#pb-info-b' : '#pb-info-a').textContent =
        '零分 ' + zeros + ' · 缺分 ' + missing + ' · ' + cost;
      one(i ? '#pb-lb' : '#pb-la').href = current === 'site'
        ? 'https://programbench.com/run/' + encodeURIComponent(row.ref) + '/'
        : 'https://github.com/ProgramBench/submissions/tree/' + data.registry + '/submissions/' + encodeURIComponent(row.ref);
    });
    const qualifies = score => score != null && (threshold === 0 ? score > 0 : score >= threshold / 100);
    bins = [[], [], [], []];
    for (const i of indices) {
      const a = qualifies(vectors[0][i]), b = qualifies(vectors[1][i]);
      bins[(a ? 0 : 2) + (b ? 0 : 1)].push(i);
    }
    const [both, a, b] = bins.map(bin => bin.length);
    const totals = [both + a, both + b].map((n, i) => {
      const span = document.createElement('span');
      span.textContent = (i ? 'B' : 'A') + ' 达标 ' + n + ' 题 · ' + (n / 2).toFixed(1) + '%';
      return span;
    });
    one('#pb-totals').replaceChildren(...totals);
    all('#pb-strip i').forEach((seg, i) => {
      seg.style.width = (bins[i].length / 2) + '%';
      const button = groups[i + 1];
      button.querySelector('b').textContent = bins[i].length;
      button.disabled = !bins[i].length;
    });
    filter('all', preferred);
  }

  function source(name, reset = false) {
    const preferred = reset ? initialTask : Number(taskSelect.value);
    current = name;
    choice = [0, name === 'site' ? 1 : 3];
    if (reset) threshold = 100;
    const options = data[current].map((model, i) => [model.name, i]);
    inputs.forEach((select, i) => fill(select, options, choice[i]));
    press(all('[data-source]'), 'source', current);
    update(preferred);
  }

  all('[data-source]').forEach(button => button.addEventListener('click', () => {
    if (current !== button.dataset.source) source(button.dataset.source);
  }));
  inputs.forEach((input, i) => input.addEventListener('change', () => {
    const value = Number(input.value);
    if (choice[1 - i] === value) choice[1 - i] = choice[i];
    choice[i] = value;
    update(Number(taskSelect.value));
  }));
  all('[data-cut]').forEach(button => button.addEventListener('click', () => {
    threshold = Number(button.dataset.cut);
    update(Number(taskSelect.value));
  }));
  groups.forEach(button => button.addEventListener('click', () => {
    filter(button.dataset.group, Number(taskSelect.value));
  }));
  taskSelect.addEventListener('change', showProject);
  one('#pb-reset').addEventListener('click', () => source('repo', true));
  source('repo', true);
  one('#pb-fallback').hidden = true;
  one('.pb-panel').hidden = false;
})();
