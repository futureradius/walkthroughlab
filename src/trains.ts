import { Bone, Group, Line, Matrix4, Mesh, SkinnedMesh, Vector3, type Object3D } from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { CollisionMesh, Triangle } from "./collision";
import { prepareSurfaces } from "./environment";
import { Door, type DoorMotion, type DoorSettings, type Leaf } from "./doors";
import type { Point, Track } from "./marks";
import type { Footing } from "./motion";
import { choice, fixed, number, type Described } from "./settings";

/** How a train's traffic runs, under `## traffic-<name>` in the config file (#49). */
export interface TrainSettings {
  /** Seconds between trains on each track. */
  interval: number;
  /** Seconds a train stands at its stop with its doors open. */
  dwell: number;
  /** Kilometres an hour a train runs at between stops. */
  speed: number;
  /** How many units each train has, taking turns, such as "2, 3". */
  units: string;
  /** Metres between the couplers of two units. */
  coupler: number;
  /** Seconds after the page opens that the first train stands at its stop. */
  first: number;
}

export const TRAIN: TrainSettings = { interval: 90, dwell: 20, speed: 50, units: "2, 3", coupler: 0.5, first: 15 };

export const TRAIN_DESCRIBED: Described<TrainSettings> = {
  interval: number({
    label: "Interval",
    min: 30,
    max: 600,
    step: 5,
    show: fixed(0, " s"),
    about: "How often a train comes along each track. The tracks take turns, half an interval apart.",
  }),
  dwell: number({
    label: "Dwell",
    min: 5,
    max: 120,
    step: 1,
    show: fixed(0, " s"),
    about: "How long a train stands at its stop with its doors open, before it closes them and leaves.",
  }),
  speed: number({
    label: "Speed",
    min: 10,
    max: 80,
    step: 1,
    show: fixed(0, " km/h"),
    about: "How fast trains run between stops. They brake gently into a stop and pull away the same way.",
  }),
  units: choice({
    label: "Units",
    words: ["1", "2", "3", "1, 2", "2, 3", "1, 2, 3"],
    about: "How many units each train has. With more than one number, trains take turns: one of 2, then one of 3.",
  }),
  coupler: number({
    label: "Coupler gap",
    min: 0,
    max: 2,
    step: 0.05,
    show: fixed(2, " m"),
    about: "How far apart two coupled units are, coupler to coupler.",
  }),
  first: number({
    label: "First train",
    min: 0,
    max: 120,
    step: 1,
    show: fixed(0, " s"),
    about: "How long after the page opens the first train stands at its stop.",
  }),
};

/** Metres a second each second a train gains speed pulling away. */
export const ACCELERATION = 1;
/** Metres a second each second a train loses speed braking for a stop or a train ahead. */
export const SERVICE_BRAKE = 1;
/** Metres a second each second a train loses speed braking hard for a viewer in its way. */
export const EMERGENCY_BRAKE = 2.7;
/** How far ahead a train always looks for a viewer in its way, in metres; further at speed, as far as it needs to stop. */
export const LOOK_AHEAD = 20;
/** Metres a train stops behind the one ahead. */
export const KEEP_BEHIND = 10;
/** Metres at the start of a track line that must be clear before a new train appears there. */
export const CLEAR_START = 40;
/** Seconds a train waits to close its doors again after one went back open on meeting the viewer. */
export const RETRY = 3;
/** Metres a second above which a train hits a viewer who touches it, rather than being solid: 15 km/h. */
export const HIT_SPEED = 15 / 3.6;
/** How far below and above a track line a viewer may stand and be in a train's way, in metres. */
const IN_THE_WAY = { below: 1, above: 4.5 };
/** Metres a train stops short of a viewer in its way. */
const SHORT_OF_VIEWER = 1;
/** Longest radius, in metres, a corner of a track line is rounded to; less where its stretches are short. */
const CURVE_RADIUS = 60;
/** Points each rounded corner is drawn with. */
const CURVE_POINTS = 12;

/** Which numbers of units trains take turns at, from the setting. */
export function unitTurns(units: string): number[] {
  const counts = units
    .split(",")
    .map((word) => Math.round(Number(word.trim())))
    .filter((count) => count >= 1 && count <= 5);
  return counts.length > 0 ? counts : [1];
}

/**
 * A track line, its corners rounded into curves, measured so a train finds
 * where it is any distance along it. Beyond its ends it runs on straight, so
 * a train appearing at the start or vanishing at the end keeps its shape.
 */
export class TrackLine {
  readonly points: Vector3[];
  private readonly to: number[];
  readonly length: number;

