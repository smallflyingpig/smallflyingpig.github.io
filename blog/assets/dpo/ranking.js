// A deterministic comparison with no ties. All 100 rankings are synthetic.
(() => {
  const figure = document.getElementById('dpo-rankings');
  if (!figure) return;
  const slider = figure.querySelector('input');
  const status = figure.querySelector('output');
  function paint() {
    const k = Number(slider.value);
    const count = 4 + k;
    figure.querySelector('[data-extra]').textContent = k;
    figure.querySelector('[data-count]').textContent = count + '%';
    figure.querySelector('[data-win]').style.width = count + '%';
    const summary = 'DPO 胜 ' + count + ' 次，PPO 胜 ' + (100 - count) + ' 次。';
    status.textContent = summary;
    slider.setAttribute('aria-valuetext', '可调的 96 篇里 DPO 胜 ' + k + ' 篇。' + summary);
  }
  slider.addEventListener('input', paint);
  paint();
  figure.querySelector('[data-adjust]').hidden = false;
})();
