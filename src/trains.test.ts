import { BoxGeometry, BufferGeometry, Group, Line, Mesh, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { alongPath } from "./doors";
import type { Point } from "./marks";
import { CLEAR_START, KEEP_BEHIND, planOf, RETRY, roundCorners, Timetable, TrackLine, TRAIN, Unit, unitTurns, type Consist, type TrainSettings } from "./trains";
import { SLIDING_DOOR } from "./doors";

/** A train whose doors open and shut in a moment, or go back open once if told to. */
class FakeTrain implements Consist {
  told = 0;
  state: "shut" | "open" | "reopened" = "shut";
  constructor(readonly units: number, readonly length = units * 25, private bounces = 0) {}
  openDoors() {
    this.state = "open";
  }
  closeDoors() {
    this.told++;
    if (this.bounces > 0) {
      this.bounces--;
      this.state = "reopened";
    } else this.state = "shut";
  }
  get opened() {
    return this.state === "open";
  }
  get shut() {
    return this.state === "shut";
  }
  get reopened() {
    return this.state === "reopened";
  }
}

/** A straight track 1000 m long along +x, stopping at 500 m. */
function track(settings: Partial<TrainSettings> = {}, bounces = 0) {
  const line = new TrackLine([[0, 0, 0], [1000, 0, 0]]);
  const made: FakeTrain[] = [];
  const timetable = new Timetable<FakeTrain>(line, 500, { ...TRAIN, ...settings }, 0, (units) => {
    const train = new FakeTrain(units, units * 25, bounces);
    made.push(train);
    return train;
  }, 1.3);
  const run = (seconds: number, viewer: { along: number; across: number; above: number } | null = null) => {
    for (let t = 0; t < seconds; t += 0.05) timetable.step(0.05, viewer);
  };
  return { timetable, made, run };
}

describe("a track line", () => {
  it("runs on straight beyond its ends", () => {
    const line = new TrackLine([[0, 0, 0], [10, 0, 0]]);
    const [point, ahead] = [new Vector3(), new Vector3()];
    line.at(-5, point, ahead);
    expect(point.x).toBeCloseTo(-5);
    line.at(15, point, ahead);
    expect(point.x).toBeCloseTo(15);
  });

  it("rounds a corner into a curve that keeps clear of the corner itself", () => {
    const corner: Point[] = [[0, 0, 0], [100, 0, 0], [100, 0, 100]];
    const points = roundCorners(corner.map(([x, y, z]) => new Vector3(x, y, z)));
    expect(points.length).toBeGreaterThan(3);
    expect(points.every((p) => Math.hypot(p.x - 100, p.z) > 1)).toBe(true);
  });

  it("says how far along and to the side a spot is", () => {
    const line = new TrackLine([[0, -1, 0], [100, -1, 0]]);
    expect(line.beside(30, 0, 2)).toEqual({ along: 30, across: 2, above: 1 });
  });
});

describe("a timetable", () => {
  it("brings its first train to a stop at its stop when the setting says, and opens its doors", () => {
    const { timetable, made, run } = track();
    run(TRAIN.first - 0.5);
    expect(made[0].state).toBe("shut");
    run(1);
    expect(timetable.trains[0].front).toBe(500);
    expect(made[0].state).toBe("open");
  });

  it("stands for its dwell, shuts its doors and leaves, then vanishes at the end of the line", () => {
    const { timetable, made, run } = track();
    run(TRAIN.first + 0.5 + TRAIN.dwell - 1);
    expect(timetable.trains[0].front).toBe(500);
    run(2);
    expect(made[0].state).toBe("shut");
    run(5);
    expect(timetable.trains[0].front).toBeGreaterThan(500);
    run(60);
    expect(timetable.trains.includes(timetable.trains.find((t) => t.consist === made[0])!)).toBe(false);
  });

  it("tries again to close after doors went back open, and leaves only once they shut", () => {
    const { timetable, made, run } = track({}, 1);
    run(TRAIN.first + 0.5 + TRAIN.dwell + 0.1);
    expect(made[0].state).toBe("reopened");
    run(RETRY - 1);
    expect(timetable.trains[0].front).toBe(500);
    run(2);
    expect(made[0].told).toBe(2);
    run(3);
    expect(timetable.trains[0].front).toBeGreaterThan(500);
  });

  it("takes turns at the numbers of units the setting names", () => {
    expect(unitTurns("2, 3")).toEqual([2, 3]);
    const { made, run } = track({ interval: 30 });
    run(100);
    expect(made.slice(0, 3).map(({ units }) => units)).toEqual([2, 3, 2]);
  });

  it("brakes for a viewer in its way and waits until they leave it", () => {
    const { timetable, run } = track();
    run(TRAIN.first + 0.5 + TRAIN.dwell + 2);
    const viewer = { along: 540, across: 0.5, above: 0.9 };
    run(30, viewer);
    const held = timetable.trains[0];
    expect(held.speed).toBe(0);
    expect(held.front).toBeLessThan(540);
    expect(held.front).toBeGreaterThan(510);
    // Beside the track, they are out of its way.
    run(20, { ...viewer, across: 2 });
    expect(held.front).toBeGreaterThan(540);
  });

  it("stops behind a train held at the stop, and a new one waits for the start to be clear", () => {
    const { timetable, run } = track({ interval: 30 }, 1000);
    run(150);
    const [first, second] = timetable.trains;
    expect(first.front).toBe(500);
    expect(second.speed).toBe(0);
    expect(first.front - first.consist.length - second.front).toBeGreaterThanOrEqual(KEEP_BEHIND - 0.01);
    for (const [ahead, behind] of timetable.trains.slice(1).map((t, i) => [timetable.trains[i], t])) {
      expect(ahead.front - ahead.consist.length).toBeGreaterThan(behind.front);
    }
    const last = timetable.trains[timetable.trains.length - 1];
    expect(last.front - last.consist.length).toBeGreaterThan(CLEAR_START - 50);
  });
});

describe("a door that steps out and then slides", () => {
  it("goes along its stretches by distance", () => {
    const path: [number, number][] = [[0, 0.06], [0.76, 0.06]];
    expect(alongPath(path, 0)).toEqual([0, 0]);
    const share = 0.06 / 0.82;
    expect(alongPath(path, share)[1]).toBeCloseTo(0.06);
    expect(alongPath(path, share)[0]).toBeCloseTo(0);
    expect(alongPath(path, 1)).toEqual([0.76, 0.06]);
  });
});

/** A unit like the TW 3000: a short section on one bogie at its cab, a long one on two, a joint between. */
function tram() {
  const model = new Group();
  const section = (name: string, from: number, to: number, bogies: number[]) => {
    const group = new Group();
    group.name = name;
    group.userData.name = name;
    const body = new Mesh(new BoxGeometry(to - from, 3, 2.65));
    body.position.set((from + to) / 2, 1.8, 0);
    group.add(body);
    const holder = new Group();
    holder.userData.name = "bogie";
    for (const x of bogies) holder.add(new Line(new BufferGeometry().setFromPoints([new Vector3(x, 0, 0), new Vector3(x - 1, 0, 0)])));
    group.add(holder);
    model.add(group);
  };
  section("section_A", -12.4, -1.9, [-8.7]);
  section("section_B", -0.8, 12.4, [1.07, 8.79]);
  return model;
}

describe("a unit on its track", () => {
  it("rides each bogie on the line round a curve, its sections meeting at the joint", () => {
    // A quarter circle of 60 m radius, as many short stretches.
    const corners: Point[] = Array.from({ length: 41 }, (_, i) => {
      const angle = (i / 40) * (Math.PI / 2);
      return [60 * Math.sin(angle), 0, 60 - 60 * Math.cos(angle)];
    });
    const line = new TrackLine(corners);
    const model = tram();
    const unit = new Unit(model, planOf(model), SLIDING_DOOR);
    unit.place(line, 50);
    const nearLine = (x: number, section: number) => {
      const spot = new Vector3(x, 0, 0).applyMatrix4(unit.matrices[section]);
      return line.beside(spot.x, spot.y, spot.z);
    };
    expect(nearLine(-8.7, 0).across).toBeLessThan(0.05);
    expect(nearLine(1.07, 1).across).toBeLessThan(0.05);
    expect(nearLine(8.79, 1).across).toBeLessThan(0.05);
    // The joint's middle is where both sections put it.
    const joint = (-1.9 + -0.8) / 2;
    const fromA = new Vector3(joint, 0, 0).applyMatrix4(unit.matrices[0]);
    const fromB = new Vector3(joint, 0, 0).applyMatrix4(unit.matrices[1]);
    expect(fromA.distanceTo(fromB)).toBeLessThan(0.01);
    // Its front, car A's nose, leads: at 50 m along, not behind it.
    expect(nearLine(-12.4, 0).along).toBeGreaterThan(49);
  });
});
