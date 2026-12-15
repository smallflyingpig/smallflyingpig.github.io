const assert = require('node:assert/strict');
const test = require('node:test');

const { initMenu } = require('../js/site.js');

class FakeTarget {
  constructor() {
    this.attributes = new Map();
    this.listeners = new Map();
  }

  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) || [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  dispatch(type, event = {}) {
    for (const listener of this.listeners.get(type) || []) {
      listener({ type, target: this, ...event });
    }
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }
}

function setup() {
  const doc = new FakeTarget();
  const toggle = new FakeTarget();
  const breakpoint = new FakeTarget();
  const nav = { contains: el => el === toggle };
  toggle.contains = el => el === toggle;
  toggle.focus = () => { doc.activeElement = toggle; };
  initMenu(doc, {matchMedia: () => breakpoint}, nav, toggle);
  toggle.dispatch('click');
  const expanded = () => toggle.getAttribute('aria-expanded');
  assert.equal(expanded(), 'true');
  return {doc, toggle, breakpoint, expanded};
}

test('mobile navigation opens and closes with the header button', () => {
  const {toggle, doc, expanded} = setup();
  doc.dispatch('click', {target:toggle});
  assert.equal(expanded(), 'true');
  toggle.dispatch('click');
  assert.equal(expanded(), 'false');
});

test('Escape closes navigation and returns keyboard focus', () => {
  const {toggle, doc, expanded} = setup();
  doc.dispatch('keydown', {key:'Escape'});
  assert.equal(expanded(), 'false');
  assert.equal(doc.activeElement, toggle);
});

test('clicking a section or leaving the navigation closes the menu', () => {
  for (const event of ['click','focusin']) {
    const {doc, expanded} = setup();
    doc.dispatch(event);
    assert.equal(expanded(), 'false');
  }
});

test('switching between desktop and mobile clears the open state', () => {
  const {breakpoint, expanded} = setup();
  breakpoint.dispatch('change');
  assert.equal(expanded(), 'false');
});
