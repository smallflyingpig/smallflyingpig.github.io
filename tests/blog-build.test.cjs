const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const pythonBin = process.env.BLOG_PYTHON || path.join(root, '.venv/bin/python');

function runPython(source, input = '') {
  const result = spawnSync(pythonBin, ['-c', source], {
    cwd: root,
    encoding: 'utf8',
    input,
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout;
}

test('Markdown rendering preserves LaTeX until MathJax processes it', () => {
  const formula = String.raw`$$\mathcal{L}_{DPO} = \mathbb{E}_{x \sim \mathcal{D}} \pi_{ref}(y_{<t})$$`;
  const html = runPython('import sys, build_blog; print(build_blog.render(sys.stdin.read()))', formula);

  assert.match(html, /\$\$\\mathcal\{L\}_\{DPO\}/);
  assert.match(html, /\\pi_\{ref\}\(y_\{&lt;t\}\)/);
  assert.doesNotMatch(html, /<em>|<\/em>/);
});

test('generated articles expose a useful TOC, footnotes, and scrollable tables', () => {
  const body = [
    '# Fixture title',
    '',
    '## 第一节',
    '',
    '正文[^source]',
    '',
    '### $S^2$ Attention',
    '',
    '| 列一 | 列二 |',
    '| --- | --- |',
    '| $x_i$ | value |',
    '',
    '[^source]: [Primary source](https://example.com/paper)',
  ].join('\n');
  const meta = JSON.stringify({ title: 'Fixture title', date: '2026-08-25', category: 'tech', tags: [] });
  const pythonSource = 'import json,sys,build_blog; print(build_blog.gen(json.loads(sys.argv[1]), sys.stdin.read(), "fixture"))';
  const result = spawnSync(pythonBin, ['-c', pythonSource, meta], { cwd: root, encoding: 'utf8', input: body });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const html = result.stdout;

  assert.equal((html.match(/class="blog-detail-title"/g) || []).length, 1);
  assert.doesNotMatch(html, /class="blog-detail-cover"/);
  assert.doesNotMatch(html, /<div class="blog-detail-body"><h1/,
    'the Markdown title must not duplicate the article header');
  assert.match(html, /class="article-toc"/);
  assert.match(html, /href="#第一节"/);
  assert.match(html, /class="footnote"/);
  assert.match(html, /class="table-scroll"/);
  assert.match(html, /\$x_i\$/);
  assert.doesNotMatch(html, /MATHPLACEHOLDER/i);
});

test('an optional cover follows the article header with reserved space', () => {
  const html = runPython(
    'import json,sys,build_blog; print(build_blog.gen(json.load(sys.stdin), "## Section", "fixture"))',
    JSON.stringify({
      title: 'Fixture',
      cover: '../assets/hero.webp',
      cover_alt: 'Code & "worlds"',
      cover_width: '1774',
      cover_height: '887',
    }),
  );
  assert.match(html, /<\/header>\s*<img class="blog-detail-cover"[^>]*>[\s\S]*?<div class="blog-detail-body">/);
  assert.ok(html.includes('src="../assets/hero.webp"'));
  assert.ok(html.includes('alt="Code &amp; &quot;worlds&quot;"'));
  assert.ok(html.includes('width="1774" height="887"'));
});

test('MathJax delimiters survive the Python and JavaScript escaping layers', () => {
  const html = runPython(
    'import build_blog; print(build_blog.gen({"title":"Fixture","tags":[]}, "## Section", "fixture"))',
  );

  assert.ok(html.includes(String.raw`inlineMath: [['$', '$'], ['\\(', '\\)']]`));
  assert.ok(html.includes(String.raw`displayMath: [['$$', '$$'], ['\\[', '\\]']]`));
});

test('reference sections contain real links instead of placeholders or dead prose entries', () => {
  const posts = readdirSync(path.join(root, '_posts')).filter((name) => name.endsWith('.md'));
  for (const name of posts) {
    const markdown = readFileSync(path.join(root, '_posts', name), 'utf8');
    const referenceSection = markdown.match(/^## (?:参考文献|参考资料)[\s\S]*$/m)?.[0];
    if (!referenceSection) continue;

    assert.doesNotMatch(referenceSection, /\{论文引用的主要参考文献\}|见原论文 References/, name);
    for (const line of referenceSection.split('\n')) {
      if (!/^\s*(?:-|\d+\.)\s+/.test(line)) continue;
      assert.match(line, /\[[^\]]+\]\(https:\/\/[^)]+\)/, `${name}: ${line}`);
    }
  }
});

test('blog pages use the shared navigation menu in the header', () => {
  const pages = [
    path.join(root, 'blog/index.html'),
    ...readdirSync(path.join(root, 'blog/posts'))
      .filter((name) => name.endsWith('.html'))
      .map((name) => path.join(root, 'blog/posts', name)),
  ];

  for (const page of pages) {
    const html = readFileSync(page, 'utf8');
    assert.match(html, /<nav class="top-nav"[^]*?<button id="menu" aria-expanded="false" aria-controls="primary"/);
    assert.match(html, /<script src="[^"]*js\/site\.js(?:\?v=[\d-]+)?"><\/script>/);
    assert.doesNotMatch(html, /sidebar-toggle/);
    assert.doesNotMatch(html, /onclick="toggleSidebar\(\)"/);
  }
});

test('plain-text excerpts remove Markdown, formulas, code blocks, tables, and hidden HTML', () => {
  const body = [
    '# Title to omit',
    '',
    '## Heading to omit',
    '',
    '这是**清晰说明**，包含 [参考资料](https://example.com) 和 `LoRA`。',
    '',
    '$$\\mathcal{L}_{DPO} = x_y$$',
    '',
    '```python',
    'print("skip code")',
    '```',
    '',
    '| Skip table | Value |',
    '| --- | --- |',
    '| A | B |',
    '',
    '<script>alert("skip script")</script>',
    '',
    '后续正文 &amp; 补充。',
  ].join('\n');
  const excerpt = runPython('import sys,build_blog; print(build_blog.plain_excerpt(sys.stdin.read()))', body).trim();
  assert.equal(excerpt, '这是清晰说明，包含 参考资料 和 LoRA。 后续正文 & 补充。');
});

test('fallback excerpts handle missing, empty, formula-only, and truncated formula metadata', () => {
  const source = 'import build_blog,json; print(json.dumps([build_blog.excerpt(meta, "正文说明。") for meta in [{}, {"excerpt":""}, {"excerpt":r"$$\\pi_{ref}"}, {"excerpt":r"$x_i$"}]], ensure_ascii=False))';
  assert.deepEqual(JSON.parse(runPython(source)), ['正文说明。', '正文说明。', '正文说明。', '正文说明。']);
  const short = runPython('import build_blog; print(build_blog.plain_excerpt("文" * 200))').trim();
  assert.equal(short.length, 151);
  assert.ok(short.endsWith('…'));
});

test('article metadata is escaped in titles, attributes, categories, tags, and description', () => {
  const meta = JSON.stringify({ title: '<img src=x onerror="bad">', date: '" onmouseover="bad', category: 'tech" onclick="bad', tags: ['<script>bad</script>'], excerpt: '普通摘要 " & < >' });
  const result = spawnSync(pythonBin, ['-c', 'import json,sys,build_blog; print(build_blog.gen(json.loads(sys.argv[1]), "正文", "fixture"))', meta], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /<h1 class="blog-detail-title">&lt;img src=x onerror=&quot;bad&quot;&gt;<\/h1>/);
  assert.match(result.stdout, /<span class="tag-item">&lt;script&gt;bad&lt;\/script&gt;<\/span>/);
  assert.match(result.stdout, /class="blog-card-cat other"/);
  assert.doesNotMatch(result.stdout, /<img src=x|<script>bad|" onclick="bad|" onmouseover="bad/);
});

test('all committed cards have concise Chinese summaries without source syntax', () => {
  const posts = JSON.parse(readFileSync(path.join(root, 'blog/index.json'), 'utf8'));
  assert.equal(posts.length, readdirSync(path.join(root, '_posts')).filter(name => name.endsWith('.md')).length);
  for (const post of posts) {
    assert.match(post.excerpt, /[\u3400-\u9fff]/, post.slug);
    assert.ok(post.excerpt.length <= 150, post.slug);
    assert.doesNotMatch(post.excerpt, /\$|\\[a-z]+|\*\*|```|^[-#]|标题.*作者|<[^>]*>/, post.slug);
  }
});

test('frontmatter ends only at a full delimiter line, not dashes inside an excerpt', () => {
  const input = '---\r\ntitle: Fixture\r\nexcerpt: 表格 | --- | data\r\n---\r\n\r\n# Fixture\r\n\r\n正文。';
  const result = JSON.parse(runPython('import sys,json,build_blog; print(json.dumps(build_blog.parse_fm(sys.stdin.read()), ensure_ascii=False))', input));
  assert.equal(result[0].excerpt, '表格 | --- | data');
  assert.equal(result[1], '# Fixture\r\n\r\n正文。');
});


test('article category labels match the Chinese blog index', () => {
  const result = JSON.parse(runPython('import build_blog,json; print(json.dumps([build_blog.gen({"title":"Fixture","category":cat}, "正文", "fixture") for cat in ["tech", "essay", "other", "longform", "note"]], ensure_ascii=False))'));
  for (const [index, label] of ['技术', '随笔', '其他', '深度文章', '论文笔记'].entries()) {
    assert.match(result[index], new RegExp(`class="blog-card-cat [^"]+">${label}</span>`));
  }
});

test('only posts with math request the external typesetter', () => {
  const render = body => runPython(
    'import sys,build_blog; print(build_blog.gen({}, sys.stdin.read(), "example"))', body);
  assert.doesNotMatch(render('普通文章'), /tex-svg\.js/);
  assert.match(render('公式 $x+y$'), /tex-svg\.js/);
});

test('homepage preserves editorial order and backfills only the latest two distinct articles', () => {
  const data = runPython(`
import build_blog as b, json
posts = [
    {'slug': s, 'date': '2026-12-' + day, 'title': s}
    for s, day in [('older', '03'), ('pinned', '30'), ('second', '29'), ('first', '01'),
                   ('new b', '28'), ('new a', '28')]
]
c = {'featured':'pinned', 'selected':['first','second']}
names = lambda: [p['slug'] for p in b.homepage_posts(posts,c)]
old = names()
posts.append({'slug':'tomorrow', 'date':'2026-12-31', 'title':'Tomorrow'})
print(json.dumps([old,names()]))
for bad in [['first'],['pinned','second'],['first','first'],['first','missing']]:
    try: b.homepage_posts(posts, dict(c, selected=bad))
    except ValueError: continue
    raise AssertionError(bad)
`);
  assert.deepEqual(JSON.parse(data), [
    ['pinned','first','second','new b','new a'],
    ['pinned','first','second','tomorrow','new b'],
  ]);
});

test('homepage titles are escaped, localized and use one encoded post filename', () => {
  const html = runPython(`
import build_blog as b
p = {'title': '标题 <test>', 'date': '2026-12-31', 'slug': '新 & tests'}
c = {'intros': {}, 'titles_en': {p['slug']:'Legacy & title'}}
print(b.home_links([p,dict(p,title_en='New <title>')],c,'en'))
print(b.home_feature(dict(p,slug='other'),c,'en'))
`);
  assert.match(html, /blog\/posts\/%E6%96%B0%20%26%20tests\.html/);
  assert.match(html, /Legacy &amp; title/);
  assert.match(html, /New &lt;title&gt;/);
  assert.match(html, /<span lang="zh-CN">标题 &lt;test&gt;<\/span>/);
  assert.doesNotMatch(html, /#video|id="distance"/);
});

test('rebuilding either homepage is idempotent and refuses missing slots', () => {
  runPython(`
import build_blog as b, json
config = json.loads((b.BASE / 'homepage-writing.json').read_text())
posts = b.homepage_posts(json.loads((b.BLOG / 'index.json').read_text()), config)
for lang, name in [('zh','index_ch.html'),('en','index.html')]:
    page = (b.BASE / name).read_text()
    assert b.render_homepage(page, posts, config, lang) == page, name
    swapped = b.render_homepage(page, [posts[3],posts[1],posts[2],posts[0],posts[4]], config, lang)
    assert '#video' not in swapped and 'id="distance"' not in swapped
    assert b.render_homepage(swapped, posts, config, lang) == page
    try: b.render_homepage(page.replace('<!-- latest -->',''), posts, config, lang)
    except ValueError: continue
    raise AssertionError('missing marker accepted')
`);
});

test('the interactive code essay keeps its video and demo even after switching features', () => {
  const features = JSON.parse(runPython(`
import build_blog as b, json
config = json.loads((b.BASE / 'homepage-writing.json').read_text())
posts = json.loads((b.BLOG / 'index.json').read_text())
post = next(p for p in posts if p['slug'] == 'code-data-and-intelligence')
print(json.dumps([b.home_feature(post, config, lang) for lang in ['en','zh']]))
`));
  for (const home of features) {
    assert.equal((home.match(/id="distance"/g) || []).length, 1);
    assert.match(home, /<details[^>]*>\s*<summary>[^<]+<\/summary>\s*<figure class="boundary">/);
    assert.match(home, /id="distance" min="0" max="2" value="1" step="0.1"/);
    const post = home.match(/href="(blog\/posts\/[^"]+)#video"/)[1];
    const html = readFileSync(path.join(root, post), 'utf8');
    assert.match(html, /<video id="video" controls/);
    assert.match(html, /<img [^>]*width="\d+" height="\d+" loading="lazy"/);
  }
});
