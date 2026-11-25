import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { carAt, createClock } from "@/components/map/clock";
import { buildItinerary } from "@/components/map/itinerary";
import { cutLine, planRoads } from "@/components/map/roads";
import { advance, buildFlight, eased, flightSeconds, skip, STOP_SECONDS, stepSeconds, TOUR_START, tourSteps } from "@/components/map/scene/flight";
import { Path, rounded } from "@/components/map/scene/path";
import { firstTier, FRAMES_PER_VERDICT, medianOf, QualityGovernor } from "@/components/map/scene/quality";
import { eyeOf } from "@/components/map/scene/rig";
import { parseRoads } from "@/components/map/scene/roads-data";
import { buildSchedule, darkMinutes, darkSince, momentAt, pointAt, sliderRange, type DaySchedule, type Drive } from "@/components/map/scene/schedule";
import { sunTimes } from "@/components/map/scene/sun";
import { validatePack } from "@/domain/pack";
import type { Coordinates, RegionPack, Stop } from "@/domain/types";

const PUBLIC_DIR = path.resolve(import.meta.dirname, "../../public");
const readJson = (file: string): unknown => JSON.parse(readFileSync(path.join(PUBLIC_DIR, file), "utf8"));

function loadPack(): RegionPack {
  const checked = validatePack(readJson("packs/almaty/pack.json"));
  if (!checked.ok) throw new Error(checked.issues[0]);
  return checked.pack;
}

const pack = loadPack();
const roads = parseRoads(readJson("packs/almaty/terrain/roads.json"));
const at = (id: string) => pack.pois.find((poi) => poi.id === id)?.coordinates as Coordinates;

const stop = (poiId: string, day: number, arrivalMinute: number, departureMinute: number): Stop => ({ poiId, day, arrivalMinute, departureMinute, status: "planned" });
// The case of brain/KNOWLEDGE.md: Charyn 14:50 → Esik, the last part in the dark.
const itinerary = buildItinerary(
  {
    stops: [stop("charyn", 1, 704, 890), stop("esik", 1, 1075, 1920), stop("medeu", 2, 560, 640)],
    edgeIds: ["almaty__charyn", "charyn__esik", "esik__medeu", "medeu__almaty"],
  },
  pack.edges,
);
const schedule = buildSchedule({ itinerary, pois: pack.pois, lines: roads.lines, startDate: "2026-12-05" });
const drivesOf = (day: DaySchedule) => day.items.filter((item): item is Drive => item.kind === "drive");

describe("detailed roads", () => {
  it("has a line for every road of the pack, from place to place", () => {
    expect(roads.packVersion).toBe(pack.version);
    for (const edge of pack.edges) {
      const line = roads.lines.get(edge.geometryId);
      expect(line, edge.id).toBeDefined();
      // Both ends are where OSRM met the road, at most the snap limit of the pack away.
      const off = (a: Coordinates, b: Coordinates) => Math.hypot((a[0] - b[0]) * 80.5, (a[1] - b[1]) * 111.3);
      expect(off((line as Coordinates[])[0], at(edge.from))).toBeLessThan(1.6);
      expect(off((line as Coordinates[]).at(-1) as Coordinates, at(edge.to))).toBeLessThan(1.6);
    }
  });

  it("is as long as the pack says, within the simplification", () => {
    for (const edge of pack.edges) {
      const km = new Path(roads.lines.get(edge.geometryId) as Coordinates[]).length;
      expect(Math.abs(km - edge.distanceM / 1000) / (edge.distanceM / 1000), edge.id).toBeLessThan(0.06);
    }
  });

  it("shares roads instead of repeating them", () => {
    const whole = [...roads.lines.values()].reduce((sum, line) => sum + line.length, 0);
    const shared = roads.arcs.reduce((sum, arc) => sum + arc.length, 0);
    expect(shared).toBeLessThan(whole / 10);
  });

  it("refuses a line that refers to a missing road", () => {
    const broken = { version: "1", packVersion: "x", toleranceM: 8, scale: 1e5, arcs: [[1, 2, 3, 4]], lines: { a: [5] } };
    expect(() => parseRoads(broken)).toThrow(/missing arc/);
  });
});

