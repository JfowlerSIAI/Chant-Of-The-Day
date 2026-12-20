"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "playback.js"), "utf8");

function setup() {
  // Advance the scheduler and the Web Audio clock together, one step at a time.
  let now = 0;
  let pending = null;
  function setTimeout(callback, delay) {
    assert.equal(pending, null, "only one playback step should be pending");
    pending = { callback, delay };
    return pending;
  }
  function clearTimeout(timer) {
    if (timer === pending) pending = null;
  }
  function advance() {
    const { callback, delay } = pending;
    pending = null;
    now += delay;
    callback();
    return now;
  }

  const starts = [];
  const stopped = [];
  class AudioContext {
    get currentTime() { return now / 1000; }
    createPeriodicWave() { return {}; }
    createGain() {
      return {
        connect() {},
        gain: { setValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} }
      };
    }
    createOscillator() {
      return {
        frequency: {},
        setPeriodicWave() {},
        connect(node) { return node; },
        start(at) { starts.push([at * 1000, this.frequency.value]); },
        stop(at) {
          // Ignore scheduled release tails. Record immediate stops only.
          if (at === undefined || at <= now / 1000) stopped.push(this.frequency.value);
        }
      };
    }
  }

  const window = { AudioContext, exsurge: { NoteShape: { Quilisma: 1 } } };
  vm.runInNewContext(source, { window, setTimeout, clearTimeout }, { filename: "playback.js" });
  const player = window.ChantPlayback;

  // A two-note neume (A4, A5), a divider, then a single A3.
  const elements = new Map();
  function element(name) {
    const classes = new Set();
    elements.set(name, classes);
    return { classList: { add: c => classes.add(c), remove: c => classes.delete(c) } };
  }
  function group(name, ...notes) {
    const uses = notes.map(note => ({ ...element(note), getAttribute: () => "#Punctum" }));
    return {
      ...element(name), getElementsByTagName: () => uses, querySelectorAll: () => uses,
      addEventListener() {}
    };
  }
  function highlights() {
    const active = [];
    for (const [name, classes] of elements) {
      for (const c of classes) if (c !== "chant-clickable") active.push([name, c]);
    }
    return active;
  }
  const groups = [group("pair", "first", "second"), group("bar"), group("last", "third")];
  const svg = { isConnected: true, querySelectorAll: () => groups };
  const note = octave => ({ pitch: { step: 9, octave } });
  const score = { notations: [{ notes: [note(1), note(2)] }, {}, { notes: [note(0)] }] };
  let ends = 0;
  player.load(score, svg, null, () => ends++);
  return { player, advance, starts, stopped, highlights, idle: () => !pending, ends: () => ends };
}

test("the bright note follows each pitch and the divider clears the entire syllable", () => {
  const { player, advance, starts, highlights, idle, ends } = setup();
  player.setTempo(120);
  player.play();
  assert.deepEqual(starts, [[0, 440]]);
  assert.deepEqual(highlights(), [["first", "chant-note-active"], ["pair", "chant-active-syllable"]]);

  assert.equal(advance(), 500);
  assert.deepEqual(starts, [[0, 440], [500, 880]]);
  assert.deepEqual(highlights(), [["second", "chant-note-active"], ["pair", "chant-active-syllable"]]);

  assert.equal(advance(), 1000);
  assert.deepEqual(starts, [[0, 440], [500, 880]]);
  assert.deepEqual(highlights(), []);

  // The 1.3-beat breath lasts 650 ms at 120 bpm.
  assert.equal(advance(), 1650);
  assert.deepEqual(starts, [[0, 440], [500, 880], [1650, 220]]);
  assert.deepEqual(highlights(), [["last", "chant-active"]]);
  assert.equal(ends(), 0);

  assert.equal(advance(), 2150);
  assert.deepEqual(highlights(), []);
  assert.equal(player.isPlaying(), false);
  assert.equal(idle(), true);
  assert.equal(ends(), 1);
});

test("a tempo change takes effect on the next note and the following breath", () => {
  const { player, advance, starts, highlights } = setup();
  player.setTempo(120);
  player.play();
  player.setTempo(60);
  player.setTempo(0);
  player.setTempo(-1);
  assert.equal(advance(), 500);
  assert.deepEqual(highlights(), [["second", "chant-note-active"], ["pair", "chant-active-syllable"]]);
  assert.equal(advance(), 1500);
  assert.deepEqual(highlights(), []);
  assert.equal(advance(), 2800);
  assert.deepEqual(highlights(), [["last", "chant-active"]]);
  assert.deepEqual(starts, [[0, 440], [500, 880], [2800, 220]]);
  assert.equal(advance(), 3800);
});

test("stop silences overlapping voices, cancels the next step and rewinds without finishing", () => {
  const { player, advance, starts, stopped, highlights, idle, ends } = setup();
  player.setTempo(240);
  player.play();
  advance();
  player.stop();
  assert.deepEqual(stopped, [440, 880]);
  assert.deepEqual(highlights(), []);
  assert.equal(idle(), true);
  assert.equal(player.isPlaying(), false);
  assert.equal(ends(), 0);

  player.play();
  assert.deepEqual(starts, [[0, 440], [250, 880], [250, 440]]);
  assert.deepEqual(highlights(), [["first", "chant-note-active"], ["pair", "chant-active-syllable"]]);
});
