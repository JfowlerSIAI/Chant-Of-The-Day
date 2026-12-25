'use strict';

// Renders every bundled chant through chant-render.js and the bundled Exsurge, loads it into
// playback.js, and checks that what would be played is what the chant's gabc says.

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { createContext, runInContext } = require('node:vm');

// A stand-in page: it parses the SVG that Exsurge writes, so playback.js can find the groups
// it highlights without a browser. Text sizes are made up and nothing is drawn.
class Element {
  constructor(tag, parent, attributes = {}) {
    Object.assign(this, { tag, parent, attributes, children: [], isConnected: true, clientWidth: 800 });
    const classes = new Set((attributes.class || '').split(' '));
    this.classList = { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) };
  }
  get firstChild() { return this.children[0]; }
  get previousElementSibling() { return this.parent.children[this.parent.children.indexOf(this) - 1]; }
  set innerHTML(markup) {
    this.children = [];
    let node = this;
    for (const [, close, tag, rest, selfClose] of markup.matchAll(/<(\/?)(\w+)([^<>]*?)(\/?)>/g)) {
      if (close) { node = node.parent; continue; }
      const attributes = Object.fromEntries([...rest.matchAll(/([\w:-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
      const child = new Element(tag, node, attributes);
      node.children.push(child);
      if (!selfClose) node = child;
    }
  }
  querySelectorAll(selector) {
    const [tag, name] = selector.split('.');
    return this.children.flatMap(child => [
      ...(child.tag === tag && (!name || child.classList.contains(name)) ? [child] : []),
      ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  getElementsByTagName(tag) { return this.querySelectorAll(tag); }
  appendChild(child) { this.children.push(child); return child; }
  getAttribute(name) { return this.attributes[name] ?? null; }
  setAttribute() {}
  setAttributeNS() {}
  removeAttribute() {}
  addEventListener() {}
  getBBox() { return { x: 0, y: 0, width: 10, height: 10 }; }
  getSubStringLength(start, length) { return length * 6; }
}

const body = new Element('body');
const timers = [];
const window = {
  console: { log() {}, warn() {}, error() {} }, Path2D: class {},
  setTimeout: callback => timers.push(callback), clearTimeout() {},
  document: { querySelector: () => body, createElementNS: (ns, tag) => new Element(tag, body) },
};
window.window = window.self = window;
createContext(window);
const load = file => runInContext(readFileSync(join(__dirname, '..', file), 'utf8'), window, { filename: file });
['vendor/exsurge.min.js', 'chant-render.js', 'playback.js'].forEach(load);
window.ChantPlayback.setTempo(60); // one beat lasts one second

// What the app would play: each note in semitones, with its beats when held ("16x2"), and "|"
// for a pause. Do on the line of a c clef is 24. Also counts the notes that light nothing.
function played(gabc) {
  let score, svg, failure;
  window.ChantRender.renderChantInto(new Element('div', body), gabc,
    (...rendered) => { [score, svg] = rendered; }, error => { failure = error; });
  while (timers.length) timers.shift()();
  assert.ok(score, `did not render: ${failure}`);
  window.ChantPlayback.load(score, svg);
  const timeline = window.ChantPlayback.buildTimeline();
  const groups = window.ChantPlayback.notationGroups(svg);
  return {
    sequence: timeline.map(step => (step.rest ? '|' : show(step.pitchNum, step.dur))).join(' '),
    unlit: timeline.filter(step => !step.rest && !groups[step.groupIndex]?.querySelector('use')).length,
  };
}
const show = (pitch, beats) => pitch + (beats > 1 ? 'x' + beats : '');

// The same, read from the gabc alone by https://gregorio-project.github.io/gabc/details.html.
// The beats are the ones listed at the top of playback.js.
const DEGREES = [0, 2, 4, 5, 7, 9, 11];
function written(gabc) {
  const steps = [];
  let clef, signs = {};
  const hold = (back, beats) => {
    const step = steps[steps.length - back];
    if (step && step !== '|') step.beats = Math.max(step.beats, beats);
  };
  for (const [, words, group] of gabc.matchAll(/([^()]*)\(([^)]*)\)/g)) {
    if (/^\s/.test(words)) signs = {}; // an accidental lasts to the end of its word
    // Words with no notes of their own ("*", "Ps.", "2.") are a breath each. Punctuation after
    // a space ("tes :") still belongs to its syllable.
    const texts = words.replace(/\s+[:;!?.,]*$/, '').trim().split(/\s+/);
    for (let i = group ? 1 : 0; i < texts.length; i++) steps.push('|');

    const notes = group.replace(/\[[^\]]*\]/g, ''); // print-layout hints
    const [, before, key, line] = /^(.*?)([cf])([1-4])$/.exec(notes) || [];
    if (key) {
      clef = (key === 'c' ? 14 : 17) - (2 * line + 1); // how many staff steps letter a is above a low Do
      if (/:/.test(before)) steps.push('|');
      signs = {};
      continue;
    }
    for (const [token, letter, marks] of notes.matchAll(/::|[`,;:]|[zZ]0?|([a-mA-M])([^a-mA-M/!,;:`{}@]*)/g)) {
      if (/[`,;:]/.test(token)) { steps.push('|'); signs = {}; continue; }
      if (!letter) continue; // a forced line break
      if (/^[xy#]/.test(marks)) { signs[letter] = marks[0]; continue; }
      const step = letter.toLowerCase().charCodeAt(0) - 97 + clef;
      const alteration = { x: -1, '#': 1 }[signs[letter.toLowerCase()]] || 0;
      const pitch = 12 * Math.floor(step / 7) + DEGREES[step % 7] + alteration;
      if (marks.includes('w')) hold(1, 1.8); // the note before a quilisma
      for (let i = (/^(vv+|ss+)/.exec(marks) || ['v'])[0].length; i > 0; i--) steps.push({ pitch, beats: 1 });
      for (let i = marks.split('_').length - 1; i > 0; i--) hold(i, 1.9);
      for (let i = marks.split('.').length - 1; i > 0; i--) hold(i, 2);
    }
  }
  return steps.map(step => (step === '|' ? step : show(step.pitch, step.beats))).join(' ');
}

// Phrases from chants in data/, worked out by hand from the staff.
for (const [name, gabc, expected] of [
  ['a B-flat leaves an E in the same word alone (Gaudete, "oratione")',
    '(c4) o(c)ra(e)ti(g)ó(ixeg/hig)ne(g)', '12 16 19 16 19 21 22 19 19'],
  ['a flat sign is not a pause, and lasts until the word ends (Gaudete, "prope est")',
    '(c4) pro(hgh)pe(ixhg!hwihi) est.(ih)', '21 19 21 21 19x1.8 21 22 21 22 23 21'],
  ['a double virga is two notes (Haec dies, "exsultemus")',
    "(c3) mus,(fhF'Efhhf//hvvGF'hee[ll:1]d.0)", '21 24 21 19 21 24 24 21 24 24 23 21 24 19 19 17x2'],
  ['a syllable keeps its note when a space comes before the colon (Populus Sion, "gentes")',
    '(c3) gen(efe___)tes :(e.) (:)', '19x1.9 21x1.9 19x1.9 19x2 |'],
  ['a double dot lengthens both notes (Requiem, "aeternam")',
    "(c4) ae(fg'h)tér(hggfg)nam(gf..)", '17 19 21 21 19 19 17 19 19x2 17x2'],
  // The double bar and the verse sign are a breath each. The change of clef is not.
  ['a change of clef is not a pause (Benedictus es Domine, Trinity Sunday)',
    '(c4) bim.(jkijh.fhg/hggf.0) (z0::c3) ℣. Be(d)ne(f)',
    '24 26 23 24 21x2 17 21 19 21 19 19 17x2 | | 17 21'],
]) {
  test(name, () => {
    assert.deepEqual(played(gabc), { sequence: expected, unlit: 0 });
    assert.equal(written(gabc), expected);
  });
}

// Every distinct score in data/, with the first place it is used.
const scores = new Map();
['introits', 'introits-1962', 'propers', 'propers-1962', 'common-introits', 'common-propers', 'ordinary']
  .forEach(name => load(`data/${name}.js`));
(function collect(entry, path) {
  for (const [key, value] of Object.entries(entry)) {
    if (/^(gabc|fullGabc)$/.test(key) && !scores.has(value)) scores.set(value, `${path} ${key}`);
    else if (value && typeof value === 'object') collect(value, `${path} ${key}`);
  }
})({ INTROITS: window.INTROITS, INTROITS_1962: window.INTROITS_1962, PROPERS: window.PROPERS,
  PROPERS_1962: window.PROPERS_1962, COMMON_INTROITS: window.COMMON_INTROITS,
  COMMON_PROPERS: window.COMMON_PROPERS, ORDINARY: window.ORDINARY }, '');

test('every bundled chant plays the notes, lengths and pauses in its gabc, and lights each note', () => {
  assert.ok(scores.size, 'no scores found in data/');
  const wrong = [], dark = [];
  for (const [gabc, name] of scores) {
    const { sequence, unlit } = played(gabc);
    const plays = sequence.split(' '), says = written(gabc).split(' ');
    const at = [...plays, 'end'].findIndex((step, i) => step !== (says[i] ?? 'end'));
    const near = steps => steps.slice(at, at + 5).join(' ') || 'nothing';
    if (at >= 0) wrong.push(`${name.trim()}, step ${at}: plays ${near(plays)}, gabc says ${near(says)}`);
    if (unlit) dark.push(name.trim());
  }
  assert.deepEqual(wrong, [], `${wrong.length} of ${scores.size} chants play something else`);
  assert.deepEqual(dark, [], `${dark.length} of ${scores.size} chants have notes with no highlight`);
});