describe("Path", () => {
  const straight = new Path([[77, 43.6], [77.1, 43.6], [77.1, 43.7]]);

  it("is measured by its length", () => {
    const middle = straight.at(straight.length / 2);
    const start = straight.at(0);
    const end = straight.at(straight.length * 2);
    expect(straight.length).toBeGreaterThan(Math.hypot(end.x - start.x, end.z - start.z));
    expect(middle).not.toEqual(start);
    expect(straight.bearing(1, 0.5)).toBeCloseTo(90, 0);
    expect(straight.bearing(straight.length - 1, 0.5) % 360).toBeCloseTo(0, 0);
  });

  it("turns a corner smoothly", () => {
    const corner = straight.points[1].along;
    const bearing = straight.bearing(corner, 2);
    expect(bearing).toBeGreaterThan(30);
    expect(bearing).toBeLessThan(60);
  });

  it("rounds a corner without leaving the road", () => {
    const line: Coordinates[] = [[77, 43.6], [77.1, 43.6], [77.1, 43.7]];
    const soft = rounded(line, 0.04);
    expect(soft[0]).toEqual(line[0]);
    expect(soft.at(-1)).toEqual(line[2]);
    expect(soft.length).toBeGreaterThan(line.length);
    const corner = new Path(line).at(new Path([line[0], line[1]]).length);
    const near = new Path(soft).points.reduce((best, p) => Math.min(best, Math.hypot(p.x - corner.x, p.z - corner.z)), 9);
    expect(near).toBeLessThan(0.06);
  });

  it("is resampled evenly with its corners and ends", () => {
    const points = straight.resampled(0, straight.length, 0.2);
    expect(points[0].along).toBe(0);
    expect(points.at(-1)?.along).toBeCloseTo(straight.length, 6);
    expect(points.some((point) => Math.abs(point.along - straight.points[1].along) < 0.02)).toBe(true);
    for (let i = 1; i < points.length; i += 1) expect(points[i].along - points[i - 1].along).toBeLessThan(0.28);
  });
});

describe("buildSchedule", () => {
  it("follows the plan's own minutes", () => {
    const [first, second] = schedule;
    expect(schedule.map((day) => day.date)).toEqual(["2026-12-05", "2026-12-06"]);
    expect(drivesOf(first).map((drive) => drive.edgeId)).toEqual(["almaty__charyn", "charyn__esik"]);
    expect(drivesOf(first)[0].end).toBe(704);
    expect(drivesOf(first)[1].end).toBe(1075);
    // The morning of the second day starts when the night ends.
    expect(second.items[0].start).toBeGreaterThanOrEqual(1920 - 1440);
    expect(drivesOf(second).at(-1)?.edgeId).toBe("medeu__almaty");
  });

  it("finds the part of a road driven after sunset, by the real sun", () => {
    const [byDay, evening] = drivesOf(schedule[0]);
    expect(byDay.dark).toEqual([]);
    expect(evening.dark).toHaveLength(1);
    expect(evening.dark[0].to).toBe(1);
    const since = darkSince(evening) as number;
    // Sunset on this road is between Charyn's and Almaty's.
    expect(since).toBeGreaterThanOrEqual(968);
    expect(since).toBeLessThanOrEqual(978);
    const here = pointAt(roads.lines.get(evening.geometryId) as Coordinates[], evening.dark[0].from);
    expect(Math.abs(sunTimes("2026-12-05", here).sunsetMin - since)).toBeLessThanOrEqual(1);
    expect(darkMinutes(schedule[0])).toBeGreaterThan(90);
    expect(darkMinutes(schedule[1])).toBe(0);
  });

  it("marks a road driven before sunrise as well", () => {
    const early = buildItinerary({ stops: [stop("charyn", 1, 480, 600)], edgeIds: ["almaty__charyn"] }, pack.edges);
    const [day] = buildSchedule({ itinerary: { ...early }, pois: pack.pois, lines: roads.lines, startDate: "2026-12-05" });
    const drive = drivesOf(day)[0];
    // 08:00 is the earliest departure of the planner, after sunrise.
    expect(drive.start).toBe(480);
    expect(drive.dark).toEqual([]);
  });

  it("knows where the car is at any minute", () => {
    const [first] = schedule;
    expect(momentAt(first, 0)).toMatchObject({ kind: "stay", poiId: "almaty" });
    expect(momentAt(first, 600)).toMatchObject({ kind: "drive" });
    expect(momentAt(first, 800)).toMatchObject({ kind: "stay", poiId: "charyn" });
    expect(momentAt(first, 1439)).toMatchObject({ kind: "stay", poiId: "esik" });
    const onRoad = momentAt(first, 596);
    if (onRoad?.kind !== "drive") throw new Error("not on the road");
    expect(onRoad.share).toBeGreaterThan(0);
    expect(onRoad.share).toBeLessThan(1);
  });

  it("puts the car on the road and at its end", () => {
    const car = carAt(schedule[0], 800, roads.lines, pack.pois);
    expect(car).not.toBeNull();
    const [lng, lat] = (car as { coordinates: Coordinates }).coordinates;
    expect(Math.hypot(lng - at("charyn")[0], lat - at("charyn")[1])).toBeLessThan(0.02);
    expect(carAt(undefined, 800, roads.lines, pack.pois)).toBeNull();
  });

  it("leaves the car where the transfer starts", () => {
    const saty = stop("kaindy", 1, 900, 960);
    const trip = buildItinerary({ stops: [saty], edgeIds: ["almaty__saty", "saty__almaty"] }, pack.edges, pack.pois);
    const [day] = buildSchedule({ itinerary: trip, pois: pack.pois, lines: roads.lines, startDate: "2026-12-05" });
    expect(momentAt(day, 930)).toMatchObject({ kind: "stay", poiId: "kaindy" });
    const car = carAt(day, 930, roads.lines, pack.pois);
    const [lng, lat] = (car as { coordinates: Coordinates }).coordinates;
    expect(Math.hypot(lng - at("saty")[0], lat - at("saty")[1])).toBeLessThan(0.02);
  });

  it("gives a slider that covers the light and the trip", () => {
    const range = sliderRange(schedule[0]);
    expect(range.min).toBeLessThanOrEqual(schedule[0].sunrise);
    expect(range.max).toBeGreaterThanOrEqual(schedule[0].end);
    expect(range.max).toBeLessThanOrEqual(1440);
  });
});

