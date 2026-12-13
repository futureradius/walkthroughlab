import { Color, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { ESCALATOR, EscalatorLine, lightAlong, Ride, spacingOf } from "./escalators";
import type { Point } from "./marks";

// Flat for 2 m in the lower hall, up a 30° slope rising 3 m, flat for 2 m above.
const run = 3 / Math.tan(Math.PI / 6);
const up: Point[] = [[0, 0, 0], [2, 0, 0], [2 + run, 3, 0], [4 + run, 3, 0]];
const slope = 2 * 3;

describe("an escalator line", () => {
  const line = new EscalatorLine(up);
  const point = new Vector3();
  const ahead = new Vector3();

  it("measures its length along every stretch", () => {
    expect(line.length).toBeCloseTo(2 + slope + 2);
  });

  it("finds where it is a distance along, and which way it runs there", () => {
    line.at(2 + slope / 2, point, ahead);
    expect(point.y).toBeCloseTo(1.5);
    expect(ahead.length()).toBeCloseTo(1);
    expect(ahead.y).toBeCloseTo(0.5);
    line.at(line.length, point, ahead);
    expect(point.toArray()).toEqual(up[3].map((v) => expect.closeTo(v)));
  });

  it("finds its point nearest a spot, such as feet on the slope", () => {
    line.at(5, point, ahead);
    const { along, distance } = line.nearest(point.clone().add(new Vector3(0, 0, 0.3)));
    expect(along).toBeCloseTo(5);
    expect(distance).toBeCloseTo(0.3);
  });

  it("turns its steps' fronts down the escalator, going up or going down", () => {
    line.at(1, point, ahead);
    // Going up towards +x, so the fronts face -x.
    expect(line.turnOf(ahead)).toBeCloseTo(-Math.PI / 2);
    const down = new EscalatorLine([...up].reverse());
    expect(down.rises).toBe(false);
    down.at(1, point, ahead);
    // Going down towards -x, the fronts face -x too.
    expect(down.turnOf(ahead)).toBeCloseTo(-Math.PI / 2);
  });
});

describe("steps along a line", () => {
  it("fit a whole number of steps, spaced as near their depth as that allows", () => {
    expect(spacingOf(10, 0.4)).toEqual({ count: 25, spacing: 0.4 });
    const { count, spacing } = spacingOf(10.1, 0.4);
    expect(count).toBe(25);
    expect(spacing).toBeCloseTo(0.404);
  });

  it("take the light of the probes either side, evenly spaced from start to end", () => {
    const probes = [[0, 0, 0], [1, 2, 4], [1, 1, 1]];
    expect(lightAlong(probes, 0, 8, new Color()).toArray()).toEqual([0, 0, 0]);
    expect(lightAlong(probes, 2, 8, new Color()).toArray()).toEqual([0.5, 1, 2]);
    expect(lightAlong(probes, 4, 8, new Color()).toArray()).toEqual([1, 2, 4]);
    expect(lightAlong(probes, 8, 8, new Color()).toArray()).toEqual([1, 1, 1]);
  });
});

describe("riding an escalator", () => {
  const level = { x: 1, z: 0 };
  const frames = (ride: Ride, ahead: typeof level | null, seconds: number, settings = ESCALATOR) => {
    let east = 0;
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) east += ride.step(ahead, 1 / 60, settings).east;
    return east;
  };

  it("eases in to the escalator's speed after stepping on", () => {
    const ride = new Ride();
    const first = ride.step(level, 1 / 60, ESCALATOR).east;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan((ESCALATOR.speed / 60) * 0.05);
    frames(ride, level, ESCALATOR.easing);
    expect(ride.step(level, 1 / 60, ESCALATOR).east).toBeCloseTo(ESCALATOR.speed / 60);
  });

  it("drifts about 10 cm onto the landing after stepping off, then stops", () => {
    const ride = new Ride();
    frames(ride, level, 2);
    const drift = frames(ride, null, 1);
    expect(drift).toBeCloseTo((ESCALATOR.speed * ESCALATOR.easing) / 2, 2);
    expect(drift).toBeGreaterThan(0.08);
    expect(drift).toBeLessThan(0.12);
    expect(ride.step(null, 1 / 60, ESCALATOR).east).toBe(0);
  });

  it("carries at once with no easing", () => {
    const ride = new Ride();
    expect(ride.step(level, 0.1, { ...ESCALATOR, easing: 0 }).east).toBeCloseTo(ESCALATOR.speed * 0.1);
  });
});