  constructor(corners: readonly Point[]) {
    this.points = roundCorners(corners.map(([x, y, z]) => new Vector3(x, y, z)));
    this.to = [0];
    for (let i = 1; i < this.points.length; i++) this.to.push(this.to[i - 1] + this.points[i].distanceTo(this.points[i - 1]));
    this.length = this.to[this.to.length - 1];
  }

  /** The point `along` metres from the start into `point`, and the way the line runs there, one metre long, into `ahead`. */
  at(along: number, point: Vector3, ahead: Vector3) {
    let i = 1;
    while (i < this.points.length - 1 && this.to[i] < along) i++;
    const [from, to] = [this.points[i - 1], this.points[i]];
    const leg = this.to[i] - this.to[i - 1];
    ahead.subVectors(to, from).divideScalar(leg || 1);
    point.copy(from).addScaledVector(ahead, along - this.to[i - 1]);
  }

  /**
   * Where a spot is beside the line, across the floor plan: how far along
   * the line its nearest point is, how far to the side, and how high above
   * the line the spot is there.
   */
  beside(x: number, y: number, z: number): { along: number; across: number; above: number } {
    let best = { along: 0, across: Infinity, above: 0 };
    for (let i = 1; i < this.points.length; i++) {
      const [a, b] = [this.points[i - 1], this.points[i]];
      const [dx, dz] = [b.x - a.x, b.z - a.z];
      const span = dx * dx + dz * dz;
      const share = span === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / span));
      const across = Math.hypot(x - (a.x + dx * share), z - (a.z + dz * share));
      if (across < best.across) {
        best = { along: this.to[i - 1] + share * (this.to[i] - this.to[i - 1]), across, above: y - (a.y + (b.y - a.y) * share) };
      }
    }
    return best;
  }
}

/** A polyline with each inner corner replaced by a curve, as round as its neighbouring stretches allow. */
export function roundCorners(points: Vector3[]): Vector3[] {
  if (points.length < 3) return points;
  const rounded = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
    const into = new Vector3().subVectors(b, a);
    const out = new Vector3().subVectors(c, b);
    const [inLength, outLength] = [into.length(), out.length()];
    into.normalize();
    out.normalize();
    const turn = Math.acos(Math.max(-1, Math.min(1, into.dot(out))));
    if (turn < 1e-3 || inLength === 0 || outLength === 0) {
      rounded.push(b);
      continue;
    }
    // How far before and after the corner the curve begins and ends.
    const reach = Math.min(CURVE_RADIUS * Math.tan(turn / 2), inLength / 2, outLength / 2);
    const begin = b.clone().addScaledVector(into, -reach);
    const end = b.clone().addScaledVector(out, reach);
    for (let k = 0; k <= CURVE_POINTS; k++) {
      const t = k / CURVE_POINTS;
      // A curve from begin to end that the corner pulls towards it.
      rounded.push(
        begin.clone().multiplyScalar((1 - t) * (1 - t)).addScaledVector(b, 2 * t * (1 - t)).addScaledVector(end, t * t),
      );
    }
  }
  rounded.push(points[points.length - 1]);
  return rounded;
}

/** What the timetable needs of a train as it runs: its length, and its doors. */
export interface Consist {
  readonly length: number;
  /** Open the doors on the side the stop line points to. */
  openDoors(): void;
  closeDoors(): void;
  /** Whether every door that was told to open has finished opening. */
  readonly opened: boolean;
  /** Whether every door is shut and staying shut. */
  readonly shut: boolean;
  /** Whether a door went back open on meeting the viewer while closing. */
  readonly reopened: boolean;
}

/** A train on a track: where its front is along the track line, how fast it goes, and how far it is through its stop. */
export interface Running<C extends Consist = Consist> {
  consist: C;
  front: number;
  speed: number;
  /** Whether it has stood at its stop and left. */
  served: boolean;
  /** At its stop: opening, standing open, closing, or not there. */
  stand: "none" | "opening" | "open" | "closing";
  /** Seconds it has stood open, or waited to close again. */
  clock: number;
}

/** Where the viewer is beside a track, if anywhere near it. */
export interface Beside {
  along: number;
  across: number;
  above: number;
}

/**
 * The trains on one track: when each appears at the start of the track
 * line, how fast it may go so it stops at its stop, behind the train ahead
 * and short of a viewer in its way, and how long it stands with its doors
 * open. It knows nothing of how a train looks; its consists do (#49).
 */
export class Timetable<C extends Consist = Consist> {
  readonly trains: Running<C>[] = [];
  /** Seconds since the trains began. */
  private clock = 0;
  /** When the next train is due to appear, in the timetable's seconds. */
  private due: number;
  private turn = 0;
  /** Told when a train has shut its doors at its stop, about to leave. */
  onShut: (train: Running<C>) => void = () => {};