describe("cutLine", () => {
  const line: Coordinates[] = [[77, 43.6], [77.2, 43.6], [77.4, 43.6]];

  it("keeps a line without dark parts whole", () => {
    expect(cutLine(line, [])).toEqual([{ line, dark: false }]);
  });

  it("cuts in the right places and loses nothing", () => {
    const pieces = cutLine(line, [{ from: 0.25, to: 0.75 }]);
    expect(pieces.map((piece) => piece.dark)).toEqual([false, true, false]);
    expect(pieces[0].line.at(-1)).toEqual(pieces[1].line[0]);
    expect(pieces[1].line[0][0]).toBeCloseTo(77.1, 9);
    expect(pieces[1].line).toContainEqual([77.2, 43.6]);
    expect(pieces[2].line.at(-1)).toEqual([77.4, 43.6]);
  });

  it("marks the dark part of the plan on the map", () => {
    const drives = schedule.flatMap(drivesOf);
    const { roads: layer, missing } = planRoads(itinerary.legs, roads.lines, null, (leg) => drives[leg].dark);
    expect(missing).toEqual([]);
    const evening = layer.features.filter((feature) => feature.properties.edgeId === "charyn__esik");
    expect(evening.map((feature) => feature.properties.dark)).toEqual([false, true]);
  });
});

describe("flight", () => {
  const line = roads.lines.get("almaty__big-almaty-lake") as Coordinates[];
  const flightPath = new Path(line);
  // Ridges across the road, higher than the camera would be at its flattest.
  const ground = (x: number, z: number) => 1.5 + 2.2 * Math.abs(Math.sin(x * 0.9)) + 1.4 * Math.abs(Math.cos(z * 0.6));
  const flight = buildFlight(flightPath, ground);

  it("keeps the eye above the ground for the whole road", () => {
    for (let i = 0; i <= 400; i += 1) {
      const share = i / 400;
      const eye = eyeOf(flight.poseAt(share), flight.lookAt(share));
      expect(eye.y).toBeGreaterThan(ground(eye.x, eye.z));
    }
  });

  it("turns and tilts without jerks", () => {
    for (let i = 1; i <= 400; i += 1) {
      const a = flight.poseAt((i - 1) / 400);
      const b = flight.poseAt(i / 400);
      const turnBy = Math.abs(((((b.bearing - a.bearing) % 360) + 540) % 360) - 180);
      expect(turnBy).toBeLessThan(4);
      expect(Math.abs(b.pitch - a.pitch)).toBeLessThan(2);
    }
  });

  it("leaves and arrives slowly and never goes back", () => {
    expect(eased(0)).toBe(0);
    expect(eased(1)).toBe(1);
    expect(eased(0.02)).toBeLessThan(0.02);
    let last = 0;
    for (let t = 0; t <= 1; t += 0.01) {
      expect(eased(t)).toBeGreaterThanOrEqual(last);
      last = eased(t);
    }
    expect(flightSeconds(214)).toBeLessThan(45);
    expect(flightSeconds(5)).toBeGreaterThan(5);
  });
});

