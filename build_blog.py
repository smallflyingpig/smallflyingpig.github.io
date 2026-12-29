#!/usr/bin/env python3
"""Build the static blog with protected LaTeX and academic article markup."""

import html
import json
import re
from html.parser import HTMLParser
from pathlib import Path

try:
    import markdown
    from markdown.extensions.toc import slugify_unicode
except ImportError as exc:
    raise SystemExit(
        "Python Markdown is required. Run: "
        "python3 -m venv .venv && .venv/bin/pip install -r requirements.txt"
    ) from exc

BASE = Path(__file__).parent
POSTS = BASE / "_posts"
BLOG = BASE / "blog"
OUT = BLOG / "posts"
MATH_PATTERN = re.compile(
    r"\$\$[\s\S]+?\$\$"
    r"|\\\[[\s\S]+?\\\]"
    r"|(?<!\\)\$(?!\$)[^\n]+?(?<!\\)\$"
    r"|\\\([^\n]+?\\\)"
)
FENCED_CODE_PATTERN = re.compile(r"(```[\s\S]*?```|~~~[\s\S]*?~~~)")


class ExcerptText(HTMLParser):
    """Extract readable prose without markup, code, tables, or hidden content."""

    excluded = {'script', 'style', 'pre', 'table', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'}
    blocks = {'p', 'div', 'li', 'blockquote', 'br'}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.hidden = []

    def handle_starttag(self, tag, attrs):
        if tag in self.excluded:
            self.hidden.append(tag)
        elif not self.hidden and tag in self.blocks:
            self.parts.append(' ')

    def handle_endtag(self, tag):
        if self.hidden:
            if tag == self.hidden[-1]:
                self.hidden.pop()
        elif tag in self.blocks:
            self.parts.append(' ')

    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(data)


def plain_excerpt(source, limit=150):
    """Strip Markdown and TeX before truncating, so cards never show fragments."""
    source = FENCED_CODE_PATTERN.sub(' ', source)
    source = re.sub(r'(?:```|~~~)[\s\S]*$', ' ', source)
    source = MATH_PATTERN.sub(' ', source)
    # A manually clipped excerpt may end halfway through a formula.
    source = re.sub(r'(?<!\\)\$[^\n]*|\\[\[(][^\n]*', ' ', source)
    parser = ExcerptText()
    parser.feed(markdown.markdown(source, extensions=['tables', 'fenced_code']))
    parser.close()
    text = re.sub(r'\s+', ' ', ''.join(parser.parts)).strip()
    if len(text) <= limit:
        return text
    shortened = text[:limit].rstrip()
    # Prefer a complete sentence if one ends near the length limit.
    ends = [shortened.rfind(mark) for mark in ('。', '！', '？', '. ', '! ', '? ')]
    last_end = max(ends)
    if last_end >= limit // 2:
        return shortened[:last_end + 1]
    return shortened + '…'


def excerpt(meta, body):
    return plain_excerpt(str(meta.get('excerpt', ''))) or plain_excerpt(body) or '暂无摘要。'

def parse_fm(c):
    opening = re.match(r'\A---[ \t]*\r?\n', c)
    if not opening: return {}, c
    closing = re.search(r'^---[ \t]*\r?$', c[opening.end():], re.MULTILINE)
    if not closing: return {}, c
    end = opening.end() + closing.start()
    body_start = opening.end() + closing.end()
    fm, body = c[opening.end():end].strip(), c[body_start:].strip()
    m = {}
    for l in fm.split('\n'):
        if ':' in l:
            k, v = l.split(':', 1)
            k, v = k.strip(), v.strip()
            if v.startswith('['): v = [x.strip() for x in v[1:-1].split(',')]
            m[k] = v
    return m, body

def slug(f):
    n = f.stem
    return n[11:] if re.match(r'\d{4}-\d{2}-\d{2}-', n) else n

def strip_redundant_title(body, title):
    """Remove a leading Markdown H1 when the page header already shows it."""
    match = re.match(r"^\s*#\s+(.+?)\s*(?:\n|$)", body)
    if match and match.group(1).strip() == title.strip():
        return body[match.end():].lstrip()
    return body


def protect_math(body):
    """Hide TeX from Markdown emphasis/link parsing, excluding fenced code."""
    formulas = []

    def replace_formula(match):
        token = f"MATHPLACEHOLDERZ{len(formulas)}Z"
        formulas.append(html.escape(match.group(0), quote=False))
        return token

    parts = FENCED_CODE_PATTERN.split(body)
    for index in range(0, len(parts), 2):
        parts[index] = MATH_PATTERN.sub(replace_formula, parts[index])
    return ''.join(parts), formulas


def restore_math(rendered, formulas):
    for index, formula in enumerate(formulas):
        rendered = rendered.replace(f"MATHPLACEHOLDERZ{index}Z", formula)
        rendered = rendered.replace(f"mathplaceholderz{index}z", f"math-{index + 1}")
    return rendered


def render_document(body, title=""):
    body = strip_redundant_title(body, title)
    protected, formulas = protect_math(body)
    md = markdown.Markdown(
        extensions=['fenced_code', 'tables', 'toc', 'nl2br', 'footnotes', 'sane_lists'] + (['md_in_html'] if '<details markdown=' in body else []) + (['md_in_html'] if '<details markdown=' in body else []) + (['md_in_html'] if '<details markdown=' in body else []),
        extension_configs={
            'toc': {
                'slugify': slugify_unicode,
                'permalink': True,
                'permalink_title': '本节链接',
                'toc_depth': '2-3',
            }
        },
    )
    rendered = restore_math(md.convert(protected), formulas)
    toc = restore_math(md.toc, formulas)
    rendered = re.sub(
        r'(<table>[\s\S]*?</table>)',
        r'<div class="table-scroll" tabindex="0">\1</div>',
        rendered,
    )
    return rendered, toc


def render(body):
    """Render Markdown body; kept as a small public seam for regression tests."""
    return render_document(body)[0]

def gen(m, b, s):
    h, toc = render_document(b, m.get('title', ''))
    # Reserve space for local figures before the browser navigates to headings.
    def sized_figure(match):
        asset = BLOG / 'assets' / match[2]
        if not asset.is_file():
            return match[0]
        with asset.open('rb') as handle:
            header = handle.read(24)
        width = int.from_bytes(header[16:20], 'big')
        height = int.from_bytes(header[20:24], 'big')
        return f'{match[1]} width="{width}" height="{height}" loading="lazy" />'
    h = re.sub(r'(<img [^>]*src="\.\./assets/([\w/-]+\.png)") />', sized_figure, h)
    math_loader = """<script>
  const math = document.createElement('script');
  math.src = '../../js/mathjax-3.2.2/tex-svg.js';
  math.onerror = () => document.getElementById('mathRenderWarning').classList.add('visible');
  document.head.append(math);
</script>""" if MATH_PATTERN.search(b) else ""
    cat = m.get('category', 'other')
    cat_class = cat if cat in ('tech', 'essay', 'other', 'longform', 'note') else 'other'
    cat_label = {'longform':'深度文章', 'note':'论文笔记', 'tech': '技术', 'essay': '随笔', 'other': '其他'}[cat_class]
    title = html.escape(str(m.get('title', 'Untitled')))
    date = html.escape(str(m.get('date', '')))
    description = html.escape(excerpt(m, b))
    tg = m.get('tags', [])
    if isinstance(tg, str): tg = [tg]
    tg_h = ' '.join(f'<span class="tag-item">{html.escape(str(t))}</span>' for t in tg)
    cover_h = ''
    if m.get('cover'):
        size = ''
        if m.get('cover_width') and m.get('cover_height'):
            size = f' width="{int(m["cover_width"])}" height="{int(m["cover_height"])}"'
        cover_h = (
            f'\n        <img class="blog-detail-cover" src="{html.escape(str(m["cover"]))}"'
            f' alt="{html.escape(str(m.get("cover_alt", "")))}"{size} fetchpriority="high">'
        )
    toc_h = (
        f'<nav class="article-toc" aria-label="文章目录">'
        f'<details open><summary class="article-toc-label">本文目录</summary>{toc}</details></nav>'
        if toc else ''
    )
    
    return f'''<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{title} - Jiguo Li</title>
<meta name="description" content="{description}">
<link href="https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@600;700&amp;family=Source+Serif+4:wght@600;700&amp;family=Source+Sans+3:wght@400;500;600;700&amp;display=swap" rel="stylesheet">
<link rel="stylesheet" href="../../css/main.css?v=20261229-4">
<link rel="stylesheet" href="../../css/blog.css">
<link rel="icon" type="image/png" sizes="32x32" href="../../img/kitten-32.png">
  <link rel="icon" type="image/svg+xml" sizes="any" href="../../img/kitten.svg">
  <link rel="apple-touch-icon" sizes="180x180" href="../../img/kitten-touch.png">

<!-- MathJax for LaTeX rendering -->
<script>
MathJax = {{
  tex: {{
    inlineMath: [['$', '$'], ['\\\\(', '\\\\)']],
    displayMath: [['$$', '$$'], ['\\\\[', '\\\\]']],
    processEscapes: true,
    processEnvironments: true
  }},
  svg: {{
    fontCache: 'global'
  }}
}};
</script>
</head>
<body class="blog-post-page">
<nav class="top-nav">
  <div class="bar">
    <a class="brand" href="../../index_ch.html"><svg width="31" height="32" viewBox="0 0 32 32" aria-hidden="true"><path stroke="currentColor" stroke-width="3" fill="none" d="M2 19a6 6 0 0 0 12 0V5H6m15 0v20h10"/><circle cx="28" cy="9" r="3" fill="#ba913e"/></svg>Jiguo Li</a>
    <button id="menu" aria-expanded="false" aria-controls="primary" aria-label="导航菜单"><span></span></button>
    <div class="primary-nav" id="primary" aria-label="主导航">
      <a href="../../index_ch.html">主页</a>
      <a href="../../blog/index.html" class="active" aria-current="page">博客</a>
      <a href="../../index_ch.html#pub">研究</a>
      <a href="../../index_ch.html#profile">关于</a>
      <a href="../../learningagi_ch.html">LearningAGI</a>
    </div>
    <div class="language-switch" aria-label="导航语言">
      <span aria-current="true">中文</span>
      <a href="?lang=en">EN</a>
    </div>
  </div>
</nav>
<div id="progress" aria-hidden="true"></div>
<main class="reading">
    {toc_h}
      <article class="blog-detail-content">
        <header class="blog-detail-header">
          <h1 class="blog-detail-title">{title}</h1>
          <div class="blog-card-meta"><time class="blog-card-date" datetime="{date}">{date}</time><span class="blog-card-cat {cat_class}">{cat_label}</span></div>
          <div class="blog-card-tags">{tg_h}</div>
        </header>{cover_h}
        <div class="math-render-warning" id="mathRenderWarning" role="status">公式组件加载失败，请刷新页面后重试。</div>
        <div class="blog-detail-body">{h}</div>
        <a href="../index.html" class="blog-back">← 返回博客列表</a>
      </article>
</main>
{math_loader}
<script src="../../js/site.js?v=20261229-4"></script>
</body>
</html>'''

def build():
    OUT.mkdir(parents=True, exist_ok=True)
    idx = []
    for f in sorted(POSTS.glob('*.md'), reverse=True):
        print(f"Processing: {f.name}")
        m, b = parse_fm(f.read_text(encoding='utf-8'))
        if not m: continue
        s = slug(f)
        (OUT / f"{s}.html").write_text(gen(m, b, s), encoding='utf-8')
        tg = m.get('tags', [])
        if isinstance(tg, str): tg = [tg]
        idx.append({
            'title': m.get('title', 'Untitled'),
            **({'title_en': m['title_en']} if m.get('title_en') else {}),
            'date': m.get('date', ''),
            'category': m.get('category', 'other'),
            'tags': tg,
            'excerpt': excerpt(m, b),
            'slug': s
        })
    (BLOG / 'index.json').write_text(json.dumps(idx, indent=2, ensure_ascii=False), encoding='utf-8')
    print(f"Built {len(idx)} posts")

if __name__ == '__main__':
    build()
