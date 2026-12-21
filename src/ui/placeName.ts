import { VectorTile } from "@mapbox/vector-tile";
import Pbf from "pbf";

type Point = { x: number; y: number };
export function distance(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const t = Math.min(
    1,
    Math.max(
      0,
      ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1),
    ),
  );
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

type Match = { name: string; meters: number };
export function describePlace(poi?: Match, street?: Match, area?: Match) {
  const place = poi && poi.meters <= 45 ? poi.name : "";
  const road = street && street.meters <= 180 ? street.name : "";
  const locality = area && area.meters <= 1600 ? area.name : "";
  const names = [...new Set([place, road, locality].filter(Boolean))];
  if (!names.length) return "";
  while (names.length > 1 && names.join(", ").length > 75) names.pop();
  return "Near " + names.join(", ").slice(0, 75);
}

// Only request the containing map tile. The exact pin stays in the browser.
export async function placeName(lat: number, lng: number, signal: AbortSignal) {
  if (Math.abs(lat) > 85.05) return "";
  const n = 2 ** 14,
    radians = (lat * Math.PI) / 180;
  const x = ((lng + 180) / 360) * n;
  const y = ((1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2) * n;
  const col = Math.min(n - 1, Math.floor(x)),
    row = Math.floor(y);
  const response = await fetch(
    "https://vector.openstreetmap.org/shortbread_v1/14/" +
      col +
      "/" +
      row +
      ".mvt",
    { signal },
  );
  if (!response.ok) return "";
  const tile = new VectorTile(
    new Pbf(new Uint8Array(await response.arrayBuffer())),
  );
  function closest(...layers: string[]) {
    let best: Match | undefined;
    for (const key of layers) {
      const layer = tile.layers[key];
      if (!layer) continue;
      const pin = { x: (x - col) * layer.extent, y: (y - row) * layer.extent };
      const scale = (40075017 * Math.cos(radians)) / (n * layer.extent);
      for (let i = 0; i < layer.length; i++) {
        const feature = layer.feature(i);
        const name = feature.properties.name_en || feature.properties.name;
        if (typeof name !== "string" || !name.trim()) continue;
        for (const line of feature.loadGeometry()) {
          for (let j = 0; j < line.length; j++) {
            const meters =
              scale * distance(pin, line[j - 1] ?? line[j], line[j]);
            if (!best || meters < best.meters)
              best = { name: name.trim(), meters };
          }
        }
      }
    }
    return best;
  }
  return describePlace(
    closest("pois", "public_transport"),
    closest("street_labels"),
    closest("place_labels"),
  );
}
