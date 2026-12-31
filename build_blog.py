#!/usr/bin/env python3
"""Build the static blog with protected LaTeX and academic article markup."""

import html
import json
import re
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote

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
<link rel="preload" href="../../fonts/source-sans-3/v20-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="../../fonts/source-serif-4/v15-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="../../css/fonts.css">
<link rel="stylesheet" href="../../css/main.css?v=20261229-5">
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

def homepage_posts(posts, config):
    """Keep the editor's order, then fill the two open slots by publication date."""
    if not isinstance(config['selected'], list):
        raise ValueError("Expected a list of selected post slugs")
    pinned = [config['featured'], *config['selected']]
    if len(pinned) != 3 or len(set(pinned)) != 3:
        raise ValueError("Choose one featured and two distinct selected posts")
    by_slug = {p['slug']: p for p in posts}
    if len(by_slug) != len(posts):
        raise ValueError("Duplicate blog slug")
    for post in posts:
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', post['date']) or not post['title'].strip():
            raise ValueError(f"Invalid date or title for {post['slug']}")
    for name in pinned:
        if name not in by_slug:
            raise ValueError(f"Unknown homepage post: {name}")
    latest = sorted((p for p in posts if p['slug'] not in pinned),
                    key=lambda p: p['date'], reverse=True)
    if len(latest) < 2:
        raise ValueError("Two additional posts are required for the homepage")
    return [by_slug[name] for name in pinned] + latest[:2]


def post_href(post):
    return 'blog/posts/' + quote(post['slug'], safe='') + '.html'


def home_title(post, config, lang):
    if lang == 'en':
        translated = post.get('title_en') or config.get('titles_en', {}).get(post['slug'])
        if translated:
            return html.escape(translated)
        return f'<span lang="zh-CN">{html.escape(post["title"])}</span>'
    return html.escape(post['title'])


def home_links(posts, config, lang, dated=False):
    links = []
    for post in posts:
        date = html.escape(post['date'])
        stamp = f'<time datetime="{date}">{date.replace("-", ".")}</time>' if dated else ''
        links.append(f'          <a class="writing" href="{post_href(post)}">'
                     f'<strong>{home_title(post, config, lang)}</strong>{stamp}</a>')
    return '\n'.join(links)


def home_feature(post, config, lang):
    zh = lang == 'zh'
    name = post['slug']
    intro = config.get('intros', {}).get(name, {})
    href = post_href(post)
    label = '主推文章' if zh else 'Featured essay'
    action = '阅读全文' if zh else 'Read the essay'
    date = html.escape(post['date'])
    duration = ''
    if intro.get('minutes'):
        minutes = int(intro['minutes'])
        duration = f'约 {minutes} 分钟阅读' if zh else f'{minutes} min read · Chinese'
    title = home_title(post, config, lang)
    if zh and intro.get('break_after_zh'):
        mark = html.escape(intro['break_after_zh'])
        title = title.replace(mark, mark + '<br>', 1)
    summary = f'\n        <p>{html.escape(intro[lang])}</p>' if intro.get(lang) else ''
    video = ''
    if intro.get('video'):
        video_label = '视频导读' if zh else 'Watch intro'
        video = f'''
          <a href="{href}#video"><svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18"><circle cx="10" cy="10" r="9" fill="none" stroke="currentColor"/><path d="M8 6l6 4-6 4z" fill="currentColor"/></svg>{video_label} <span>{html.escape(intro['video'])}</span></a>'''
    example = BASE / '_includes' / f'{name}.{lang}.html'
    demo = '\n' + example.read_text(encoding='utf-8').rstrip() if example.is_file() else ''
    return f'''      <div class="story">
        <div class="story-meta"><b>{label}</b><time datetime="{date}">{date.replace('-', '.')}</time>{duration}</div>
        <h2><a href="{href}">{title}</a></h2>{summary}
        <div class="actions"><a href="{href}">{action}</a>{video}
        </div>
      </div>{demo}'''


def render_homepage(page, posts, config, lang):
    """Only replace the marked slots; the rest of the homepage stays hand-written."""
    for slot, content in (
        ('featured', home_feature(posts[0], config, lang)),
        ('selected', home_links(posts[1:3], config, lang)),
        ('latest', home_links(posts[3:], config, lang, dated=True)),
    ):
        start = f'<!-- {slot} -->'
        end = f'<!-- /{slot} -->'
        if page.count(start) != 1 or page.count(end) != 1:
            raise ValueError(f"Expected one {slot} slot in {lang} homepage")
        before, _, tail = page.partition(start)
        _, marker, after = tail.partition(end)
        if not marker:
            raise ValueError(f"Missing closing marker for {slot}")
        indent = before.rsplit('\n', 1)[-1]
        if indent.strip():
            raise ValueError(f"Expected {slot} marker on its own line")
        page = f'{before}{start}\n{content}\n{indent}{end}{after}'
    return page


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
    config = json.loads((BASE / 'homepage-writing.json').read_text(encoding='utf-8'))
    picks = homepage_posts(idx, config)
    pages = {}
    for lang, filename in [('zh', 'index_ch.html'), ('en', 'index.html')]:
        path = BASE / filename
        source = path.read_text(encoding='utf-8')
        rendered = render_homepage(source, picks, config, lang)
        if source != rendered:
            pages[path] = rendered
    for path, content in pages.items():
        path.write_text(content, encoding='utf-8')
    (BLOG / 'index.json').write_text(json.dumps(idx, indent=2, ensure_ascii=False), encoding='utf-8')
    print(f"Built {len(idx)} posts")

if __name__ == '__main__':
    build()
