import assert from "node:assert/strict";
import test from "node:test";
import { SleepTimer, sleepTime } from "../packages/features/src/sleep-timer.ts";

test("sleep deadlines count elapsed time, retain track identity changes and pause once", (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  let now = 1000;
  const model = new SleepTimer(() => now);
  let oldPauses = 0;
  let newPauses = 0;
  const detach = model.bind(() => {
    oldPauses++;
    return true;
  });
  model.setMinutes(1);
  now += 30000;
  context.mock.timers.tick(1000);
  assert.equal(model.getSnapshot().remaining_ms, 30000);
  detach();
  model.bind(() => {
    newPauses++;
    return true;
  });
  now += 30000;
  context.mock.timers.tick(1000);
  assert.equal(oldPauses, 0);
  assert.equal(newPauses, 1);
  assert.equal(model.getSnapshot().minutes, 0);
  assert.equal(model.expired, true);
  now += 60000;
  model.check();
  assert.equal(newPauses, 1);
  model.resume();
  assert.equal(model.expired, false);
});

test("sleep expiry during an unbound or in-flight queue transition pauses its replacement", (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  let now = 0;
  const model = new SleepTimer(() => now);
  let pauses = 0;
  model.bind(() => {
    pauses++;
    return false;
  });
  model.setMinutes(1);
  now = 61000;
  model.check();
  assert.equal(pauses, 1);
  model.bind(() => {
    pauses++;
    return true;
  });
  assert.equal(pauses, 2);
  model.check();
  assert.equal(pauses, 2);
  model.setMinutes(1);
  const detach = model.bind(() => {
    throw new Error("Retired session");
  });
  detach();
  now += 61000;
  model.check();
  model.bind(() => {
    pauses++;
    return true;
  });
  assert.equal(pauses, 3);
  model.setMinutes(1);
  model.bind(() => false);
  now += 61000;
  model.check();
  model.resume();
  model.bind(() => {
    throw new Error("An explicit resume must retire a deferred pause");
  });
  assert.equal(model.expired, false);
});

test("replacing and cancelling timers retire callbacks and old playback scopes", (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  let now = 0;
  const model = new SleepTimer(() => now);
  let pauses = 0;
  model.bind(() => {
    pauses++;
    return true;
  });
  model.setMinutes(1);
  now = 30000;
  model.setMinutes(5);
  now = 61000;
  context.mock.timers.tick(1000);
  assert.equal(pauses, 0);
  model.setMinutes(0);
  now += 3600000;
  context.mock.timers.tick(3600000);
  model.check();
  assert.equal(pauses, 0);
  model.setMinutes(1);
  model.clear();
  model.bind(() => {
    throw new Error("New scope");
  });
  now += 61000;
  context.mock.timers.tick(61000);
  assert.deepEqual(model.getSnapshot(), { minutes: 0, remaining_ms: 0 });
  for (const invalid of [-1, 181, 1.5, NaN, Infinity])
    assert.throws(() => model.setMinutes(invalid));
  assert.equal(sleepTime(1), "0:01");
  assert.equal(sleepTime(60001), "1:01");
  assert.equal(sleepTime(10800000), "180:00");
});
