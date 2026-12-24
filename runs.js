// The timer engine: no page, sound or storage in here, so `node --test` can check it.
//
// A run is a list of steps and a start time. Which step is on, and how much is left, is always
// worked out from the clock, so a refresh, a sleeping laptop or a slow background tab can't
// knock it off. A plain timer is a run with one step.
//
//   { steps: [{ name, ms, kind, round, rounds }], name, routine, state, startAt, elapsed, doneAt }
//
// `startAt` moves forward on resume (and either way on a jump) so that now - startAt is always
// the time spent running. `elapsed` holds that figure while paused.
const Runs = (() => {
  'use strict';
  const SEC = 1000, MIN = 60000;

  const ROUTINES = {
    pomodoro: {
      name: 'Pomodoro', note: '4 × 25 min focus, 5 min breaks',
      build() {
        const steps = [];
        for (let r = 1; r <= 4; r++) {
          steps.push({ name: 'Focus', ms: 25 * MIN, kind: 'work', round: r, rounds: 4 });
          steps.push(r < 4 ? { name: 'Break', ms: 5 * MIN, kind: 'rest' } : { name: 'Long break', ms: 15 * MIN, kind: 'rest' });
        }
        return steps;
      },
    },
    tabata: {
      name: 'Tabata', note: '8 × 20 s work, 10 s rest',
      build() {
        const steps = [{ name: 'Get ready', ms: 10 * SEC, kind: 'ready' }];
        for (let r = 1; r <= 8; r++) {
          steps.push({ name: 'Work', ms: 20 * SEC, kind: 'work', round: r, rounds: 8 });
          if (r < 8) steps.push({ name: 'Rest', ms: 10 * SEC, kind: 'rest' });
        }
        return steps;
      },
    },
  };
  const has = key => Object.hasOwn(ROUTINES, key);

  const total = run => run.steps.reduce((sum, s) => sum + s.ms, 0);
  const startOf = (run, i) => run.steps.slice(0, i).reduce((sum, s) => sum + s.ms, 0);

  function create(steps, now, { name = '', routine = null } = {}) {
    return { steps: steps.map(s => ({ ...s })), name, routine, state: 'running', startAt: now, elapsed: 0, doneAt: 0 };
  }
  const plain = (ms, now) => create([{ name: '', ms, kind: 'work' }], now);
  const fromRoutine = (key, now) => create(ROUTINES[key].build(), now, { name: ROUTINES[key].name, routine: key });

  function elapsed(run, now) {
    const all = total(run);
    if (run.state === 'done') return all;
    return Math.min(all, Math.max(0, run.state === 'paused' ? run.elapsed : now - run.startAt));
  }

  // Where the run is: step index, the step, time into it and time left in it.
  function at(run, now) {
    let t = elapsed(run, now), i = 0;
    while (i < run.steps.length - 1 && t >= run.steps[i].ms) t -= run.steps[i++].ms;
    const step = run.steps[i];
    return { i, step, next: run.steps[i + 1] || null, into: t, left: step.ms - t };
  }

  function seek(run, ms, now) {
    if (run.state === 'paused') run.elapsed = ms; else run.startAt = now - ms;
  }
  function pause(run, now) { run.elapsed = elapsed(run, now); run.state = 'paused'; }
  function resume(run, now) { run.startAt = now - run.elapsed; run.state = 'running'; }

  // False when there is no next step to go to.
  function skip(run, now) {
    const { i, next } = at(run, now);
    if (!next) return false;
    seek(run, startOf(run, i + 1), now);
    return true;
  }
  // Like a music player: back to the start of this step, or the one before if this one just began.
  function back(run, now) {
    const { i, into } = at(run, now);
    seek(run, startOf(run, into > 3 * SEC ? i : Math.max(0, i - 1)), now);
  }
  const extend = (run, ms, now) => { at(run, now).step.ms += ms; };

  // Marks a run that has reached its end. True only when that has just happened.
  function settle(run, now) {
    if (run.state !== 'running' || now - run.startAt < total(run)) return false;
    run.state = 'done'; run.doneAt = run.startAt + total(run);
    return true;
  }

  // Anything damaged, or from a version this one doesn't understand, is dropped rather than trusted.
  function valid(run) {
    const num = v => typeof v === 'number' && Number.isFinite(v);
    return !!run && ['running', 'paused', 'done'].includes(run.state) && [run.startAt, run.elapsed, run.doneAt].every(num)
      && Array.isArray(run.steps) && run.steps.length > 0 && run.steps.every(s => s && typeof s.name === 'string' && num(s.ms) && s.ms > 0);
  }

  // Converts the single timer saved by versions before runs existed. Null if nothing was on.
  function fromOld(t) {
    if (!t || !['running', 'paused', 'done'].includes(t.state)) return null;
    const ms = t.total || t.duration, run = plain(ms, 0);
    run.state = t.state;
    if (t.state === 'running') run.startAt = t.endAt - ms;
    if (t.state === 'paused') run.elapsed = ms - t.remaining;
    if (t.state === 'done') { run.startAt = t.doneAt - ms; run.doneAt = t.doneAt; }
    return valid(run) ? run : null;
  }

  return { ROUTINES, has, total, plain, fromRoutine, create, elapsed, at, pause, resume, skip, back, extend, settle, valid, fromOld };
})();
if (typeof module !== 'undefined') module.exports = Runs;
