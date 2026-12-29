const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const english = readFileSync(path.join(root, 'index.html'), 'utf8');
const chinese = readFileSync(path.join(root, 'index_ch.html'), 'utf8');

function aboutSection(html) {
  const match = html.match(/<section id="about"[\s\S]*?<\/section>/);
  assert.ok(match, 'about section must exist');
  return match[0];
}

function section(html, id) {
  const match = html.match(new RegExp(`<section id="${id}"[\\s\\S]*?<\\/section>`));
  assert.ok(match, `${id} section must exist`);
  return match[0];
}

test('Chinese introduction leads with a short role and the training data research focus', () => {
  const intro = aboutSection(chinese).split('class="social"')[0];
  assert.match(intro, /<p class="bio-lead">美团高级工程师<\/p>/);
  assert.match(intro, /我研究训练数据如何影响大模型的推理、编程和工具使用能力。/);
  assert.match(chinese, /高级工程师 @ 美团/);
});

test('English introduction gives the same role and research focus', () => {
  const intro = aboutSection(english).split('class="social"')[0];
  assert.match(intro, /<p class="bio-lead">Senior Engineer at Meituan<\/p>/);
  assert.match(intro, /I study how training data shapes reasoning, coding, and tool use in large language models\./);
  assert.match(english, /Senior Engineer @ Meituan/);
});

test('public role descriptions omit detailed internal-work terminology', () => {
  const publicDescriptions = [chinese, english].map(page => aboutSection(page).split('class="social"')[0]).join(' ');
  for (const term of ['PR/Issue', 'repo-level', 'pipeline', 'dataset', 'metric']) {
    assert.doesNotMatch(publicDescriptions, new RegExp(term, 'i'), term);
  }
});

test('bilingual homepages announce the Findings of EMNLP 2026 MUSE paper', () => {
  const paperUrl = 'https://aclanthology.org/2026.findings-emnlp.2249/';
  const title = 'MUSE: Multi-Domain Chinese User Simulation via Self-Evolving Profiles and Rubric-Guided Alignment';
  const authors = 'Zihao Liu, Hantao Zhou, <strong>Jiguo Li</strong>, Jun Xu, Jiuchong Gao, Jinghua Hao, Renqing He, Peng Wang';

  for (const html of [english, chinese]) {
    const publications = section(html, 'pub');
    assert.match(publications, new RegExp(`<a href="${paperUrl.replaceAll('.', '\\.')}">${title}</a>`));
    assert.match(publications, new RegExp(authors));
    assert.match(publications, /<span class="pub-venue badge-ccf-b">Findings of EMNLP 2026<\/span>/);
  }

  assert.match(section(english, 'news'), /2026\.08[\s\S]*MUSE[\s\S]*accepted to <strong>Findings of EMNLP 2026<\/strong>/);
  assert.match(section(chinese, 'news'), /2026\.08[\s\S]*MUSE[\s\S]*被 <strong>Findings of EMNLP 2026<\/strong> 接收/);
});

test('CV remains byte-for-byte unchanged', () => {
  const cv = readFileSync(path.join(root, 'paper/jiguo_cv.pdf'));
  const digest = createHash('sha256').update(cv).digest('hex');
  assert.equal(digest, '211c1937f15d0c548f64f6e39fb29b030b3553dca64a7769732af1fabdc96b80');
});

test('public pages do not expose a CV entry', () => {
  const publicPages = [
    path.join(root, 'index.html'),
    path.join(root, 'index_ch.html'),
    path.join(root, 'learningagi.html'),
    path.join(root, 'learningagi_ch.html'),
    path.join(root, 'blog/index.html'),
    ...readdirSync(path.join(root, 'blog/posts'))
      .filter((name) => name.endsWith('.html'))
      .map((name) => path.join(root, 'blog/posts', name)),
  ];

  for (const page of publicPages) {
    assert.doesNotMatch(readFileSync(page, 'utf8'), /href="[^"]*jiguo_cv\.pdf"/i, page);
  }
});

test('public pages use system CJK fonts and share the same Latin font request', () => {
  const files = ['index.html', 'index_ch.html', 'learningagi.html', 'learningagi_ch.html',
    'blog/index.html', 'build_blog.py', ...readdirSync(path.join(root, 'blog/posts'))
      .filter(name => name.endsWith('.html') && name !== 'tokenizer-evolution.html')
      .map(name => 'blog/posts/' + name)];
  const fonts = files.map(file => {
    const html = readFileSync(path.join(root, file), 'utf8');
    const urls = [...html.matchAll(/href="(https:\/\/fonts\.googleapis\.com\/css[^"]+)"/g)];
    assert.equal(urls.length, 1, file);
    const url = new URL(urls[0][1].replaceAll('&amp;', '&'));
    assert.deepEqual(url.searchParams.getAll('family').map(f => f.split(':')[0]),
      ['Source Serif 4', 'Source Sans 3'], file);
    assert.equal(url.searchParams.get('display'), 'swap', file);
    return url.href;
  });
  assert.equal(new Set(fonts).size, 1);
});

