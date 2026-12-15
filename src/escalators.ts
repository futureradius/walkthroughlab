import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Sphere,
  Vector3,
  type Material,
  type MeshStandardMaterial,
  type Object3D,
  type Texture,
} from "three";
import { heightOn, type CollisionMesh, type Triangle } from "./collision";
import { BAKED_LIGHT_RANGE } from "./environment";
import type { Point } from "./marks";
import type { Footing, Ground } from "./motion";
import { fixed, number, type Described } from "./settings";

/** How the escalators of one `escalator-<name>` layer run, under `## escalator-<name>` in the config file (#48). */
export interface EscalatorSettings {
  /** Metres a second the steps move along the escalator line, and carry whoever stands on it. */
  speed: number;
  /** Seconds stepping on takes to reach that speed, and stepping off to lose it. */
  easing: number;
}

export const ESCALATOR: EscalatorSettings = { speed: 0.5, easing: 0.4 };

export const ESCALATOR_DESCRIBED: Described<EscalatorSettings> = {
  speed: number({
    label: "Speed",
    min: 0.1,
    max: 1.5,
    step: 0.05,
    show: fixed(2, " m/s"),
    about: "How fast the steps move along the escalator line, and carry whoever stands on them. They never stop.",
  }),
  easing: number({
    label: "Easing",
    min: 0,
    max: 2,
    step: 0.05,
    show: fixed(2, " s"),
    about: "How long stepping on takes to reach the escalator's speed, and stepping off to lose it, drifting a little onto the landing. 0 is at once.",
  }),
};

/** Where a light probe lies in the baked light, as `npm run optimize` noted it. */
export interface ProbeSpot {
  picture: number;
  /** Its middle, in the picture's coordinates. */
  spot: [number, number];
}

/** The escalators of one layer, as loaded. */
export interface EscalatorParts {
  /** After `escalator-`, which also names its step file. */
  name: string;
  /** Each escalator line, its points in order the way the steps move. */
  lines: Point[][];
  /** For each line, the probes laid evenly along it from start to end, if the environment was baked. */
  probes: (ProbeSpot[] | undefined)[];
  /** The smooth slopes that carry the viewer, nine numbers a triangle. */
  slopes: Float32Array;
}

/** How far above or below a slope the feet may be and still stand on it, in metres. */
const ON_SLOPE = 0.05;

/** Starts and stops gently, never jerks. */
const ease = (share: number) => share * share * (3 - 2 * share);

/** An escalator line, measured: where it is a distance along, and which point of it is nearest a spot. */
export class EscalatorLine {
  readonly points: Vector3[];
  /** Metres along the line to each point. */
  private readonly to: number[];
  readonly length: number;
  /** Whether it ends higher than it begins: an escalator going up, whose steps' fronts face back down it. */
  readonly rises: boolean;

  constructor(points: readonly Point[]) {
    this.points = points.map(([x, y, z]) => new Vector3(x, y, z));
    this.to = [0];
    for (let i = 1; i < this.points.length; i++) this.to.push(this.to[i - 1] + this.points[i].distanceTo(this.points[i - 1]));
    this.length = this.to[this.to.length - 1];
    this.rises = this.points[this.points.length - 1].y > this.points[0].y;
  }

  /** The point `along` metres from its start into `point`, and which way the line runs there, one metre long, into `ahead`. */
  at(along: number, point: Vector3, ahead: Vector3) {
    let i = 1;
    while (i < this.points.length - 1 && this.to[i] < along) i++;
    const [from, to] = [this.points[i - 1], this.points[i]];
    const leg = this.to[i] - this.to[i - 1];
    ahead.subVectors(to, from).divideScalar(leg || 1);
    point.copy(from).addScaledVector(ahead, Math.max(0, Math.min(leg, along - this.to[i - 1])));
  }

  /** How far along the line its point nearest `spot` is, and how far from `spot` that point lies. */
  nearest(spot: Vector3): { along: number; distance: number } {
    let best = { along: 0, distance: Infinity };
    const leg = new Vector3();
    const off = new Vector3();
    for (let i = 1; i < this.points.length; i++) {
      leg.subVectors(this.points[i], this.points[i - 1]);
      const span = leg.lengthSq();
      const share = span === 0 ? 0 : Math.max(0, Math.min(1, off.subVectors(spot, this.points[i - 1]).dot(leg) / span));
      const distance = off.copy(this.points[i - 1]).addScaledVector(leg, share).distanceTo(spot);
      if (distance < best.distance) best = { along: this.to[i - 1] + share * Math.sqrt(span), distance };
    }
    return best;
  }

