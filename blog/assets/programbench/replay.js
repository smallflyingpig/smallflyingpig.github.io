/* Replay recorded CLI results. The browser never executes a shell command. */
(() => {
  const lab = document.querySelector('#pb-probe');
  if (!lab || typeof gronReplays === 'undefined') return;
  const get = q => lab.querySelector(q);
  const input = get('#pb-stdin');
  const flag = get('#pb-flag');
  const names = Array.from(lab.querySelectorAll('[data-bin]'));
  let name = 'ungron';

  function render() {
    const command = './' + name + (flag.checked ? ' -u' : '');
    const stdin = input.selectedOptions[0].textContent + '\n';
    const result = gronReplays.find(row => row.command === command && row.stdin === stdin);
    if (!result) return;
    names.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.bin === name)));
    get('#pb-command').textContent = command;
    get('#pb-status').textContent = '退出码 ' + result.code;
    get('#pb-status').classList.toggle('pb-error', result.code !== 0);
    get('#pb-channel').textContent = result.stderr ? '标准错误 · stderr' : '标准输出 · stdout';
    get('#pb-replay').textContent = result.stderr || result.stdout;
  }

  names.forEach(button => button.addEventListener('click', () => {
    name = button.dataset.bin;
    render();
  }));
  input.addEventListener('change', render);
  flag.addEventListener('change', render);
  render();
  get('.pb-panel').hidden = false;
})();