  constructor(
    readonly line: TrackLine,
    /** How far along the line a stopping train's front halts, if it stops. */
    readonly stop: number | undefined,
    private readonly settings: TrainSettings,
    /** Seconds this track's trains come after the first track's, such as half an interval. */
    private readonly offset: number,
    /** A train of this many units. */
    private readonly make: (units: number) => C,
    /** Half the width of a train, in metres, for whether the viewer is in its way. */
    private readonly halfWidth: number,
  ) {
    this.due = Number.NaN;
  }

  /** Metres a second a train runs at between stops. */
  private get cruise(): number {
    return this.settings.speed / 3.6;
  }

  /** Move every train on by one frame, braking for whatever is in its way. */
  step(seconds: number, viewer: Beside | null) {
    if (Number.isNaN(this.due)) this.firstTrain();
    this.clock += seconds;
    if (this.clock >= this.due && this.startClear()) {
      this.appear(0, this.cruise);
      this.due += this.settings.interval;
      // A train held up long enough to miss its turn is not made up for.
      while (this.due < this.clock) this.due += this.settings.interval;
    }
    this.trains.forEach((train, i) => this.move(train, i === 0 ? undefined : this.trains[i - 1], seconds, viewer));
    // Gone into the tunnel at the end of the line.
    while (this.trains.length > 0 && this.trains[0].front - this.trains[0].consist.length > this.line.length) this.trains.shift();
  }

  /** The first train is placed so it stands at its stop `first` seconds from now, plus this track's offset. */
  private firstTrain() {
    const arrive = this.settings.first + this.offset;
    const v = this.cruise;
    const braking = (v * v) / (2 * SERVICE_BRAKE);
    const to = this.stop ?? 0;
    // Seconds from the start of the line at full speed to standing at the stop.
    const travel = to >= braking ? (to - braking) / v + v / SERVICE_BRAKE : Math.sqrt((2 * to) / SERVICE_BRAKE);
    if (this.stop === undefined || travel <= arrive) {
      this.due = this.stop === undefined ? this.offset : arrive - travel;
      return;
    }
    // Too far to come from the start in time: it is already on its way.
    const brakeTime = v / SERVICE_BRAKE;
    const left = arrive >= brakeTime ? v * (arrive - brakeTime) + braking : (SERVICE_BRAKE * arrive * arrive) / 2;
    const speed = Math.min(v, SERVICE_BRAKE * arrive);
    this.appear(Math.max(0, to - left), speed);
    this.due = arrive - travel + this.settings.interval;
  }

  private startClear(): boolean {
    const last = this.trains[this.trains.length - 1];
    return !last || last.front - last.consist.length > CLEAR_START;
  }

  private appear(front: number, speed: number) {
    const turns = unitTurns(this.settings.units);
    const consist = this.make(turns[this.turn % turns.length]);
    this.turn++;
    this.trains.push({ consist, front, speed, served: this.stop === undefined, stand: "none", clock: 0 });
  }

  private move(train: Running<C>, ahead: Running<C> | undefined, seconds: number, viewer: Beside | null) {
    if (train.stand !== "none") {
      this.stand(train, seconds);
      return;
    }
    let limit = this.cruise;
    // The furthest its front may go this frame.
    let cap = Infinity;
    if (!train.served && this.stop !== undefined) {
      limit = Math.min(limit, Math.sqrt(2 * SERVICE_BRAKE * Math.max(0, this.stop - train.front)));
      cap = this.stop;
    }
    if (ahead) {
      const behind = ahead.front - ahead.consist.length - KEEP_BEHIND;
      limit = Math.min(limit, Math.sqrt(2 * SERVICE_BRAKE * Math.max(0, behind - train.front)));
      cap = Math.min(cap, Math.max(train.front, behind));
    }
    if (viewer && viewer.across <= this.halfWidth && viewer.above >= -IN_THE_WAY.below && viewer.above <= IN_THE_WAY.above) {
      const away = viewer.along - train.front;
      const look = Math.max(LOOK_AHEAD, (train.speed * train.speed) / (2 * EMERGENCY_BRAKE));
      if (away > 0 && away <= look) {
        limit = Math.min(limit, Math.sqrt(2 * EMERGENCY_BRAKE * Math.max(0, away - SHORT_OF_VIEWER)));
      }
    }
    train.speed = train.speed > limit
      ? Math.max(limit, train.speed - EMERGENCY_BRAKE * seconds)
      : Math.min(limit, train.speed + ACCELERATION * seconds);
    train.front = Math.min(train.front + train.speed * seconds, Math.max(train.front, cap));
    if (!train.served && this.stop !== undefined && train.front >= this.stop - 0.01) {
      train.front = this.stop;
      train.speed = 0;
      train.stand = "opening";
      train.consist.openDoors();
    }
  }

