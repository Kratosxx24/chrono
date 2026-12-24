// Run with: node --test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Runs = require('../runs.js');

const MIN = 60000, T0 = 1_700_000_000_000;
const where = (run, now) => { const p = Runs.at(run, now); return [p.i, p.step.name, p.left]; };

test('routines have the expected shape', () => {
  const p = Runs.fromRoutine('pomodoro', T0), t = Runs.fromRoutine('tabata', T0);
  assert.equal(p.steps.map(s => s.ms / MIN).join(), '25,5,25,5,25,5,25,15');
  assert.equal(Runs.total(p), 130 * MIN);
  assert.equal(t.steps.filter(s => s.kind === 'work').length, 8);
  assert.equal(Runs.total(t), 10000 + 8 * 20000 + 7 * 10000);
  assert.ok(Runs.valid(p) && Runs.valid(t));
});

test('steps change exactly on the boundary', () => {
  const r = Runs.fromRoutine('pomodoro', T0);
  assert.deepEqual(where(r, T0 + 25 * MIN - 1), [0, 'Focus', 1]);
  assert.deepEqual(where(r, T0 + 25 * MIN), [1, 'Break', 5 * MIN]);
});

test('waking after a long sleep lands on the right step', () => {
  const r = Runs.fromRoutine('pomodoro', T0);
  assert.deepEqual(where(r, T0 + 62 * MIN), [4, 'Focus', 23 * MIN]);
});

test('time paused does not count', () => {
  const r = Runs.fromRoutine('pomodoro', T0);
  Runs.pause(r, T0 + 10 * MIN);
  assert.deepEqual(where(r, T0 + 500 * MIN), [0, 'Focus', 15 * MIN]);
  Runs.resume(r, T0 + 500 * MIN);
  assert.deepEqual(where(r, T0 + 516 * MIN), [1, 'Break', 4 * MIN]);
});

test('skip and back, running and paused', () => {
  for (const paused of [false, true]) {
    const r = Runs.fromRoutine('pomodoro', T0), now = T0 + 10 * MIN;
    if (paused) Runs.pause(r, now);
    assert.equal(Runs.skip(r, now), true);
    assert.deepEqual(where(r, now), [1, 'Break', 5 * MIN]);
    Runs.back(r, now); // only just started, so the step before
    assert.deepEqual(where(r, now), [0, 'Focus', 25 * MIN]);
    Runs.back(r, now); // nothing before the first
    assert.deepEqual(where(r, now), [0, 'Focus', 25 * MIN]);
    assert.equal(r.state, paused ? 'paused' : 'running');
  }
  const r = Runs.fromRoutine('pomodoro', T0);
  Runs.back(r, T0 + 27 * MIN); // well into the break, so restart it
  assert.deepEqual(where(r, T0 + 27 * MIN), [1, 'Break', 5 * MIN]);
});

test('skip refuses on the last step', () => {
  const r = Runs.plain(MIN, T0);
  assert.equal(Runs.skip(r, T0), false);
});

test('an added minute only stretches the current step', () => {
  const r = Runs.fromRoutine('pomodoro', T0);
  Runs.extend(r, MIN, T0 + 24 * MIN);
  assert.deepEqual(where(r, T0 + 25 * MIN), [0, 'Focus', MIN]);
  assert.deepEqual(where(r, T0 + 26 * MIN), [1, 'Break', 5 * MIN]);
  assert.equal(Runs.fromRoutine('pomodoro', T0).steps[0].ms, 25 * MIN); // the routine itself is untouched
});

test('settle fires once, at the true end time', () => {
  const r = Runs.plain(MIN, T0);
  assert.equal(Runs.settle(r, T0 + MIN - 1), false);
  assert.equal(Runs.settle(r, T0 + 5 * MIN), true);
  assert.equal(r.doneAt, T0 + MIN);
  assert.equal(Runs.settle(r, T0 + 6 * MIN), false);
});

test('a clock moved backwards does not break it', () => {
  assert.deepEqual(where(Runs.plain(MIN, T0), T0 - 5 * MIN), [0, '', MIN]);
});

test('timers saved by older versions carry over', () => {
  const run = Runs.fromOld({ duration: 5 * MIN, total: 6 * MIN, state: 'running', endAt: T0 + 2 * MIN, remaining: 0, doneAt: 0 });
  assert.deepEqual(where(run, T0), [0, '', 2 * MIN]);
  const paused = Runs.fromOld({ duration: 5 * MIN, state: 'paused', endAt: 0, remaining: 3 * MIN, doneAt: 0 }); // before `total`
  assert.deepEqual(where(paused, T0), [0, '', 3 * MIN]);
  assert.equal(Runs.fromOld({ duration: MIN, total: MIN, state: 'done', endAt: T0, remaining: 0, doneAt: T0 }).doneAt, T0);
  assert.equal(Runs.fromOld({ duration: MIN, state: 'idle' }), null);
  assert.equal(Runs.fromOld(null), null);
});

test('damaged data is rejected', () => {
  const ok = Runs.plain(MIN, T0);
  for (const bad of [null, {}, { ...ok, steps: [] }, { ...ok, steps: [{ name: 'x', ms: 0 }] }, { ...ok, startAt: null }, { ...ok, state: 'idle' }]) assert.equal(Runs.valid(bad), false);
});