  /**
   * Radians a step is turned about the upright here, from facing +z towards
   * +x, as props count it: its front, the edge that rides the line, faces
   * down the escalator, so steps form stairs on the slope whichever way they move.
   */
  turnOf(ahead: Vector3): number {
    const back = this.rises ? -1 : 1;
    return Math.atan2(ahead.x * back, ahead.z * back);
  }
}

/** How many steps ride a line of this length, and how far apart, as near their own depth as fits a whole number of them. */
export function spacingOf(length: number, depth: number): { count: number; spacing: number } {
  const count = Math.max(1, Math.round(length / Math.max(depth, 0.01)));
  return { count, spacing: length / count };
}

/**
 * Where place `i` of a line's steps is once the steps have travelled
 * `travelled` metres, and which step rides there. A step vanishing at the
 * end comes back at the start, so the places pass the steps along one each
 * time they have moved one spacing; a step keeps its own number throughout,
 * so whatever is its own, such as its texture's shift, rides with it.
 */
export function stepAt(i: number, travelled: number, count: number, spacing: number): { along: number; step: number } {
  const laps = Math.floor(travelled / spacing);
  return { along: travelled - laps * spacing + i * spacing, step: (((i - laps) % count) + count) % count };
}

/**
 * How far step `step` of line `line` slides its texture front to back, as a
 * share of the picture from 0 to 1, so neighbouring steps do not all show the
 * same scuffs. Always the same for the same step, on every visit. Its grooves
 * run front to back, so they line up with its neighbours' whatever the shift.
 */
export function textureShiftOf(line: number, step: number): number {
  let mixed = Math.imul(line + 1, 0x9e3779b1) ^ Math.imul(step + 1, 0x85ebca6b);
  mixed = Math.imul(mixed ^ (mixed >>> 15), 0x2c1b3c6d);
  mixed ^= mixed >>> 13;
  return (mixed >>> 0) / 2 ** 32;
}

/** The light `along` metres down a line of this length, blended between the probes either side, which lie evenly from its start to its end. */
export function lightAlong(probes: readonly (readonly number[])[], along: number, length: number, into: Color): Color {
  if (probes.length === 1) return into.fromArray(probes[0]);
  const at = Math.max(0, Math.min(1, along / (length || 1))) * (probes.length - 1);
  const i = Math.min(Math.floor(at), probes.length - 2);
  const share = at - i;
  return into.setRGB(
    probes[i][0] + (probes[i + 1][0] - probes[i][0]) * share,
    probes[i][1] + (probes[i + 1][1] - probes[i][1]) * share,
    probes[i][2] + (probes[i + 1][2] - probes[i][2]) * share,
  );
}

/**
 * Being carried: the escalator's speed eases in after stepping onto a slope
 * and eases out after stepping off, along the way the line runs where the
 * viewer last stood on it.
 */
export class Ride {
  /** 0 standing still, 1 carried at the escalator's full speed. */
  share = 0;
  /** Metres east and south for each metre along the line, where the viewer last stood on it. */
  private readonly way = { east: 0, south: 0 };

  /** The metres east and south to carry the viewer this frame; `ahead` is the way the line runs where they stand on a slope, or null off it. */
  step(ahead: { x: number; z: number } | null, seconds: number, settings: EscalatorSettings): Ground {
    if (ahead) Object.assign(this.way, { east: ahead.x, south: ahead.z });
    const change = settings.easing > 0 ? seconds / settings.easing : 1;
    this.share = Math.max(0, Math.min(1, this.share + (ahead ? change : -change)));
    const metres = settings.speed * ease(this.share) * seconds;
    return { east: this.way.east * metres, south: this.way.south * metres };
  }
}

/** One part of a step's file, by material, its corners where they are in the step. */
interface StepPart {
  geometry: BufferGeometry;
  material: Material;
}

/** Every part of a step's file, by material. */
export function stepOf(model: Object3D): StepPart[] {
  model.updateWorldMatrix(true, true);
  const found: StepPart[] = [];
  model.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const geometry = new BufferGeometry();
    for (const name of ["position", "normal", "uv"]) {
      const attribute = object.geometry.getAttribute(name);
      if (!attribute) continue;
      // Plain numbers in place of compressed ones.
      const plain = new Float32Array(attribute.count * attribute.itemSize);
      for (let i = 0; i < attribute.count; i++) {
        for (let k = 0; k < attribute.itemSize; k++) plain[i * attribute.itemSize + k] = attribute.getComponent(i, k);
      }
      geometry.setAttribute(name, new BufferAttribute(plain, attribute.itemSize));
    }
    if (object.geometry.index) geometry.setIndex(object.geometry.index.clone());
    geometry.applyMatrix4(object.matrixWorld);
    found.push({ geometry, material: object.material as Material });
  });
  return found;
}