  /** At its stop: open, stand a while, close, and try again to close doors that went back open. */
  private stand(train: Running<C>, seconds: number) {
    const { consist } = train;
    if (train.stand === "opening") {
      if (consist.opened) Object.assign(train, { stand: "open", clock: 0 });
      return;
    }
    if (train.stand === "open") {
      train.clock += seconds;
      if (train.clock >= this.settings.dwell) {
        Object.assign(train, { stand: "closing", clock: 0 });
        consist.closeDoors();
      }
      return;
    }
    if (consist.reopened) {
      train.clock += seconds;
      if (train.clock >= RETRY) {
        train.clock = 0;
        consist.closeDoors();
      }
      return;
    }
    if (consist.shut) {
      Object.assign(train, { stand: "none", served: true, clock: 0 });
      this.onShut(train);
    }
  }
}

/** A section of a unit as its file has it: where its bogies are along it, its length, and its walls. */
interface SectionPlan {
  object: Object3D;
  /** Where along the unit, as x in the file, each bogie's centre is, front first. */
  bogies: number[];
  min: number;
  max: number;
  /** Its collision mesh where the file has it, nine numbers a triangle. */
  walls: Float32Array;
}

/** A door of a unit as its file has it. */
interface DoorPlan {
  section: number;
  /** Across the unit, as z in the file: which side the door is on, + or −. */
  side: number;
  motion: DoorMotion;
  /** Each leaf's model in the file, and its closed collision mesh. */
  leaves: { model: Object3D | undefined; walls: Float32Array }[];
}

/** The bellows' collision mesh: its corners, and how much each follows each section. */
interface BellowsPlan {
  corners: Float32Array;
  /** For each corner, the sections it follows and how much. */
  follows: { section: number; weight: number }[][];
  /** Corner numbers, three a triangle. */
  triangles: number[];
}

/** Everything a unit's file says that its copies need. */
interface UnitPlan {
  sections: SectionPlan[];
  doors: DoorPlan[];
  bellows: BellowsPlan | undefined;
  /** Where its front and back are, as x in the file: its front faces −x. */
  front: number;
  back: number;
  halfWidth: number;
  /** For each bone of its bellows, the section it follows, by the bone's name. */
  bones: Map<string, number>;
}

const nameOf = (object: Object3D) => String(object.userData.name ?? object.name ?? "").trim().toLowerCase();

/** The objects below `of` that `test` picks, not looking inside those it picks. */
function below(of: Object3D, test: (object: Object3D) => boolean): Object3D[] {
  const found: Object3D[] = [];
  const walk = (at: Object3D) => at.children.forEach((child) => (test(child) ? found.push(child) : walk(child)));
  walk(of);
  return found;
}

/** Corner positions of every triangle under an object, where the file has them. */
function wallsOf(root: Object3D): Float32Array {
  root.updateWorldMatrix(true, true);
  const corners: number[] = [];
  const corner = new Vector3();
  root.traverse((object) => {
    if (!(object instanceof Mesh) || object instanceof SkinnedMesh) return;
    const positions = object.geometry.getAttribute("position");
    const index = object.geometry.getIndex();
    const count = index ? index.count : positions.count;
    for (let i = 0; i < count; i++) {
      corner.fromBufferAttribute(positions, index ? index.getX(i) : i).applyMatrix4(object.matrixWorld);
      corners.push(corner.x, corner.y, corner.z);
    }
  });
  return Float32Array.from(corners);
}

/** The points of the first line under an object, where the file has them. */
function lineOf(root: Object3D): Vector3[] {
  root.updateWorldMatrix(true, true);
  let points: Vector3[] = [];
  root.traverse((object) => {
    if (points.length > 0 || !(object instanceof Line)) return;
    const positions = object.geometry.getAttribute("position");
    for (let i = 0; i < positions.count; i++) points.push(new Vector3().fromBufferAttribute(positions, i).applyMatrix4(object.matrixWorld));
  });
  return points;
}

