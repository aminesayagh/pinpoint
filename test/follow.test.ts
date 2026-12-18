// MAS-224: pins and the comment box follow the page only while it may move, never on an idle page.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const g = globalThis as Record<string, unknown>;
let frames: (() => void)[] = [];
let now = 0;
let observed: (() => void) | undefined;
g.document = Object.assign(new EventTarget(), { documentElement: {} });
g.window = new EventTarget();
g.requestAnimationFrame = (f: () => void) => frames.push(f);
g.cancelAnimationFrame = () => (frames = []);
g.MutationObserver = class {
  constructor(f: () => void) {
    observed = f;
  }
  observe() {}
  disconnect() {
    observed = undefined;
  }
};
const real = performance.now.bind(performance);
performance.now = () => now;
const run = () => {
  const due = frames;
  frames = [];
  due.forEach((f) => f());
};

const { follow } = await import('../src/features/selection/float.ts');

test('an idle page costs nothing; a change is followed for a moment, then it stops', () => {
  let updates = 0;
  const w = follow(() => updates++);
  run();
  assert.equal(updates, 0, 'idle: no frame');

  (g.document as EventTarget).dispatchEvent(new Event('scroll'));
  (g.document as EventTarget).dispatchEvent(new Event('scroll'));
  run();
  assert.equal(updates, 1, 'two scrolls in one frame: one update');
  now += 100;
  run();
  assert.equal(updates, 2, 'still following just after');
  now += 400;
  run();
  assert.equal(frames.length, 0, 'past the tail: no more frames');

  observed?.(); // the page changed
  run();
  assert.equal(updates, 4);
  now += 1000;
  run();
  w.stop();
  (g.window as EventTarget).dispatchEvent(new Event('resize'));
  run();
  assert.equal(updates, 5, 'stopped: nothing heard');
  assert.equal(observed, undefined);
});

test('it keeps following while an animation runs, past the tail', () => {
  let updates = 0;
  let running = true;
  (g.document as Record<string, unknown>).getAnimations = () => [
    { playState: running ? 'running' : 'finished' },
  ];
  const w = follow(() => updates++);
  (g.document as EventTarget).dispatchEvent(new Event('animationstart'));
  now += 10_000;
  run();
  run();
  assert.equal(updates, 2, 'still running: still following');
  running = false;
  run();
  assert.equal(frames.length, 0, 'finished: it stops');
  w.stop();
  performance.now = real;
});
