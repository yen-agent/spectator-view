import { test } from "node:test";
import assert from "node:assert/strict";
import { ClockSync, Timeline, CameraDelay } from "../src/sync";
test("clock offset recovers capture time despite skew and network jitter", () => {
  const clock = new ClockSync();
  // Source is 14 seconds ahead. Remove processing time and prefer least-delayed sample.
  clock.add(100, 14110, 14114, 124);
  clock.add(200, 14310, 14311, 321);
  assert.equal(clock.best?.rtt, 20);
  assert.equal(clock.localTime(14500, 580), 500);
  clock.add(100, 0, 50, 101);
  assert.equal(clock.best?.offset, 14000);
  const buffer = clock.buffer("mrbd");
  assert.ok(buffer >= 150 && buffer <= 500);
  clock.clear();
  assert.equal(clock.localTime(14500, 580), 580);
});
test("pose history retains samples on either side of the delayed camera timestamp", () => {
  const frames = new Timeline<string>(3);
  frames.put(40, "first");
  frames.put(130, "next");
  frames.put(170, "last");
  frames.put(90, "stale");
  assert.equal(frames.sample(39), undefined);
  assert.equal(frames.sample(300 - 150)?.value, "next");
  assert.equal(frames.next(150)?.value, "last");
  frames.put(330, "latest");
  assert.equal(frames.sample(90), undefined);
});
test("automatic camera delay rejects spikes, slews gradually and obeys manual override", () => {
  const d = new CameraDelay();
  d.set(100, true, true);
  for (const lag of [150, 155, 1000, 149, 150]) d.observe(lag);
  assert.equal(d.target, 150);
  assert.equal(d.tick(100), 104);
  d.set(700, false);
  for (let i = 0; i < 30; i++) d.observe(50);
  assert.equal(d.target, 700);
  assert.equal(d.tick(200), 129);
  d.set(900, false, true);
  assert.equal(d.current, 800);
  d.reset();
  assert.equal(d.current, 0);
});
