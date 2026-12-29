// Deterministic, one-dimensional planning illustration. No inference or network requests.
(() => {
  const root = document.getElementById('goal-choice');
  if (!root) return;
  const truth = [2, 5, 8];
  const forecasts = [[2, 7, 6], [0, 3, 10]];
  const actions = ['短移', '中移', '长移'];
  const rows = [...root.querySelectorAll('[data-model]')];
  const buttons = [...root.querySelectorAll('[data-goal]')];
  function select(goal) {
    buttons.forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.goal === goal)));
    const messages = forecasts.map((values, i) => {
      const errors = values.map(x => Math.abs(x - goal));
      const j = errors.indexOf(Math.min(...errors));
      const offset = Math.abs(truth[j] - goal);
      const row = rows[i];
      row.querySelector('.goal').style.left = (goal * 10) + '%';
      row.querySelectorAll('.point').forEach((p, k) => {
        p.style.left = (values[k] * 10) + '%';
        p.classList.toggle('selected', j === k);
      });
      const result = '选' + actions[j] + '，预测 ' + values[j] + '，实到 ' + truth[j] + '，偏差 ' + offset;
      row.querySelector('output').textContent = result;
      return offset;
    });
    root.querySelector('figcaption').textContent = '目标位置 ' + goal + '。' +
      (messages[0] < messages[1] ? '甲' : '乙') + '选中了能到达目标的动作。';
  }
  buttons.forEach(b => b.addEventListener('click', () => select(+b.dataset.goal)));
  select(5);
  root.hidden = false;
})();