/** Read a unit's file: its sections and their bogies, its doors, its bellows and its walls. */
export function planOf(model: Object3D): UnitPlan {
  model.updateWorldMatrix(true, true);
  const isSection = (object: Object3D) => !(object instanceof Bone) && nameOf(object).startsWith("section") && object.children.length > 0;
  const objects = below(model, isSection);
  const extent = (object: Object3D) => {
    let min = Infinity, max = -Infinity, half = 0;
    object.traverse((inner) => {
      if (!(inner instanceof Mesh) || inner instanceof SkinnedMesh) return;
      if (nameOf(inner).includes("collision") || inner.parent && nameOf(inner.parent) === "collision mesh") return;
      inner.geometry.computeBoundingBox();
      const box = inner.geometry.boundingBox!.clone().applyMatrix4(inner.matrixWorld);
      min = Math.min(min, box.min.x);
      max = Math.max(max, box.max.x);
      half = Math.max(half, Math.abs(box.min.z), Math.abs(box.max.z));
    });
    return { min, max, half };
  };
  const sections: SectionPlan[] = objects
    .map((object) => {
      const bogies = below(object, (inner) => nameOf(inner).startsWith("bogie") && !(inner instanceof Line))
        .flatMap((holder) => below(holder, (inner) => inner instanceof Line))
        .map((line) => lineOf(line)[0]?.x)
        .filter((x): x is number => x !== undefined)
        .sort((a, b) => a - b);
      const walls = below(object, (inner) => nameOf(inner) === "collision mesh" && inner.parent === object);
      return { object, bogies, ...extent(object), walls: Float32Array.from(walls.flatMap((each) => Array.from(wallsOf(each)))) };
    })
    .sort((a, b) => a.min - b.min);
  const halfWidth = Math.max(...sections.map((section) => (section as SectionPlan & { half: number }).half));
  const doors: DoorPlan[] = [];
  sections.forEach((section, index) => {
    for (const door of below(section.object, (inner) => nameOf(inner).startsWith("door-sliding"))) {
      const leaves = door.children.filter((inner) => nameOf(inner).startsWith("leaf-"));
      const parts: DoorMotion["parts"] = [];
      const planned: DoorPlan["leaves"] = [];
      let side = 0;
      const corners: Vector3[] = [];
      for (const leaf of leaves) {
        const path = lineOf(below(leaf, (inner) => inner instanceof Line)[0] ?? new Group());
        const model = leaf.children.find((inner) => nameOf(inner) === "model");
        const walls = leaf.children.find((inner) => nameOf(inner) === "collision mesh");
        if (path.length < 2) continue;
        side ||= Math.sign(path[1].z - path[0].z);
        const offsets = path.slice(1).map((point): [number, number] => [point.x - path[0].x, point.z - path[0].z]);
        parts.push({ leaf: nameOf(leaf), offset: offsets[offsets.length - 1], path: offsets });
        const closed = walls ? wallsOf(walls) : new Float32Array();
        for (let i = 0; i < closed.length; i += 3) corners.push(new Vector3(closed[i], closed[i + 1], closed[i + 2]));
        planned.push({ model, walls: closed });
      }
      if (parts.length === 0) continue;
      const low = corners.reduce((a, b) => a.clone().min(b), corners[0] ?? new Vector3());
      const high = corners.reduce((a, b) => a.clone().max(b), corners[0] ?? new Vector3());
      doors.push({
        section: index,
        side,
        motion: { kind: "sliding", parts, centre: [(low.x + high.x) / 2, (low.z + high.z) / 2], bottom: low.y, top: high.y },
        leaves: planned,
      });
    }
  });
  // The bellows bend with the sections, as their bones say.
  const bones = new Map<string, number>();
  let bellows: BellowsPlan | undefined;
  model.traverse((object) => {
    if (!(object instanceof SkinnedMesh)) return;
    object.skeleton.bones.forEach((bone) => {
      const index = sections.findIndex((section) => nameOf(section.object).replace(/_\d+$/, "") === nameOf(bone).replace(/_\d+$/, ""));
      if (index >= 0) bones.set(nameOf(bone), index);
    });
    if (bellows || !(object.parent && nameOf(object.parent) === "collision mesh")) return;
    const geometry = object.geometry;
    const positions = geometry.getAttribute("position");
    const skinIndex = geometry.getAttribute("skinIndex");
    const skinWeight = geometry.getAttribute("skinWeight");
    const corners = new Float32Array(positions.count * 3);
    const corner = new Vector3();
    const follows: BellowsPlan["follows"] = [];
    for (let i = 0; i < positions.count; i++) {
      corner.fromBufferAttribute(positions, i).applyMatrix4(object.matrixWorld).toArray(corners, i * 3);
      const each: { section: number; weight: number }[] = [];
      for (let k = 0; k < 4; k++) {
        const weight = skinWeight.getComponent(i, k);
        const bone = object.skeleton.bones[skinIndex.getComponent(i, k)];
        const section = bone ? bones.get(nameOf(bone)) : undefined;
        if (weight > 0 && section !== undefined) each.push({ section, weight });
      }
      follows.push(each);
    }
    const index = geometry.getIndex();
    const triangles = index ? Array.from(index.array as ArrayLike<number>) : Array.from({ length: positions.count }, (_, i) => i);
    bellows = { corners, follows, triangles };
  });
  return {
    sections,
    doors,
    bellows,
    front: Math.min(...sections.map(({ min }) => min)),
    back: Math.max(...sections.map(({ max }) => max)),
    halfWidth,
    bones,
  };
}

