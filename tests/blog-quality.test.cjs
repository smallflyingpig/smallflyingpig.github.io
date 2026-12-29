const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { readFileSync, readdirSync, statSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const assets = path.join(root, 'blog', 'assets');
const posts = path.join(root, 'blog', 'posts');
const read = name => readFileSync(name, 'utf8');
const pages = JSON.parse(read(path.join(root, 'blog/index.json')));

test('published articles render tables and contain no unfinished editorial notes or raw diagrams', () => {
  const files = readdirSync(path.join(root, '_posts')).filter(f => f.endsWith('.md'));
  const sources = new Map(files.map(f => [f.replace(/^\d{4}-\d{2}-\d{2}-/, '').slice(0, -3), f]));
  for (const { slug } of pages) {
    const markdown = read(path.join(root, '_posts', sources.get(slug)));
    const html = read(path.join(posts, slug + '.html'));
    assert.doesNotMatch(html, /待填写|待截图|本地\s*PDF|class="language-mermaid"/i, slug);
    // A missing blank line can leave the entire table as a paragraph of pipes.
    const prose = markdown.replace(/^```[^\n]*\n[^]*?^```\s*$/gm, '');
    const tables = prose.match(/^\|(?:\s*:?-+:?\s*\|){2,}[ \t]*$/gm) || [];
    const rendered = html.match(/<table(?:\s|>)/g) || [];
    assert.ok(rendered.length >= tables.length, slug + ' has an unrendered Markdown table');
  }
});

test('the five case studies link to their diagrams, examples and companion articles', () => {
  const studies = [
    '2026-04-CodePretrainData-Survey',
    '2026-04-World Model：过去、现在和未来',
    '2023-09-LongLoRA-Chen-CUHK',
    '2026-03-TerminalBench-Berkeley',
    '2023-05-DPO-Rafailov-Stanford',
  ];
  for (const slug of studies) {
    const html = read(path.join(posts, slug + '.html'));
    assert.match(html, /<figure\b/, slug);
    for (const [, value] of html.matchAll(/\b(?:src|href|srcset)="([^"]+)"/g)) {
      if (/^(?:[a-z]+:|\/\/|#)/i.test(value)) continue;
      for (const resource of value.split(/,\s+/)) {
        const url = resource.split(/[?#]/)[0].replace(/\s+[\d.]+[wx]$/, '');
        if (!url) continue;
        const target = decodeURIComponent(url.replaceAll('&amp;', '&'));
        const file = target.startsWith('/') ? path.join(root, target) : path.resolve(posts, target);
        assert.ok(statSync(file, { throwIfNoEntry: false })?.size > 0, slug + ' → ' + target);
      }
    }
  }
});

function example(...args) {
  const python = process.env.BLOG_PYTHON || path.join(root, '.venv/bin/python');
  const r = spawnSync(python, args, { cwd: assets, encoding: 'utf8', timeout: 30000 });
  assert.equal(r.status, 0, r.error?.message || r.stderr || r.stdout);
  return r.stdout.replaceAll('\r\n', '\n');
}

test('the archived repository graphs reproduce both filtering policies row for row', () => {
  const rows = example('code-pretrain/audit.py', 'code-data/reproduction.zip');
  assert.equal(rows, read(path.join(assets, 'code-pretrain/counts.csv')));
  assert.equal(rows.trim().split('\n').length, 1 + 2 * 24);
});

test('the five isolated Git recovery cases reproduce the published state checks', () => {
  assert.equal(example('terminal-bench/verify.py'), read(path.join(assets, 'terminal-bench/outcomes.csv')));
});

test('LongLoRA visibility, training costs and DPO comparison examples remain reproducible', () => {
  assert.match(example('longlora/check.py'), /65536 time saved 43\.35%.*memory saved 1\.83%/);
  const outcomes = example('dpo/compare.py');
  assert.match(outcomes, /61 57 4\n61 57 50\n61 57 100/);
  assert.match(outcomes, /0\.307485 .*0\.102165.*\n.*0\.307485 .*0\.432991/);
});