test('only deferred, dimensioned logos appear in the collapsed profile section', () => {
  for (const html of [english, chinese]) {
    const more = html.match(/<details id="more" class="section">([\s\S]*?)<\/details>/)[1];
    const logos = more.match(/<img [^>]*class="footer-logo"[^>]*>/g);
    assert.equal(logos.length, 6);
    for (const logo of logos) {
      assert.match(logo, /loading="lazy"/);
      assert.match(logo, /width="[1-9]\d*"/);
      assert.match(logo, /height="[1-9]\d*"/);
    }
    assert.doesNotMatch(html.match(/<img [^>]*class="portrait"[^>]*>/)[0], /loading="lazy"/);
  }
});

test('both homepages provide the same visible site-wide PV badge', () => {
  for (const html of [english, chinese]) {
    assert.match(html, /https:\/\/hits\.sh\/smallflyingpig\.github\.io\.svg\?[^"']*extraCount=10000/);
    assert.doesNotMatch(html, /busuanzi/);
    assert.doesNotMatch(html, /pageviews\.js/);
    assert.equal((html.match(/hm\.baidu\.com/g) || []).length, 1);
  }
});

test('PV counter copy is localized', () => {
  assert.match(english, /alt="Total visits"/);
  assert.match(chinese, /alt="累计访问"/);
});

test('News announces peer-reviewed papers and excludes preprint releases in both languages', () => {
  for (const html of [english, chinese]) {
    const news = section(html, 'news').split('<details>')[0];
    assert.doesNotMatch(section(html, 'news'), /arxiv|preprint|预印本/i);
    for (const id of ['2026.findings-emnlp.2249', '2026.acl-long.1110', '10.1109/ICIVC70586.2026.11686488']) {
      assert.equal(news.split(id).length, 2);
    }
  }
});

test('all tabs and touch shortcuts use the kitten icon', () => {
  const pages = ['index.html','index_ch.html','learningagi.html','learningagi_ch.html','blog/index.html',
    ...readdirSync(path.join(root, 'blog/posts')).filter(name => name.endsWith('.html')).map(name => 'blog/posts/' + name)];
  for (const file of pages) {
    const html = readFileSync(path.join(root,file), 'utf8');
    const icons = [...html.matchAll(/<link rel="(?:apple-touch-icon|icon)"[^>]*href="([^"]+)"/g)];
    assert.deepEqual(icons.map(match => path.resolve(root, path.dirname(file), match[1])),
      ['kitten-32.png', 'kitten.svg', 'kitten-touch.png'].map(name => path.join(root, 'img', name)));
  }
});

test('the five new works appear once in both publications lists with matching authors', () => {
  for (const id of ['2608.10021', '2608.08650', '10.1109/ICIVC70586.2026.11686488', '2601.09382', '2510.21244']) {
    const cards = [english, chinese].map(page => {
      const matches = section(page, 'pub').split('class="pub-card').filter(card => card.includes(id));
      assert.equal(matches.length, 1);
      assert.match(matches[0], /<strong>Jiguo Li<\/strong>/);
      assert.match(matches[0], id.startsWith('10.') ? /ICIVC 2026/ : /arXiv (preprint|预印本) 20/);
      return matches[0].split('<span class="pub-venue')[0];
    });
    assert.equal(cards[0], cards[1]);
  }
});

test('publication groups match across languages, are newest first and label every preprint', () => {
  const lists = [english, chinese].map(html => {
    const [published, drafts] = section(html,'pub').split('id="preprints"');
    const grouped = [published, drafts].map((group,i) => {
      const years = [...group.matchAll(/class="pub-venue[^"]*">[^<]*(20\d\d)<\/span>/g)].map(m => Number(m[1]));
      assert.equal(years.length, i ? 4 : 12);
      assert.deepEqual(years, [...years].sort((a,b) => b-a));
      const papers = [...group.matchAll(/class="pub-title"><a href="([^"]+)"/g)].map(m => m[1]);
      assert.equal(papers.length, years.length);
      assert.equal((group.match(/preprint-label">arXiv (预印本|preprint) /g)||[]).length, i ? 4 : 0);
      return papers;
    });
    assert.equal(new Set(grouped.flat()).size, 16);
    return grouped;
  });
  assert.deepEqual(lists[0], lists[1]);
});