/** Each object of a model and its copy, found by walking both alike. */
function pairs(original: Object3D, copy: Object3D, into = new Map<Object3D, Object3D>()) {
  into.set(original, copy);
  original.children.forEach((child, i) => pairs(child, copy.children[i], into));
  return into;
}

/** A section placed in the world: where its file's x, y and z go. */
const UP = new Vector3(0, 1, 0);

/**
 * Where a section goes: `pivot` in the world is `at` along its x in the
 * file, and its front, −x in the file, faces `forward`.
 */
function placing(pivot: Vector3, at: number, forward: Vector3, into: Matrix4): Matrix4 {
  const back = forward.clone().negate();
  const up = UP.clone().addScaledVector(forward, -UP.dot(forward)).normalize();
  const side = new Vector3().crossVectors(back, up);
  into.makeBasis(back, up, side);
  into.setPosition(pivot.clone().sub(new Vector3(at, 0, 0).applyMatrix4(new Matrix4().extractRotation(into))));
  return into;
}

/** One unit of a train: a copy of its file, its sections placed along a track line, its doors and walls following them. */
export class Unit {
  readonly object: Object3D;
  /** Where each section is now, from where its file has it. */
  readonly matrices: Matrix4[];
  readonly doors: { door: Door; plan: DoorPlan }[];
  private readonly sections: Object3D[];
  private readonly bones: { bone: Object3D; section: number }[] = [];
  private placedWalls: Triangle[] = [];

  constructor(template: Object3D, readonly plan: UnitPlan, doorSettings: DoorSettings) {
    this.object = cloneSkinned(template);
    const copies = pairs(template, this.object);
    this.matrices = plan.sections.map(() => new Matrix4());
    this.sections = plan.sections.map(({ object }) => copies.get(object)!);
    this.object.traverse((object) => {
      if (object instanceof SkinnedMesh) object.frustumCulled = false;
      if (object instanceof Bone && plan.bones.has(nameOf(object))) this.bones.push({ bone: object, section: plan.bones.get(nameOf(object))! });
    });
    this.doors = plan.doors.map((door) => {
      const leaves: Leaf[] = door.leaves.map(({ model, walls }) => ({ model: model ? copies.get(model) : undefined, walls }));
      return { door: new Door(door.motion, leaves, doorSettings, { told: true, carried: () => this.matrices[door.section] }), plan: door };
    });
    for (const section of this.sections) section.matrixAutoUpdate = false;
    for (const { bone } of this.bones) bone.matrixAutoUpdate = false;
  }

  /** Metres from its front to its back. */
  get length(): number {
    return this.plan.back - this.plan.front;
  }

  /** Put its front `front` metres along the line, each section on its bogies, those with one bogie hanging on their neighbour. */
  place(line: TrackLine, front: number) {
    const { sections } = this.plan;
    const point = new Vector3();
    const ahead = new Vector3();
    const on = (x: number) => {
      line.at(front - (x - this.plan.front), point, ahead);
      return point.clone();
    };
    const placed = sections.map(() => false);
    sections.forEach((section, i) => {
      if (section.bogies.length < 2) return;
      const [a, b] = [section.bogies[0], section.bogies[section.bogies.length - 1]];
      const [pa, pb] = [on(a), on(b)];
      placing(pa, a, pa.clone().sub(pb).normalize(), this.matrices[i]);
      placed[i] = true;
    });
    // A section with one bogie hangs at the joint on a neighbour already placed.
    for (let round = 0; round < sections.length; round++) {
      sections.forEach((section, i) => {
        if (placed[i]) return;
        const neighbour = [i - 1, i + 1].find((k) => k >= 0 && k < sections.length && placed[k]);
        if (neighbour === undefined) return;
        const joint = neighbour > i ? (section.max + sections[neighbour].min) / 2 : (sections[neighbour].max + section.min) / 2;
        const hinge = new Vector3(joint, 0, 0).applyMatrix4(this.matrices[neighbour]);
        if (section.bogies.length === 0) {
          this.matrices[i].copy(this.matrices[neighbour]);
        } else {
          const bogie = on(section.bogies[0]);
          const forward = bogie.x === hinge.x && bogie.z === hinge.z ? ahead.clone() : section.bogies[0] < joint ? bogie.sub(hinge) : hinge.clone().sub(bogie);
          placing(hinge, joint, forward.normalize(), this.matrices[i]);
        }
        placed[i] = true;
      });
    }
    // With no bogie at all, the unit rides its front on the line, straight.
    if (!placed.some(Boolean)) {
      const pa = on(this.plan.front);
      const pb = on(this.plan.back);
      for (const matrix of this.matrices) placing(pa, this.plan.front, pa.clone().sub(pb).normalize(), matrix);
    }
    this.sections.forEach((section, i) => {
      section.matrix.copy(this.matrices[i]);
      section.matrixWorldNeedsUpdate = true;
    });
    for (const { bone, section } of this.bones) {
      bone.matrix.copy(this.matrices[section]);
      bone.matrixWorldNeedsUpdate = true;
    }
    for (const { door } of this.doors) door.follow();
    this.placedWalls = [];
  }

