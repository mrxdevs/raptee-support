import { test } from "node:test";
import assert from "node:assert/strict";
import { dayLabel, swipeOffset, swipeReply } from "../src/ui/conversation";

test("swipe follows the pointer and resists overdrag symmetrically", () => {
  for (const own of [true, false]) {
    const sign = own ? -1 : 1;
    assert.equal(swipeOffset(own, sign * 32, 3), sign * 32);
    assert.equal(swipeOffset(own, sign * 55, 0), sign * 55);
    assert.equal(swipeOffset(own, sign * 75, 0), sign * 60);
    assert.equal(swipeOffset(own, sign * 400, 0), sign * 75);
    assert.equal(swipeOffset(own, sign * 10, 20), 0);
  }
});

test("local day groups cross midnight and year boundaries", () => {
  const now = new Date(2026, 0, 1, 0, 5);
  assert.equal(dayLabel(now, now), "Today");
  assert.equal(dayLabel(new Date(2025, 11, 31, 23, 59), now), "Yesterday");
  assert.match(dayLabel(new Date(2025, 11, 30), now), /2025/);
});
test("reply gestures follow ownership and ignore vertical scrolling", () => {
  for (const own of [true, false]) {
    const dx = own ? -70 : 70;
    assert.equal(swipeReply(own, dx, 10), true);
    assert.equal(swipeReply(own, -dx, 10), false);
    assert.equal(swipeReply(own, dx, 60), false);
    assert.equal(swipeReply(own, 8, 0), false);
  }
});
