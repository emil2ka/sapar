/**
 * Route lines → shared arcs. Many routes run over the same roads, so every road is stored once and a route
 * becomes a list of arcs, like TopoJSON. Pure. Coordinates are integers in 1e-5 degrees.
 */
export type Point = [number, number];
/** Arc numbers; `~n` = arc n walked backwards. */
export type Topology = { arcs: Point[][]; lines: Record<string, number[]> };

const key = ([x, y]: Point) => `${x},${y}`;

export function dropRepeats(line: readonly Point[]): Point[] {
  return line.filter((point, i) => i === 0 || point[0] !== line[i - 1][0] || point[1] !== line[i - 1][1]);
}

export function buildTopology(input: Readonly<Record<string, readonly Point[]>>, toleranceM: number): Topology {
  const lines = Object.entries(input).map(([id, line]) => [id, dropRepeats(line)] as const);

  const neighbours = new Map<string, Set<string>>();
  const link = (a: string, b: string) => neighbours.set(a, (neighbours.get(a) ?? new Set()).add(b));
  const ends = new Set<string>();
  for (const [, line] of lines) {
    for (let i = 1; i < line.length; i += 1) {
      link(key(line[i - 1]), key(line[i]));
      link(key(line[i]), key(line[i - 1]));
    }
    ends.add(key(line[0]));
    ends.add(key(line[line.length - 1]));
    // A turn back on the same road is a node too, otherwise the arc would run over itself.
    for (let i = 1; i < line.length - 1; i += 1) if (key(line[i - 1]) === key(line[i + 1])) ends.add(key(line[i]));
  }
  const isNode = (k: string) => ends.has(k) || (neighbours.get(k)?.size ?? 0) !== 2;

  const arcs: Point[][] = [];
  const arcByKey = new Map<string, number>();
  const result: Record<string, number[]> = {};
  for (const [id, line] of lines) {
    const refs: number[] = [];
    let start = 0;
    for (let i = 1; i < line.length; i += 1) {
      if (i < line.length - 1 && !isNode(key(line[i]))) continue;
      const piece = line.slice(start, i + 1);
      const forward = piece.map(key).join(";");
      const known = arcByKey.get(forward);
      if (known !== undefined) refs.push(known);
      else {
        const n = arcs.length;
        arcs.push(piece);
        arcByKey.set([...piece].reverse().map(key).join(";"), ~n);
        arcByKey.set(forward, n);
        refs.push(n);
      }
      start = i;
    }
    result[id] = refs;
  }
  return { arcs: arcs.map((arc) => simplify(arc, toleranceM)), lines: result };
}

/** Douglas–Peucker, ends kept. */
export function simplify(line: readonly Point[], toleranceM: number): Point[] {
  if (line.length < 3) return [...line];
  const metre = scaleAt(line[0]);
  const keep = new Uint8Array(line.length);
  keep[0] = 1;
  keep[line.length - 1] = 1;
  const stack: [number, number][] = [[0, line.length - 1]];
  while (stack.length > 0) {
    const [from, to] = stack.pop() as [number, number];
    let worst = -1;
    let distance = toleranceM;
    for (let i = from + 1; i < to; i += 1) {
      const d = segmentDistance(line[i], line[from], line[to], metre);
      if (d > distance) {
        worst = i;
        distance = d;
      }
    }
    if (worst !== -1) {
      keep[worst] = 1;
      stack.push([from, worst], [worst, to]);
    }
  }
  return line.filter((_, i) => keep[i] === 1);
}

/** Metres per 1e-5 degree of longitude and latitude. */
function scaleAt([, lat]: Point): [number, number] {
  const perDegree = 111_320;
  return [(perDegree * Math.cos(((lat / 1e5) * Math.PI) / 180)) / 1e5, perDegree / 1e5];
}

export function segmentDistance(p: Point, a: Point, b: Point, [sx, sy]: [number, number] = scaleAt(p)): number {
  const px = (p[0] - a[0]) * sx;
  const py = (p[1] - a[1]) * sy;
  const bx = (b[0] - a[0]) * sx;
  const by = (b[1] - a[1]) * sy;
  const length = bx * bx + by * by;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, (px * bx + py * by) / length));
  return Math.hypot(px - t * bx, py - t * by);
}

export function distanceToLine(p: Point, line: readonly Point[]): number {
  const metre = scaleAt(p);
  let best = Number.POSITIVE_INFINITY;
  for (let i = 1; i < line.length; i += 1) best = Math.min(best, segmentDistance(p, line[i - 1], line[i], metre));
  return best;
}

/** First point as it is, the rest as differences: short numbers compress well. */
export function encodeArc(arc: readonly Point[]): number[] {
  const flat: number[] = [];
  let x = 0;
  let y = 0;
  for (const point of arc) {
    flat.push(point[0] - x, point[1] - y);
    [x, y] = point;
  }
  return flat;
}

export function decodeArc(flat: readonly number[]): Point[] {
  const arc: Point[] = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i < flat.length; i += 2) {
    x += flat[i];
    y += flat[i + 1];
    arc.push([x, y]);
  }
  return arc;
}

export function lineOf(refs: readonly number[], arcs: readonly (readonly Point[])[]): Point[] {
  const points: Point[] = [];
  for (const ref of refs) {
    const arc = ref >= 0 ? arcs[ref] : [...arcs[~ref]].reverse();
    points.push(...(points.length === 0 ? arc : arc.slice(1)));
  }
  return points;
}
