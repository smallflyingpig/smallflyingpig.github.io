const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const root = path.resolve(__dirname, '..');
const read = (name) => readFileSync(path.join(root, name), 'utf8');
const pages = ['index.html', 'index_ch.html'];

test('current LLM identity and recent research appear before historical biography', () => {
  for (const file of pages) {
    const html = read(file);
    const about = html.match(/<section id="about"[\s\S]*?<\/section>/)[0];
    assert.match(about, /class="bio-lead"/);
    assert.ok(html.indexOf('class="bio-lead"') < html.indexOf('class="bio-content"'));
    const papers = [...about.matchAll(/<a class="paper" href="([^"]+)">/g)];
    assert.deepEqual(papers.map(match => match[1]), [
      'https://aclanthology.org/2026.acl-long.1110/',
      'https://aclanthology.org/2026.findings-emnlp.2249/',
    ]);
    assert.match(about, /href="#pub"/);
    assert.match(about, /Outstanding Paper/);
    assert.match(html, /class="pub-card pub-featured" id="pub-muse"/);
    assert.match(html, /class="pub-card pub-featured" id="pub-geora"/);
    assert.match(about, /<img [^>]*class="portrait"/);
    assert.equal((about.match(/class="writing"/g) || []).length, 4);
    assert.ok(html.indexOf('class="writing"') < html.indexOf('id="news"'));
  }
});

test('both static homepages show the same feature, two picks and the two newest remaining posts', () => {
  const config = JSON.parse(read('homepage-writing.json'));
  const posts = JSON.parse(read('blog/index.json'));
  const pinned = [config.featured, ...config.selected];
  const latest = posts.filter(post => !pinned.includes(post.slug))
    .sort((a,b) => b.date.localeCompare(a.date)).slice(0, 2);
  const href = slug => 'blog/posts/' + encodeURIComponent(slug) + '.html';
  const expected = [...pinned, ...latest.map(p => p.slug)].map(href);
  assert.equal(new Set(expected).size, 5);
  for (const file of pages) {
    const html = read(file);
    assert.doesNotMatch(html, /js\/blog\.js|blog\/index\.json/);
    const featured = html.match(/<h2><a href="(blog\/posts\/[^"]+)"/)[1];
    const groups = ['selected-writing', 'recent-writing'].map(id => {
      const contents = html.split('id="' + id + '">')[1].split('</div>')[0];
      const links = [...contents.matchAll(/class="writing" href="([^"]+)"><strong>(.+?)<\/strong>/g)];
      assert.equal(links.length, 2);
      for (const [,url,title] of links) {
        const post = posts.find(p => href(p.slug) === url);
        assert.ok(post, url);
        const heading = read(decodeURIComponent(url)).match(/<h1 class="blog-detail-title">([^<]+)<\/h1>/);
        assert.ok(heading, url);
        if (file === 'index.html') {
          const translated = post.title_en || config.titles_en[post.slug];
          if (translated) assert.doesNotMatch(title, /\p{Script=Han}/u);
          else assert.equal(title, '<span lang="zh-CN">' + heading[1] + '</span>', url);
        } else assert.equal(title, heading[1], url);
      }
      return links.map(m => m[1]);
    });
    assert.deepEqual([featured, ...groups.flat()], expected);
    const recent = html.split('id="recent-writing">')[1].split('</div>')[0];
    assert.deepEqual([...recent.matchAll(/datetime="([^"]+)"/g)].map(m=>m[1]), latest.map(p=>p.date));
  }
});