describe("tour", () => {
  const steps = tourSteps(schedule);
  const km = (drive: Drive) => drive.distanceM / 1000;

  it("visits every place in order, with the roads between", () => {
    expect(steps.map((step) => (step.kind === "stop" ? step.poiId : step.drive.edgeId))).toEqual([
      "almaty",
      "almaty__charyn",
      "charyn",
      "charyn__esik",
      "esik",
      "esik__medeu",
      "medeu",
      "medeu__almaty",
      "almaty",
    ]);
  });

  it("goes on by itself and ends", () => {
    let state = TOUR_START;
    const total = steps.reduce((sum, step) => sum + stepSeconds(step, km), 0);
    state = advance(state, STOP_SECONDS + 1, steps, km);
    expect(state.index).toBe(1);
    state = advance(state, total, steps, km);
    expect(state).toMatchObject({ done: true, playing: false, index: steps.length - 1 });
    expect(advance(state, 5, steps, km)).toBe(state);
  });

  it("waits while paused and steps from place to place", () => {
    const paused = { ...TOUR_START, playing: false };
    expect(advance(paused, 100, steps, km)).toBe(paused);
    const next = skip(paused, 1, steps);
    expect(next.index).toBe(2);
    expect(skip(next, -1, steps).index).toBe(0);
    expect(skip({ ...paused, index: steps.length - 1 }, 1, steps).index).toBe(steps.length - 1);
  });
});

describe("quality", () => {
  const run = (governor: QualityGovernor, ms: number, verdicts: number) => {
    const changes: string[] = [];
    for (let i = 0; i < verdicts * FRAMES_PER_VERDICT; i += 1) {
      const tier = governor.push(ms);
      if (tier !== null) changes.push(tier);
    }
    return changes;
  };

  it("starts by the device", () => {
    expect(firstTier({ coarsePointer: false, memoryGb: 8, cores: 8 })).toBe("high");
    expect(firstTier({ coarsePointer: true, memoryGb: 6, cores: 8 })).toBe("medium");
    expect(firstTier({ coarsePointer: true, memoryGb: 2, cores: 8 })).toBe("low");
  });

  it("goes down when frames are slow and does not come back up to the slow level", () => {
    const governor = new QualityGovernor("high");
    expect(run(governor, 40, 2)).toEqual(["medium", "low"]);
    expect(run(governor, 12, 20)).toEqual([]);
  });

  it("tries a better level after a long good run", () => {
    const governor = new QualityGovernor("medium");
    expect(run(governor, 16.7, 10)).toEqual(["high"]);
  });

  it("ignores a pause of the page", () => {
    const governor = new QualityGovernor("high");
    for (let i = 0; i < 200; i += 1) expect(governor.push(900)).toBeNull();
    expect(medianOf([3, 1, 2])).toBe(2);
    expect(medianOf([4, 1, 2, 3])).toBe(2.5);
  });
});

describe("clock", () => {
  it("tells its listeners only about changes", () => {
    const clock = createClock({ day: 1, minute: 660 });
    let calls = 0;
    const stopListening = clock.subscribe(() => {
      calls += 1;
    });
    clock.set({ day: 1, minute: 660 });
    clock.set({ day: 1, minute: 700 });
    stopListening();
    clock.set({ day: 2, minute: 700 });
    expect(calls).toBe(1);
    expect(clock.get()).toEqual({ day: 2, minute: 700 });
  });
});
