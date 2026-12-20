'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

// Capture oscillator starts and advance the scheduler one timeout at a time.
const sounds = [];
let pending = null;
class AudioContext {
  currentTime = 0;
  createPeriodicWave() { return {}; }
  createGain() {
    return {
      gain: { setValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} },
      connect() {},
    };
  }
  createOscillator() {
    return {
      frequency: {}, setPeriodicWave() {}, connect(gain) { return gain; },
      start() { sounds.push(this.frequency.value); }, stop() {},
    };
  }
}
const window = { AudioContext, exsurge: { NoteShape: { Quilisma: 1 } } };
const filename = join(__dirname, '..', 'playback.js');
runInNewContext(readFileSync(filename, 'utf8'), {
  window,
  setTimeout(fn, ms) {
    assert.equal(pending, null);
    pending = { fn, ms };
    return pending;
  },
  clearTimeout(timer) { if (timer === pending) pending = null; },
}, { filename });

const player = window.ChantPlayback;
const note = octave => ({ notes: [{ pitch: { step: 9, octave } }] });
const svg = { isConnected: true, querySelectorAll() { return []; } };
let ends = 0;
player.load({ notations: [note(1), {}, note(2)] }, svg, null, () => ends++);
player.setTempo(120);
player.play();

// Pause before each timeout fires. Resume should replay the highlighted note
// or repeat the silent bar, including when the last note is interrupted.
for (const [name, frequencies, duration] of [
  ['first note', [440], 500], ['bar', [], 650], ['last note', [880], 500],
]) {
  assert.deepEqual(sounds.splice(0), frequencies, name);
  player.toggle();
  assert.equal(pending, null, `pause cancels ${name} timer`);
  player.toggle();
  assert.deepEqual(sounds.splice(0), frequencies, `resume ${name}`);
  assert.equal(pending.ms, duration, `duration of resumed ${name}`);
  const { fn } = pending;
  pending = null;
  fn();
}
assert.equal(ends, 1);
assert.equal(player.isPlaying(), false);
assert.equal(pending, null);
console.log('Pause and resume passed for the first note, bar and final note.');