test('contact and compact sections stay aligned on the two homepages', () => {
  const shared = pages.map(file => {
    const html = read(file);
    const social = html.match(/<div class="social">([\s\S]*?)<\/div>/)[1];
    const mail = social.match(/href="mailto:jiguolee@gmail\.com"[^>]*>([^<]+)<\/a>/);
    assert.equal(mail?.[1], file === 'index.html' ? 'Email' : '邮箱');
    assert.equal((social.match(/<a /g) || []).length, 3);
    const news = html.match(/<section id="news"[\s\S]*?<\/section>/)[0];
    assert.equal((news.split('<details')[0].match(/class="timeline-item"/g) || []).length, 3);
    assert.doesNotMatch(news, /Outstanding Paper/);
    const profile = html.match(/<section id="profile"[\s\S]*?<\/section>/)[0];
    assert.match(profile, /id="work"/);
    const more = html.match(/<details id="more" class="section">([\s\S]*?)<\/details>/)[1];
    const counts = ['awards', 'patents', 'services', 'links'].map(id => {
      const content = more.split('id="' + id + '"')[1].split('</section>')[0];
      return (content.match(id === 'links' ? /<a href=/g : /<li>/g) || []).length;
    });
    assert.deepEqual(counts, [7, 7, 2, 13]);
    assert.ok(html.indexOf('class="site-visit-counter"') > html.indexOf('</details>', html.indexOf('id="more"')));
    return {
      work: [...profile.matchAll(/class="timeline-date">([^<]+)</g)].map(m => m[1].replace(/至今|present/i, 'now')),
      people: [...more.matchAll(/href="([^"]+)"/g)].map(m => m[1]).sort(),
    };
  });
  assert.deepEqual(shared[0], shared[1]);
});

test('only five published papers are expanded initially; earlier work and preprints stay distinct', () => {
  for (const file of pages) {
    const html = read(file);
    const papers = html.match(/<section id="pub"[\s\S]*?<\/section>/)[0];
    const [recent, older, preprints] = papers.split(/<details id="(?:earlier-papers|preprints)" class="pub-group">/);
    const count = section => (section.match(/class="pub-card/g) || []).length;
    assert.deepEqual([recent, older, preprints].map(count), [5, 7, 4]);
    assert.doesNotMatch(papers, /badge-award/);
    assert.match(preprints, /<summary>.*arXiv/);
    assert.match(html, /href="#pub" data-all-papers/);
  }
});

test('every publication title links to a verified paper and has a publication year', () => {
  for (const file of pages) {
    const publications = read(file).match(/<section id="pub"[\s\S]*?<\/section>/)[0];
    const cards = [...publications.matchAll(/<div class="pub-card[^\"]*"[^>]*>([\s\S]*?)<\/div>/g)];
    assert.equal(cards.length, 16);
    for (const [,card] of cards) {
      assert.match(card, /<h4 class="pub-title"><a href="https:\/\/(?:doi\.org|link\.springer\.com|www\.sciengine\.com|arxiv\.org|aclanthology\.org)\//);
      assert.match(card, /class="pub-venue[^\"]*">[^<]*20\d\d<\/span>/);
    }
  }
});

test('ACL award is present in both awards sections without altering disputed historical wording', () => {
  for (const file of pages) {
    const awards = read(file).match(/<section id="awards"[\s\S]*?<\/section>/)[0];
    assert.match(awards, /2026\.07 - <a href="https:\/\/aclanthology\.org\/2026\.acl-long\.1110\/">ACL 2026 Outstanding Paper/);
  }
  assert.match(read('index.html'), /Best Student Paper Award of China VR/);
  assert.match(read('index_ch.html'), /第17届中国虚拟现实大会最佳论文奖/);
});

test('section anchors clear the fixed header and mobile profile remains visible', () => {
  const css = read('css/main.css');
  assert.match(css, /\.section, \.pub-card\[id\] \{ scroll-margin-top: calc\(var\(--top-nav-height\) \+ 20px\); \}/);
  assert.match(css, /@media .*768px[^]*?portrait .*76px/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /a:focus-visible, button:focus-visible/);
});

function luminance(hex) {
  const values = hex.match(/[a-f\d]{2}/gi).map((part) => parseInt(part, 16) / 255)
    .map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
}
function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

test('small link and muted text colors pass WCAG AA contrast', () => {
  const css = read('css/main.css');
  const color = (name) => css.match(new RegExp(`--${name}: (#[a-fA-F0-9]{6});`))[1];
  for (const background of ['#FFFFFF', color('bg-primary')]) {
    assert.ok(contrast(color('link'), background) >= 4.5);
    assert.ok(contrast(color('text-muted'), background) >= 4.5);
  }
  assert.ok(contrast('#24313c', color('accent')) >= 4.5);
  assert.ok(contrast('#183d34', '#48C9B0') >= 4.5);
});