  /** Its walls and floors as they stand now: its sections', its bellows' and its doors'. */
  walls(): Triangle[] {
    return [...this.bodyWalls(), ...this.doors.flatMap(({ door }) => door.walls())];
  }

  /** Its sections' and bellows' walls, worked out once each time it is placed. */
  private bodyWalls(): Triangle[] {
    if (this.placedWalls.length > 0) return this.placedWalls;
    const walls: Triangle[] = [];
    const corner = new Vector3();
    this.plan.sections.forEach((section, i) => {
      for (let t = 0; t + 9 <= section.walls.length; t += 9) {
        const moved = new Float32Array(9);
        for (let c = 0; c < 9; c += 3) corner.fromArray(section.walls, t + c).applyMatrix4(this.matrices[i]).toArray(moved, c);
        walls.push(moved);
      }
    });
    const bellows = this.plan.bellows;
    if (bellows) {
      const corners = new Float32Array(bellows.corners.length);
      const sum = new Vector3();
      for (let i = 0; i < bellows.follows.length; i++) {
        sum.set(0, 0, 0);
        let total = 0;
        for (const { section, weight } of bellows.follows[i]) {
          sum.addScaledVector(corner.fromArray(bellows.corners, i * 3).applyMatrix4(this.matrices[section]), weight);
          total += weight;
        }
        (total > 0 ? sum.divideScalar(total) : corner.fromArray(bellows.corners, i * 3)).toArray(corners, i * 3);
      }
      for (let t = 0; t + 3 <= bellows.triangles.length; t += 3) {
        const moved = new Float32Array(9);
        for (let c = 0; c < 3; c++) moved.set(corners.subarray(bellows.triangles[t + c] * 3, bellows.triangles[t + c] * 3 + 3), c * 3);
        walls.push(moved);
      }
    }
    this.placedWalls = walls;
    return walls;
  }

  /** Whether a spot is inside it: within a section, between its floor and its roof. */
  holds(at: Footing): boolean {
    const spot = new Vector3();
    return this.plan.sections.some((section, i) => {
      spot.set(at.x, at.floor + 0.5, at.z).applyMatrix4(this.matrices[i].clone().invert());
      return spot.x > section.min && spot.x < section.max && Math.abs(spot.z) < this.plan.halfWidth && spot.y > 0 && spot.y < 4;
    });
  }

  /** Which way a door's outside faces in the world now: + or − of its section's side. */
  outward(door: DoorPlan): Vector3 {
    return new Vector3(0, 0, door.side).transformDirection(this.matrices[door.section]);
  }

  /** Where its middle is now. */
  middle(): Vector3 {
    const middle = new Vector3();
    this.matrices.forEach((matrix, i) => {
      const { min, max } = this.plan.sections[i];
      middle.add(new Vector3((min + max) / 2, 1.5, 0).applyMatrix4(matrix));
    });
    return middle.divideScalar(Math.max(1, this.matrices.length));
  }
}

/** A train of coupled units, which the timetable runs. */
export class Train implements Consist {
  /** Which way the platform is from its stop, to open the doors on that side. */
  platform = new Vector3();
  private told: Door[] = [];

  constructor(readonly units: Unit[], private readonly coupler: number) {}

  get length(): number {
    return this.units.reduce((sum, unit) => sum + unit.length, 0) + this.coupler * (this.units.length - 1);
  }

  /** Put each unit behind the one before, the first unit's front `front` metres along. */
  place(line: TrackLine, front: number) {
    let at = front;
    for (const unit of this.units) {
      unit.place(line, at);
      at -= unit.length + this.coupler;
    }
  }

  openDoors() {
    this.told = this.units.flatMap((unit) =>
      unit.doors.filter(({ plan }) => unit.outward(plan).dot(this.platform) > 0).map(({ door }) => door),
    );
    for (const door of this.told) door.open();
  }

  closeDoors() {
    for (const door of this.told) door.close();
  }

  get opened(): boolean {
    return this.told.every((door) => door.opened);
  }

  get shut(): boolean {
    return this.told.every((door) => door.shut);
  }

  get reopened(): boolean {
    return this.told.some((door) => door.staysOpen);
  }

  walls(): Triangle[] {
    return this.units.flatMap((unit) => unit.walls());
  }

  holds(at: Footing): boolean {
    return this.units.some((unit) => unit.holds(at));
  }

  get doors(): Door[] {
    return this.units.flatMap((unit) => unit.doors.map(({ door }) => door));
  }
}

