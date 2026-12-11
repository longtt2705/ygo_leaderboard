import assert from 'node:assert/strict';
import test from 'node:test';
import { clockReducer, createClock } from '../src/lib/masterDuelClock';

test('passes response time independently of the turn, and credits the player ending the turn', () => {
  let clock = clockReducer(createClock(), { type: 'tap', player: 0, now: 1_000 });
  clock = clockReducer(clock, { type: 'tap', player: 0, now: 11_000 });
  assert.equal(clock.turnOwner, 0);
  assert.equal(clock.activePlayer, 1);
  assert.deepEqual(clock.remainingMs, [290_000, 300_000]);

  clock = clockReducer(clock, { type: 'endTurn', now: 13_000 });
  assert.equal(clock.turnOwner, 1);
  assert.equal(clock.activePlayer, 1);
  assert.deepEqual(clock.remainingMs, [320_000, 298_000]);

  clock = clockReducer(clock, { type: 'endTurn', now: 14_000 });
  assert.equal(clock.turnOwner, 0);
  assert.equal(clock.activePlayer, 0);
  assert.deepEqual(clock.remainingMs, [320_000, 327_000]);
});

test('either player can start and only the running face can pass response time', () => {
  let clock = clockReducer(createClock(), { type: 'tap', player: 1, now: 0 });
  clock = clockReducer(clock, { type: 'tap', player: 0, now: 700 });
  assert.equal(clock.activePlayer, 1);

  clock = clockReducer(clock, { type: 'tap', player: 1, now: 1_050 });
  clock = clockReducer(clock, { type: 'tap', player: 0, now: 1_550 });
  clock = clockReducer(clock, { type: 'tick', now: 2_000 });
  assert.equal(clock.activePlayer, 1);
  assert.equal(clock.turnOwner, 1);
  assert.deepEqual(clock.remainingMs, [299_500, 298_500]);
});

test('pause and resume preserve the responder and exclude time spent paused', () => {
  let clock = clockReducer(createClock(), { type: 'tap', player: 0, now: 0 });
  clock = clockReducer(clock, { type: 'tap', player: 0, now: 200 });
  const paused = clockReducer(clock, { type: 'pause', now: 701 });
  assert.equal(paused.status, 'paused');
  assert.deepEqual(paused.remainingMs, [299_800, 299_499]);
  assert.equal(clockReducer(paused, { type: 'endTurn', now: 1_000 }), paused);
  assert.equal(clockReducer(paused, { type: 'tap', player: 1, now: 2_000 }), paused);
  assert.equal(clockReducer(paused, { type: 'tick', now: 20_000 }), paused);

  clock = clockReducer(paused, { type: 'resume', now: 50_000 });
  assert.equal(clockReducer(clock, { type: 'tick', now: 49_000 }), clock);
  clock = clockReducer(clock, { type: 'tick', now: 51_000 });
  assert.equal(clock.status, 'running');
  assert.equal(clock.activePlayer, 1);
  assert.equal(clock.turnOwner, 0);
  assert.deepEqual(clock.remainingMs, [299_800, 298_499]);
});

test('a timeout takes precedence over input even when the display has not ticked', () => {
  let clock = clockReducer(createClock(), { type: 'tap', player: 0, now: 1_000 });
  clock = clockReducer(clock, { type: 'tap', player: 0, now: 2_000 });
  const expired = clockReducer(clock, { type: 'endTurn', now: 302_000 });
  assert.equal(expired.status, 'finished');
  assert.equal(expired.activePlayer, 1);
  assert.equal(expired.turnOwner, 0);
  assert.deepEqual(expired.remainingMs, [299_000, 0]);
  assert.deepEqual(clockReducer(clock, { type: 'tick', now: 902_000 }), expired);
  assert.deepEqual(clockReducer(clock, { type: 'pause', now: 302_000 }), expired);
  assert.deepEqual(clockReducer(clock, { type: 'tap', player: 1, now: 302_000 }), expired);
  assert.equal(clockReducer(expired, { type: 'resume', now: 303_000 }), expired);
});

test('settings apply to both players before play and reset keeps those settings', () => {
  const ready = createClock();
  const settings = { initialSeconds: 120, incrementSeconds: 0 };
  const configured = clockReducer(ready, { type: 'configure', settings });
  assert.deepEqual(configured.remainingMs, [120_000, 120_000]);
  assert.equal(clockReducer(configured, { type: 'endTurn', now: 0 }), configured);
  let running = clockReducer(configured, { type: 'tap', player: 1, now: 0 });
  assert.equal(clockReducer(running, { type: 'configure', settings: ready.settings }), running);
  running = clockReducer(running, { type: 'endTurn', now: 4_321 });
  assert.deepEqual(running.remainingMs, [120_000, 115_679]);
  assert.deepEqual(clockReducer(running, { type: 'reset' }), configured);
  assert.equal(clockReducer(configured, {
    type: 'configure', settings: { initialSeconds: 0, incrementSeconds: -1 },
  }), configured);
});
