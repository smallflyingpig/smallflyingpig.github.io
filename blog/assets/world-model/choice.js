// The markup shows one complete example even when scripts are disabled.
(() => {
  'use strict';

  function controls(id, draw) {
    const root = document.getElementById(id);
    const group = root?.querySelector('.wm-controls');
    if (!group) return;
    const buttons = [...group.querySelectorAll('button[data-case]')];
    for (const button of buttons) {
      button.addEventListener('click', () => {
        for (const item of buttons) {
          item.setAttribute('aria-pressed', String(item === button));
        }
        const message = draw(root, Number(button.dataset.case));
        root.querySelector('[role="status"]').textContent = message;
      });
    }
    group.hidden = false;
  }

  controls('wm-shortcut', (root, phase) => {
    // Discovering the opening requires a visit after the environment has changed.
    for (const map of root.querySelectorAll('.wm-map')) {
      const open = map.classList.contains('wm-ground') ? phase >= 1 : phase >= 2;
      const steps = open ? 9 : 15;
      map.dataset.gap = open ? '1' : '0';
      map.querySelector('[data-steps]').textContent = steps;
      const label = map.querySelector('.wm-map-label span').textContent;
      const path = open ? '向右穿过新开的缺口' : '向左绕过墙';
      map.querySelector('svg').setAttribute('aria-label', label + '，' + path + '，共 ' + steps + ' 步');
    }
    return [
      '右端还堵着。从左边绕过去要走 15 步，记忆和环境相符。',
      '右端已经能通行。只沿原路走，记忆里的墙就一直是完整的，计划仍要多走 6 步。',
      '试过右端的缺口，智能体才更新地图。下次从起点出发，计划就缩短到 9 步。'
    ][phase];
  });

  controls('goal-choice', (root, mode) => {
    const panel = root.querySelector('.wm-panel');
    panel.dataset.mode = mode;
    // The eight-step path is down, down, down, right, right, up, up, up.
    // After two moves the Manhattan distance rises from 2 to 4.
    const [wait, walk] = [[2, 4], [2, 0], [8, 6]][mode];
    panel.querySelector('[data-score]').textContent = mode === 2
      ? '按能实际走通的最短路计分。'
      : '只数横竖相差几格，忽略墙壁。';
    panel.querySelector('[data-wait]').textContent = wait + ' 格';
    panel.querySelector('[data-walk]').textContent = walk + ' 格';
    panel.querySelector('[data-pick]').textContent = walk < wait ? '向下绕行' : '原地等待';
    const messages = [
      '向下走两步，横竖距离之和从 2 增到 4。按这个标准，原地等待反而更好。',
      '把整段绕行算完，终点就到了。估计距离的办法没变，变的是能看到多远。',
      '仍只推演两步。把墙算进去，向下走后的余程从 8 格减到 6 格，绕行更划算。'
    ];
    panel.querySelector('svg').setAttribute('aria-label', '起点和终点隔着一道墙。' + messages[mode]);
    return messages[mode];
  });
})();
