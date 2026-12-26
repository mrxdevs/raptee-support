import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dayLabel,
  inboxDate,
  swipeOffset,
  swipeReply,
} from "../src/ui/conversation";
import {
  mentionAt,
  mentionDirectory,
  mentionParts,
} from "../src/chat/mentions";

test("inbox timestamps use local calendar days across New Year", () => {
  const now = new Date(2026, 0, 1, 13, 45);
  assert.match(inboxDate(now, now), /^Today · .*45/);
  assert.equal(inboxDate(new Date(2025, 11, 31, 23, 59), now), "Yesterday");
  assert.match(inboxDate(new Date(2025, 11, 30), now), /2025/);
});

test("agent mentions exclude self and distinguish duplicate display names", () => {
  assert.deepEqual(
    mentionDirectory(
      [
        { id: "1", name: "Leo Das" },
        { id: "2", name: "Leo Das" },
        { id: "3", name: "Priya S." },
      ],
      "1",
    ),
    [
      { name: "Leo Das", handle: "leodas2" },
      { name: "Priya S.", handle: "priyas" },
    ],
  );
});

test("mention selection replaces the token at the caret and skips emails", () => {
  assert.deepEqual(mentionAt("Hi @LeoDas!", 7), {
    start: 3,
    end: 10,
    query: "leo",
  });
  assert.equal(mentionAt("leo@example", 11), null);
  assert.deepEqual(
    mentionParts("@leodas, ask (@Priya). leo@example.org @example.org"),
    ["", "@leodas", ", ask (", "@Priya", "). leo@example.org @example.org"],
  );
});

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
  assert.doesNotMatch(dayLabel(now,new Date(2026,2,1)), /2026/);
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