/** The viewer as trains meet them: where they stand, and being pushed or sent back. */
export interface Rider {
  footing: Footing;
  shove(to: Footing): void;
}

/**
 * The trains of one traffic mark, running along each of its tracks once
 * their unit's file has arrived (#49). A train brakes for the viewer in its
 * way; one moving faster than HIT_SPEED that the viewer touches sends them
 * back, and so does one shutting its doors with them inside; slower, it is
 * solid and pushes them.
 */
export class Trains {
  readonly group = new Group();
  readonly settings: TrainSettings = { ...TRAIN };
  private timetables: Timetable<Train>[] = [];
  private template: Object3D | undefined;
  private plan: UnitPlan | undefined;
  private spare: Unit[] = [];
  private near: Train[] = [];
  /** Told to send the viewer back to where they entered. */
  onSetBack: () => void = () => {};
  private pendingSetBack = false;

  constructor(private readonly tracks: Track[], private readonly doorSettings: DoorSettings) {}

  /** The unit's file has arrived: trains begin to run. */
  grow(model: Object3D) {
    model.updateWorldMatrix(true, true);
    this.plan = planOf(model);
    // Lines and collision meshes are only marks.
    const marks: Object3D[] = [];
    model.traverse((object) => {
      if (object instanceof Line || nameOf(object) === "collision mesh") marks.push(object);
    });
    for (const mark of marks) mark.visible = false;
    // Lit by the sky for now, its glass and glowing parts as the environment's (#49).
    prepareSurfaces(model, [], 1);
    this.template = model;
    const plan = this.plan;
    this.timetables = this.tracks.map((track, i) => {
      const line = new TrackLine(track.line);
      const stop = track.stop ? line.beside(track.stop[0][0], track.stop[0][1], track.stop[0][2]).along : undefined;
      const platform = track.stop
        ? new Vector3(track.stop[1][0] - track.stop[0][0], 0, track.stop[1][2] - track.stop[0][2]).normalize()
        : new Vector3();
      const timetable = new Timetable<Train>(
        line,
        stop,
        this.settings,
        (i % 2) * (this.settings.interval / 2),
        (units) => {
          const train = new Train(Array.from({ length: units }, () => this.unit()), this.settings.coupler);
          train.platform.copy(platform);
          for (const unit of train.units) this.group.add(unit.object);
          return train;
        },
        plan.halfWidth,
      );
      timetable.onShut = ({ consist }) => {
        if (this.viewer && consist.holds(this.viewer)) this.pendingSetBack = true;
      };
      return timetable;
    });
  }

  private viewer: Footing | undefined;

  private unit(): Unit {
    return this.spare.pop() ?? new Unit(this.template!, this.plan!, this.doorSettings);
  }

  /** Every wall and floor of the trains near the viewer, as they stand now. */
  walls(): Triangle[] {
    return this.near.flatMap((train) => train.walls());
  }

  /** Move every train on by one frame, braking, opening doors, and pushing or sending back the viewer. */
  update(seconds: number, collision: CollisionMesh, viewer: Rider) {
    if (!this.plan) return;
    this.viewer = viewer.footing;
    const before = new Set(this.timetables.flatMap((each) => each.trains.map(({ consist }) => consist)));
    for (const timetable of this.timetables) {
      const { x, z, floor } = viewer.footing;
      timetable.step(seconds, timetable.line.beside(x, floor, z));
      for (const { consist, front } of timetable.trains) consist.place(timetable.line, front);
    }
    const running = this.timetables.flatMap((each) => each.trains);
    const now = new Set(running.map(({ consist }) => consist));
    // Gone into the tunnel: their units wait to make the next train.
    for (const train of before) {
      if (now.has(train)) continue;
      for (const unit of train.units) {
        unit.object.removeFromParent();
        this.spare.push(unit);
      }
    }
    const { x, z } = viewer.footing;
    this.near = running
      .filter(({ consist }) => consist.units.some((unit) => Math.hypot(unit.middle().x - x, unit.middle().z - z) < unit.length / 2 + 4))
      .map(({ consist }) => consist);
    for (const train of this.near) for (const door of train.doors) door.update(seconds, collision, viewer);
    for (const { consist, speed } of running) {
      if (!this.near.includes(consist)) continue;
      const at = viewer.footing;
      const [clearX, clearZ] = collision.clearOf(consist.walls(), at);
      if (clearX === at.x && clearZ === at.z) continue;
      if (speed > HIT_SPEED) {
        this.pendingSetBack = true;
        continue;
      }
      viewer.shove(collision.terrain(at, clearX, clearZ));
    }
    if (this.pendingSetBack) {
      this.pendingSetBack = false;
      this.onSetBack();
    }
  }
}
