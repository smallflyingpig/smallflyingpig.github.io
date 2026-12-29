function initMenu(document, win, nav, menu) {
  function close() { menu.setAttribute('aria-expanded', 'false'); }
  menu.addEventListener('click', () => {
    menu.setAttribute('aria-expanded', menu.getAttribute('aria-expanded') !== 'true');
  });
  document.addEventListener('click', e => { if (!menu.contains(e.target)) close(); });
  document.addEventListener('focusin', e => { if (!nav.contains(e.target)) close(); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
      close();
      menu.focus();
    }
  });
  win.matchMedia('(max-width:768px)').addEventListener('change', close);
}

if (typeof module !== 'undefined' && module.exports) module.exports = {initMenu};
if (typeof document !== 'undefined') (() => {
  const nav = document.querySelector('.top-nav');
  const menu = document.getElementById('menu');
  const links = [...nav.querySelectorAll('.primary-nav a')];
  const home = document.querySelector('.home');
  const community = document.querySelector('.community');
  const archive = document.querySelector('.archive');
  const language = nav.querySelector('.language-switch');
  const switcher = language.querySelector('a');
  const current = language.querySelector('span');
  const query = new URLSearchParams(location.search);
  const langKey = 'navigationLanguage';
  let lang = document.documentElement.lang.startsWith('zh') ? 'zh' : 'en';
  try {
    if (!home && !community) lang = query.get('lang') || localStorage.getItem(langKey) || lang;
    localStorage.setItem(langKey, lang === 'en' ? 'en' : 'zh');
  } catch { /* Storage is optional. */ }

  const atPageEnd = () => scrollY > 0 && scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
  if (home) {
    const panels = [...home.querySelectorAll('details[id]')];
    const allPapers = home.querySelector('[data-all-papers]');
    allPapers?.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      home.querySelectorAll('details.pub-group').forEach(panel => { panel.open = true; });
    });
    // Reveal the target before the browser scrolls, including old links such as #awards.
    function reveal(hash) {
      const target = document.getElementById(hash.slice(1));
      const panel = target?.closest('details');
      if (panel && !panel.open) {
        panel.open = true;
        target.scrollIntoView();
      }
    }
    const expanded = query.get('open')?.split(',') || [];
    for (const panel of panels) {
      if (expanded.includes(panel.id)) panel.open = true;
    }
    reveal(location.hash);
    window.addEventListener('hashchange', () => reveal(location.hash));
    home.querySelector('a[href="#preprints"]')?.addEventListener('click', () => reveal('#preprints'));
    function readingAnchor() {
      if (scrollY <= 100) return '';
      const sections = [...home.querySelectorAll('.section, .pub-group, .pub-card[id], details[id], #work, #education')]
        .filter(el => !el.closest('details:not([open])'));
      // A short final section cannot always scroll all the way up to the header.
      if (atPageEnd()) {
        const target = sections.find(el => '#' + el.id === location.hash && el.getBoundingClientRect().top >= nav.offsetHeight);
        if (target) return target.id;
        return document.getElementById('more')?.open ? 'more' : 'profile';
      }
      return sections.filter(el => el.getBoundingClientRect().top <= 116).pop()?.id || '';
    }
    function syncSwitch() {
      const next = new URL(switcher.href);
      next.hash = readingAnchor();
      const open = panels.filter(panel => panel.open).map(panel => panel.id);
      if (open.length) next.searchParams.set('open', open.join(','));
      else next.searchParams.delete('open');
      switcher.href = next.href;
    }
    switcher.addEventListener('click', syncSwitch);
    switcher.addEventListener('focus', syncSwitch);
    switcher.addEventListener('pointerenter', syncSwitch);
  } else if (community) {
    const syncSection = () => { switcher.hash = location.hash; };
    syncSection();
    window.addEventListener('hashchange', syncSection);
  } else {
    const english = lang === 'en';
    const root = archive ? '../' : '../../';
    const homePath = root + (english ? 'index.html' : 'index_ch.html');
    nav.querySelector('.brand').href = homePath;
    links[0].href = homePath;
    links[2].href = homePath + '#pub';
    links[3].href = homePath + '#profile';
    if (english) {
      nav.lang = 'en';
      menu.setAttribute('aria-label', 'Navigation');
      language.setAttribute('aria-label', 'Navigation language');
      document.getElementById('primary').setAttribute('aria-label','Navigation');
      const communityLink = nav.querySelector('a[href$="learningagi_ch.html"]');
      if (communityLink) communityLink.href = root + 'learningagi.html';
      ['Home','Blog','Research','About'].forEach((label,i) => { links[i].textContent = label; });
      current.textContent = 'EN';
      switcher.textContent = '中文';
      const label = (selector, text) => {
        const el = document.querySelector(selector);
        if (el) el.textContent = text;
      };
      label('.article-toc-label', 'Contents');
      label('.blog-back','← Back to blog');
      if (archive) {
        label('#pageTitle', 'Blog');
        label('.blog-intro', 'Notes in Chinese on language models, papers and engineering.');
        document.getElementById('catFilter').setAttribute('aria-label','Categories');
        label('#archiveLabel','Years');
        label('#tagLabel','Topic');
        label('#clearFilters','Clear filters');
        label('#retryLoad','Retry');
        label('#postStatus','Loading posts…');
        const input = document.getElementById('search');
        input.placeholder = 'Search titles, summaries or tags';
        input.setAttribute('aria-label','Search posts');
      }
    }
    const next = new URL(location.href);
    next.searchParams.set('lang', english ? 'zh' : 'en');
    switcher.href = next.href;
    switcher.title = english ? '切换导航语言，正文为中文' : 'English navigation · Articles in Chinese';
    switcher.addEventListener('click', () => {
      const url = new URL(location.href);
      url.searchParams.set('lang', english ? 'zh' : 'en');
      switcher.href = url.href;
    });
    const back = document.querySelector('.blog-back');
    if (back) {
      const ref = document.referrer && new URL(document.referrer);
      const list = new URL(back.href);
      if (ref && ref.origin === list.origin && ref.pathname === list.pathname) {
        ref.searchParams.delete('lang');
        back.href = links[1].href = ref.href;
      }
    }
  }

  initMenu(document, window, nav, menu);

  const toc = document.querySelector('.article-toc');
  const progress = document.getElementById('progress');
  if (toc) {
    const panel = toc.querySelector('details');
    const wide = matchMedia('(min-width:1050px)');
    const summary = panel.querySelector('summary');
    document.addEventListener('keydown', event => {
      if (!wide.matches && panel.open && event.key === 'Escape') {
        panel.open = false;
        summary.focus();
      }
    });
    document.addEventListener('click', event => {
      if (!wide.matches && !toc.contains(event.target)) panel.open = false;
    });
    const resize = () => { panel.open = wide.matches; };
    resize();
    wide.addEventListener('change', resize);
    toc.addEventListener('click', e => {
      if (!wide.matches && e.target.closest('a')) panel.open = false;
    });
  }
  const targets = (home ? [links[2], links[3]] : [...document.querySelectorAll('.toc a[href^="#"]')])
    .map(a => [a, document.getElementById(decodeURIComponent(a.hash.slice(1)))])
    .filter(([, el]) => el);
  let active = links.find(a => a.classList.contains('active'));
  function update() {
    if (progress) {
      const max = document.documentElement.scrollHeight - innerHeight;
      progress.style.transform = 'scaleX(' + (max > 0 ? Math.min(1, scrollY / max) : 0) + ')';
    }
    let next = home ? links[0] : null;
    for (const [a,el] of targets) {
      if (el.getBoundingClientRect().top <= (toc && innerWidth < 1050 ? 145 : 116)) next = a;
    }
    if (home && atPageEnd()) next = links[3];
    if (next === active || (!home && !toc)) return;
    if (home || active?.closest('.toc')) {
      active?.classList.remove('active');
      active?.removeAttribute('aria-current');
    }
    active = next;
    if (next) {
      next.classList.add('active');
      next.setAttribute('aria-current','location');
      if (toc && toc.querySelector('details').open && toc.clientHeight && next.getBoundingClientRect().bottom > toc.getBoundingClientRect().bottom)
        toc.scrollTop += next.getBoundingClientRect().bottom - toc.getBoundingClientRect().bottom + 30;
      if (toc && toc.querySelector('details').open && next.getBoundingClientRect().top < toc.getBoundingClientRect().top)
        toc.scrollTop -= toc.getBoundingClientRect().top - next.getBoundingClientRect().top + 30;
    }
  }
  update();
  window.addEventListener('scroll', update, {passive:true});
  window.addEventListener('resize', update);
  window.addEventListener('load', update);
})();

if (typeof document !== 'undefined') {
  const slider = document.querySelector('#distance');
  if (slider) {
    const example = slider.closest('details');
    if (example) {
      const mobile = window.matchMedia('(max-width:768px)');
      const setDefault = () => { example.open = !mobile.matches; };
      setDefault();
      mobile.addEventListener('change', setDefault);
    }
    const figure = slider.closest('figure');
    const results = figure.querySelectorAll('code output');
    const english = document.documentElement.lang === 'en';
    function compare() {
      const d = slider.valueAsNumber;
      figure.querySelector('#value').value = d.toFixed(1);
      [d < 1, d <= 1].forEach((pass, i) => {
        results[i].value = pass ? 'True' : 'False';
        results[i].classList.toggle('pass', pass);
      });
      const messages = english
        ? ['Below 1, both conditions hold.', 'At exactly 1, only the second condition holds.', 'Above 1, neither condition holds.']
        : ['距离小于 1，两个条件都成立。', '距离恰好为 1，只有第二个条件成立。', '距离大于 1，两个条件都不成立。'];
      figure.querySelector('p').textContent = messages[Math.sign(d - 1) + 1];
    }
    slider.addEventListener('input', compare);
    compare();
  }
}