const toLinear = (byte: number) => {
  const c = byte / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** The light a probe was baked with, as surfaces show it, read from the middle of its patch of the picture. */
function lightOf({ picture, spot }: ProbeSpot, bakedLight: Texture[]): [number, number, number] | undefined {
  const image = bakedLight[picture]?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  if (!image) return undefined;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 3;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return undefined;
  // Laid out top row first, as the pictures are drawn.
  context.drawImage(image, Math.round(spot[0] * image.width) - 1, Math.round(spot[1] * image.height) - 1, 3, 3, 0, 0, 3, 3);
  const { data } = context.getImageData(0, 0, 3, 3);
  const light: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) for (let k = 0; k < 3; k++) light[k] += (toLinear(data[i + k]) * BAKED_LIGHT_RANGE) / 9;
  return light;
}

/**
 * The escalators of one layer: copies of one step riding each escalator
 * line at the escalator's speed, their tops level, each appearing at the
 * line's start and vanishing at its end, drawn in one go for each part of
 * the step once its file has arrived; and the smooth slopes, which carry
 * whoever stands on them along the nearest line (#48). Steps take the light
 * of the probes laid along their line where the environment was baked, and
 * are lit live by the sky like the rest of a draft where it was not. Out of
 * ambient occlusion's own work, like birds, and casting no shadow (ADR 0003).
 */
export class Escalators {
  /** Everything drawn, to add to the scene once. */
  readonly group = new Group();
  readonly settings: EscalatorSettings = { ...ESCALATOR };
  /** The slopes, as walls and floors the collision mesh takes in with what moves. */
  readonly slopes: Triangle[] = [];

  private readonly lines: EscalatorLine[];
  /** For each line, the light of its probes, if it was baked. */
  private readonly light: ([number, number, number][] | undefined)[];
  private readonly layer: number;
  private readonly ride = new Ride();
  /** For each line, how far its steps have travelled, how many there are and how they are spaced, once the step has arrived. */
  private riding: { travelled: number; count: number; spacing: number }[] = [];
  /** For each line, each step's texture shift, by the step's own number. */
  private shifts: number[][] = [];
  private meshes: InstancedMesh[] = [];
  private matrices: InstancedBufferAttribute | null = null;
  private colours: InstancedBufferAttribute | null = null;
  /** Each place's texture shift, the shift of the step riding there. */
  private placeShifts: InstancedBufferAttribute | null = null;
  private readonly point = new Vector3();
  private readonly ahead = new Vector3();
  private readonly matrix = new Matrix4();
  private readonly colour = new Color();

  /** `layer` is the camera layer the steps are drawn on besides the usual one. */
  constructor(parts: EscalatorParts, bakedLight: Texture[], layer: number) {
    this.lines = parts.lines.map((points) => new EscalatorLine(points));
    this.layer = layer;
    for (let i = 0; i + 9 <= parts.slopes.length; i += 9) this.slopes.push(parts.slopes.slice(i, i + 9));
    this.light = parts.probes.map((probes) => {
      if (!probes || probes.length === 0) return undefined;
      try {
        const lights = probes.map((probe) => lightOf(probe, bakedLight));
        return lights.every((light) => light !== undefined) ? (lights as [number, number, number][]) : undefined;
      } catch (error) {
        console.warn("The light along an escalator could not be read, so its steps are lit as if unbaked.", error);
        return undefined;
      }
    });
  }

  /** The step's file has arrived: set copies of it riding every line. */
  grow(parts: StepPart[]) {
    if (parts.length === 0 || this.lines.length === 0) return;
    const low = new Vector3(Infinity, Infinity, Infinity);
    const high = new Vector3(-Infinity, -Infinity, -Infinity);
    for (const { geometry } of parts) {
      geometry.computeBoundingBox();
      low.min(geometry.boundingBox!.min);
      high.max(geometry.boundingBox!.max);
    }
    // Spaced by its own depth, front to back.
    const depth = high.z - low.z;
    this.riding = this.lines.map(({ length }) => ({ travelled: 0, ...spacingOf(length, depth) }));
    this.shifts = this.riding.map(({ count }, l) => Array.from({ length: count }, (_, step) => textureShiftOf(l, step)));
    const count = this.riding.reduce((sum, { count }) => sum + count, 0);
    this.matrices = new InstancedBufferAttribute(new Float32Array(count * 16), 16);
    this.placeShifts = new InstancedBufferAttribute(new Float32Array(count), 1);
    const lit = this.light.some((light) => light !== undefined);
    this.colours = lit ? new InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3) : null;
    // Steps move every frame, but always within reach of their lines.
    const bounds = new Sphere().setFromPoints(this.lines.flatMap(({ points }) => points));
    bounds.radius += Math.max(low.length(), high.length());
    for (const { geometry, material } of parts) {
      geometry.setAttribute(TEXTURE_SHIFT, this.placeShifts);
      const mesh = new InstancedMesh(geometry, withTextureShift(lit ? bakedLook(material) : material), count);
      mesh.instanceMatrix = this.matrices;
      if (this.colours) mesh.instanceColor = this.colours;
      mesh.boundingSphere = bounds;
      mesh.layers.enable(this.layer);
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
    this.place();
  }

