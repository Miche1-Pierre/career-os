/**
 * Lines on the map stored as text: the « encoded polyline » format (Google's, also used by OpenStreetMap routers and
 * Transitous), and a simplification so a 300 km railway drawn with thousands of points keeps a few hundred. Pure and
 * client-safe. Tested in tests/timetables.test.ts.
 */

export type LatLngTuple = [number, number];

/** Points of an encoded polyline (`precision` = decimals: 5 for OSRM, 6 for Transitous). Invalid text gives []. */
export function decodePolyline(text: string, precision = 5): LatLngTuple[] {
  const factor = 10 ** precision;
  const out: LatLngTuple[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  const next = (): number | null => {
    let result = 0;
    let shift = 0;
    let byte: number;
    do {
      if (index >= text.length) return null;
      byte = text.charCodeAt(index++) - 63;
      if (byte < 0 || byte > 63) return null;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && shift < 35);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (index < text.length) {
    const dLat = next();
    const dLng = next();
    if (dLat === null || dLng === null) return [];
    lat += dLat;
    lng += dLng;
    const point: LatLngTuple = [lat / factor, lng / factor];
    if (Math.abs(point[0]) > 90 || Math.abs(point[1]) > 180) return [];
    out.push(point);
  }
  return out;
}

/** Encoded polyline of points (5 decimals by default, about a metre). */
export function encodePolyline(points: LatLngTuple[], precision = 5): string {
  const factor = 10 ** precision;
  let out = "";
  let prevLat = 0;
  let prevLng = 0;
  const push = (value: number) => {
    let v = value < 0 ? ~(value << 1) : value << 1;
    while (v >= 0x20) {
      out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
      v >>= 5;
    }
    out += String.fromCharCode(v + 63);
  };
  for (const [la, ln] of points) {
    const lat = Math.round(la * factor);
    const lng = Math.round(ln * factor);
    push(lat - prevLat);
    push(lng - prevLng);
    prevLat = lat;
    prevLng = lng;
  }
  return out;
}

/** Distance of p to the segment a–b, in degrees (longitudes shrunk by the latitude: good enough to simplify a line). */
function offset(p: LatLngTuple, a: LatLngTuple, b: LatLngTuple, k: number): number {
  const ax = a[1] * k;
  const bx = b[1] * k;
  const px = p[1] * k;
  const dx = bx - ax;
  const dy = b[0] - a[0];
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (p[0] - a[0]) * dy) / len)) : 0;
  const x = ax + t * dx - px;
  const y = a[0] + t * dy - p[0];
  return Math.sqrt(x * x + y * y);
}

/** Douglas–Peucker: the points that keep the line within `tolerance` degrees of the original. Ends always kept. */
export function simplifyLine(points: LatLngTuple[], tolerance: number): LatLngTuple[] {
  if (points.length <= 2) return points.slice();
  const k = Math.cos(((points[0][0] + points[points.length - 1][0]) / 2) * (Math.PI / 180)) || 1;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop()!;
    let worst = -1;
    let at = -1;
    for (let i = first + 1; i < last; i++) {
      const d = offset(points[i], points[first], points[last], k);
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (at > 0 && worst > tolerance) {
      keep[at] = 1;
      stack.push([first, at], [at, last]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** A line simplified until it has at most `maxPoints` points (starting at about 30 m of tolerance). */
export function simplifyTo(points: LatLngTuple[], maxPoints: number): LatLngTuple[] {
  let tolerance = 0.0003;
  let out = simplifyLine(points, tolerance);
  while (out.length > maxPoints && tolerance < 1) {
    tolerance *= 2;
    out = simplifyLine(points, tolerance);
  }
  return out;
}
