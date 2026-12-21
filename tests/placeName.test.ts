import { test } from "node:test";
import assert from "node:assert/strict";
import { describePlace, distance } from "../src/ui/placeName";

test("street distance uses the closest point along a segment", () => {
  const a = { x: 0, y: 0 },
    b = { x: 10, y: 0 };
  assert.equal(distance({ x: 5, y: 2 }, a, b), 2);
  assert.equal(distance({ x: 13, y: 4 }, a, b), 5);
  assert.equal(distance({ x: 3, y: 4 }, a, a), 5);
});

test("nearby labels combine names without duplicates or distant guesses", () => {
  const landmark = { name: "Station", meters: 12 };
  const road = { name: "Main Road", meters: 20 };
  const area = { name: "Park Town", meters: 400 };
  assert.equal(
    describePlace(landmark, road, area),
    "Near Station, Main Road, Park Town",
  );
  assert.equal(describePlace(area, road, area), "Near Main Road, Park Town");
  assert.equal(describePlace(road, road), "Near Main Road");
  assert.equal(describePlace(area, area, { ...area, meters: 2000 }), "");
  assert.equal(describePlace(), "");
  assert.ok(
    describePlace({ ...road, name: "a".repeat(100) }, road, area).length <= 80,
  );
});