  /** Move on by one frame: move the steps, and carry a viewer who stands on a slope. */
  update(seconds: number, collision: CollisionMesh, viewer: { footing: Footing; shove(to: Footing): void }) {
    for (const riding of this.riding) riding.travelled += this.settings.speed * seconds;
    this.place();
    const at = viewer.footing;
    const moved = this.ride.step(this.wayAt(at), seconds, this.settings);
    if (moved.east === 0 && moved.south === 0) return;
    viewer.shove(collision.terrain(at, at.x + moved.east, at.z + moved.south));
  }

  /** Which way the nearest line runs where the viewer stands on a slope, or null if they stand on none. */
  private wayAt(at: Footing): Vector3 | null {
    const onSlope = this.slopes.some((slope) => {
      const height = heightOn(slope, at.x, at.z);
      return height !== undefined && Math.abs(height - at.floor) < ON_SLOPE;
    });
    if (!onSlope || this.lines.length === 0) return null;
    const spot = this.point.set(at.x, at.floor, at.z);
    let nearest = { line: this.lines[0], along: 0, distance: Infinity };
    for (const line of this.lines) {
      const found = line.nearest(spot);
      if (found.distance < nearest.distance) nearest = { line, ...found };
    }
    nearest.line.at(nearest.along, this.point, this.ahead);
    return this.ahead;
  }

  /** Put every step where it rides now, lit by the probes either side of it, with its own texture shift. */
  private place() {
    if (!this.matrices || !this.placeShifts) return;
    const { point, ahead, matrix, colour } = this;
    let n = 0;
    this.lines.forEach((line, l) => {
      const { travelled, count, spacing } = this.riding[l];
      const light = this.light[l];
      for (let i = 0; i < count; i++) {
        const { along, step } = stepAt(i, travelled, count, spacing);
        this.placeShifts!.array[n] = this.shifts[l][step];
        line.at(along, point, ahead);
        matrix.makeRotationY(line.turnOf(ahead)).setPosition(point);
        matrix.toArray(this.matrices!.array, n * 16);
        if (this.colours) {
          if (light) lightAlong(light, along, line.length, colour);
          else colour.setRGB(1, 1, 1);
          colour.toArray(this.colours.array, n * 3);
        }
        n++;
      }
    });
    this.matrices.needsUpdate = true;
    this.placeShifts.needsUpdate = true;
    if (this.colours) this.colours.needsUpdate = true;
  }
}

/** The attribute that carries each place's texture shift to the shader. */
const TEXTURE_SHIFT = "textureShift";

/** The pictures of a material whose texture coordinates follow a step's shift; a light map or ambient occlusion would not. */
const SHIFTED_MAPS = ["map", "alphaMap", "bumpMap", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap"];

/**
 * A step's material that slides each copy's pictures front to back (along V)
 * by its own texture shift, through whatever transform the file gives them.
 */
function withTextureShift(material: Material): Material {
  material.onBeforeCompile = (shader) => {
    const shifts = SHIFTED_MAPS.map((map) => {
      const big = map.charAt(0).toUpperCase() + map.slice(1);
      return `#ifdef USE_${map.toUpperCase()}\n  v${big}Uv += ( ${map}Transform * vec3( 0.0, ${TEXTURE_SHIFT}, 0.0 ) ).xy;\n#endif`;
    }).join("\n");
    shader.vertexShader = shader.vertexShader
      .replace("void main() {", `attribute float ${TEXTURE_SHIFT};\nvoid main() {`)
      .replace("#include <uv_vertex>", `#include <uv_vertex>\n${shifts}`);
  };
  material.customProgramCacheKey = () => "step-texture-shift";
  return material;
}

/** A step's material as baked surfaces are drawn: its colour times the light, here each copy's own light. */
function bakedLook(material: Material): Material {
  const { name, color, map, side } = material as MeshStandardMaterial;
  return new MeshBasicMaterial({ name, color, map, side });
}
