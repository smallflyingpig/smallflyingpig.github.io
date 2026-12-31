const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const code = readFileSync(path.join(root, 'js/baidu.js'), 'utf8');
const host = 'smallflyingpig.github.io';
const src = 'https://hm.baidu.com/hm.js?49f12a1760638e5481bdf872e08504b8';

test('Baidu is confined to both homepages and both LearningAGI pages', () => {
  const tracked = ['index.html', 'index_ch.html', 'learningagi.html', 'learningagi_ch.html'];
  const blog = ['blog/index.html', 'build_blog.py', ...readdirSync(path.join(root, 'blog/posts'))
    .filter(f => f.endsWith('.html')).map(f => 'blog/posts/' + f)];
  for (const page of [...tracked, ...blog]) {
    const html = readFileSync(path.join(root, page), 'utf8');
    assert.doesNotMatch(html, /hm\.baidu\.com|_hmt\b/, page);
    const tags = html.match(/<script\b[^>]*\bsrc="[^"]*\/baidu\.js"[^>]*>/g) || [];
    assert.deepEqual(tags, tracked.includes(page) ?
      ['<script defer src="./js/baidu.js">'] : [], page);
  }
});

function browser({ hostname = host, blocked = true } = {}) {
  const handlers = [];
  const scripts = [];
  const timers = new Map();
  const add = function (type, listener, options) {
    handlers.push({ target: this, type, listener, options });
  };
  const window = Object.create({ addEventListener: add });
  const document = {
    featurePolicy: { features: () => ['unload'], allowsFeature: () => !blocked },
    createElement: tag => ({ tag }),
    currentScript: null,
    querySelector: selector => scripts.find(s => selector === 'script[src="' + s.src + '"]'),
    head: { append: s => scripts.push(s) },
  };
  const run = () => vm.runInNewContext(code, {
    window, document, location: { hostname },
    setTimeout: cb => { timers.set(1, cb); return 1; },
    clearTimeout: key => timers.delete(key),
  });
  return { window, document, add, scripts, handlers, timers, run };
}

test('preview and fork visits are excluded and the site script loads once', () => {
  for (const hostname of ['localhost', '', 'another.github.io']) {
    const b = browser({ hostname });
    b.run();
    assert.equal(b.scripts.length, 0);
    assert.equal(b.window.addEventListener, b.add);
  }
  const b = browser({ blocked: false });
  const queue = b.window._hmt = [];
  b.run();
  b.run();
  assert.equal(b.scripts.length, 1);
  assert.equal(b.scripts[0].src, src);
  assert.equal(b.scripts[0].async, true);
  assert.equal(b.window._hmt, queue);
  assert.equal(b.window.addEventListener, b.add);
});

test('only the blocked SDK unload listener moves to pagehide and a cached page may resume', () => {
  const b = browser();
  b.run();
  const [sdk] = b.scripts;
  const options = { capture: true };
  const other = () => {};
  b.document.currentScript = { src: sdk.src };
  b.window.addEventListener('unload', other, options);
  b.document.currentScript = sdk;
  b.window.addEventListener('focus', other);
  let exits = 0;
  b.window.addEventListener('unload', function () {
    assert.equal(this, b.window);
    exits++;
  }, options);
  assert.deepEqual(b.handlers.map(h => h.type), ['unload', 'focus', 'pagehide']);
  assert.equal(b.handlers[0].listener, other);
  assert.equal(b.handlers[1].listener, other);
  assert.equal(b.handlers[2].options, options);
  assert.ok(b.handlers.every(h => h.target === b.window));
  b.document.currentScript = null;
  sdk.onload();
  assert.equal(b.window.addEventListener, b.add);
  assert.equal(Object.hasOwn(b.window, 'addEventListener'), false);
  assert.equal(b.timers.size, 0);
  b.handlers[2].listener({ persisted: true });
  assert.equal(exits, 0);
  b.handlers[2].listener({ persisted: false });
  assert.equal(exits, 1);
});

test('failure and timeout restore the original method without replacing anyone else’s listener', () => {
  for (const finish of ['error', 'timeout']) {
    const b = browser();
    b.run();
    if (finish === 'error') b.scripts[0].onerror();
    else b.timers.get(1)();
    assert.equal(b.window.addEventListener, b.add);
    assert.equal(b.timers.size, 0);
  }
  const b = browser();
  b.run();
  const custom = b.window.addEventListener = () => {};
  b.scripts[0].onload();
  assert.equal(b.window.addEventListener, custom);
  const preexisting = browser();
  preexisting.window.addEventListener = custom;
  preexisting.run();
  assert.equal(preexisting.window.addEventListener, custom);
});
