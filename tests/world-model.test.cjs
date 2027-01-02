'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const slug = '2026-04-World Model：过去、现在和未来';
const article = fs.readFileSync(path.join(root, 'blog/posts', slug + '.html'), 'utf8');
const figures = [...article.matchAll(/<figure\b[^>]*>[^]*?<\/figure>/g)].map(m => m[0]);
const figure = id => figures.find(f => f.includes('id="' + id + '"'));

test('World Model figures, contents and in-article links resolve in the original post', () => {
  const index = JSON.parse(fs.readFileSync(path.join(root, 'blog/index.json'), 'utf8'));
  const posts = index.filter(x => x.slug === slug);
  assert.equal(posts.length, 1);
  assert.ok(article.includes('<h1 class="blog-detail-title">' + posts[0].title + '</h1>'));
  const ids = new Set([...article.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
  for (const [, hash] of article.matchAll(/href="#([^"]+)"/g)) {
    assert.ok(ids.has(decodeURIComponent(hash)), hash);
  }
  for (const type of ['图', '表']) {
    const ids = [...article.matchAll(new RegExp('<figcaption><b>' + type + ' (\\d+)</b>', 'g'))];
    assert.ok(ids.length);
    ids.forEach((m, i) => assert.equal(+m[1], i + 1));
  }
});

test('The contents follow the five chapters and each result links to its research question', () => {
  const headings = [...article.matchAll(/<h([23]) id="([^"]+)"/g)];
  const chapters = headings.filter(m => m[1] === '2').map(m => m[2]);
  assert.deepEqual(chapters, [
    '世界模型的由来', '世界模型需要预测什么', '谁来推演动作的后果',
    '今天的世界模型有多可靠', '未来的研究方向'
  ]);
  const toc = article.match(/<nav class="article-toc"[^]*?<\/nav>/)[0];
  const links = html => [...html.matchAll(/href="#([^"]+)"/g)].map(m => decodeURIComponent(m[1]));
  assert.deepEqual(links(toc), headings.map(m => m[2]));

  const sections = article.split(/<h2\b/);
  const topics = chapter => [...sections[chapter].matchAll(/<h3 id="([^"]+)"/g)].map(m => m[1]);
  const results = topics(4);
  const questions = topics(5);
  const rows = [...figure('wm-evidence').matchAll(/<tr><th scope="row">[^]*?<\/tr>/g)];
  assert.equal(rows.length, 4);
  assert.equal(results.length, rows.length);
  assert.equal(questions.length, rows.length);
  rows.forEach(([row], i) => assert.deepEqual(links(row), [results[i], questions[i]]));
});

test('The transfer chart uses a single 2,100-step scale for both environments', () => {
  const cells = [...figure('wm-transfer').matchAll(/<td><(?:strong|span)>([\d,]+)<[^]*?width:([\d.]+)%/g)];
  assert.equal(cells.length, 10);
  for (const [, value, percent] of cells) {
    assert.ok(Math.abs(Number(value.replace(',', '')) / 21 - Number(percent)) <= 0.00005);
  }
});

test('Minecraft gains in percentage points agree with both reported success rates', () => {
  const rows = [...figure('wm-mine').matchAll(/<td>([\d.]+)%<\/td><td>([\d.]+)%<\/td><td>([^<]+)<\/td>/g)];
  assert.equal(rows.length, 6);
  for (const [, before, after, delta] of rows) {
    assert.equal((Number(after) - Number(before)).toFixed(1), delta.replace('+', '').replace('−', '-'));
  }
});

test('Maze route lengths agree with the annotated grid and the no-script view', () => {
  // The SVG paths follow cell centers and consist only of horizontal and vertical segments.
  function steps(d) {
    const [, x0, y0, rest] = /^M(\d+) (\d+)([HV\d]+)$/.exec(d);
    const cursor = { H: +x0, V: +y0 };
    let total = 0;
    for (const [, axis, value] of rest.matchAll(/([HV])(\d+)/g)) {
      const delta = Math.abs(cursor[axis] - value);
      assert.equal(delta % 34, 0);
      total += delta / 34;
      cursor[axis] = Number(value);
    }
    return total;
  }
  const lengths = (id, name) => [...figure(id).matchAll(new RegExp('<path class="' + name + '[^"]*" d="([^"]+)"', 'g'))].map(m => steps(m[1]));
  assert.deepEqual(lengths('wm-shortcut', 'wm-route'), [15, 9, 15, 9]);
  assert.deepEqual(lengths('goal-choice', 'wm-route'), [2, 8]);
  assert.deepEqual(lengths('goal-choice', 'wm-rest'), [4, 6]);
  for (const id of ['wm-shortcut', 'goal-choice']) {
    assert.match(figure(id), /class="wm-controls"[^>]*\bhidden\b/);
    assert.equal(figure(id).match(/aria-pressed="true"/g).length, 1);
    assert.match(figure(id), /role="status">[^<]+/);
  }
});
