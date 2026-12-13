// Writes a placeholder escalator step into models-source/escalator/, to build
// and try escalators with before the author's own from Blender exists (#48):
// a grey tread 1 m wide and 0.4 m deep, its riser hanging 0.2 m below the
// front edge, and yellow lines along the front and the sides of the tread.
// Its origin is the middle of the front edge of its top, the point that
// rides the escalator line, and its front faces +z, what Blender's Front view
// looks at. Run with `node scripts/placeholder-step.mjs <name>` for a layer
// `escalator-<name>` (`main` if left out), then `npm run optimize`.
import { mkdir } from "node:fs/promises";
import { Document, NodeIO } from "@gltf-transform/core";

const OUT = "models-source/escalator";
const name = process.argv[2] ?? "main";
const [WIDTH, DEPTH, RISE, TREAD] = [1, 0.4, 0.2, 0.03];
/** How wide the yellow lines are, and how far they stand proud of the tread so they never flicker against it. */
const [LINE, PROUD] = [0.04, 0.001];

/** Triangles as they are built. */
const part = () => ({ positions: [], normals: [], indices: [] });

/** A flat-shaded quad from four corners in order round it, facing the way they turn. */
function quad(into, corners) {
  const [a, b, c] = corners;
  const u = b.map((v, k) => v - a[k]);
  const w = c.map((v, k) => v - a[k]);
  const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  const length = Math.hypot(...n) || 1;
  const first = into.positions.length / 3;
  for (const corner of corners) {
    into.positions.push(...corner);
    into.normals.push(...n.map((v) => v / length));
  }
  into.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
}

/** A box from its lowest to its highest corner, every face facing out. */
function box(into, [x0, y0, z0], [x1, y1, z1]) {
  quad(into, [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]]);
  quad(into, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]);
  quad(into, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]);
  quad(into, [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]);
  quad(into, [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]);
  quad(into, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]);
}

const half = WIDTH / 2;
const metal = part();
// The tread, its top at the origin's height, running back from the front edge.
box(metal, [-half, -TREAD, -DEPTH], [half, 0, 0]);
// The riser, hanging from the front edge down to the step below on the slope.
box(metal, [-half, -RISE, -0.01], [half, -TREAD, 0]);
const yellow = part();
box(yellow, [-half, -TREAD, -LINE], [half, PROUD, 0]);
box(yellow, [-half, -TREAD, -DEPTH], [-half + LINE, PROUD, -LINE]);
box(yellow, [half - LINE, -TREAD, -DEPTH], [half, PROUD, -LINE]);

const document = new Document();
const buffer = document.createBuffer();
const scene = document.createScene();
const accessor = (type, array) => document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
for (const [label, built, colour] of [
  ["tread", metal, [0.32, 0.33, 0.34]],
  ["lines", yellow, [0.8, 0.55, 0.02]],
]) {
  const material = document.createMaterial(label).setBaseColorFactor([...colour, 1]).setRoughnessFactor(0.6).setMetallicFactor(0);
  const primitive = document
    .createPrimitive()
    .setAttribute("POSITION", accessor("VEC3", new Float32Array(built.positions)))
    .setAttribute("NORMAL", accessor("VEC3", new Float32Array(built.normals)))
    .setIndices(accessor("SCALAR", new Uint32Array(built.indices)))
    .setMaterial(material);
  scene.addChild(document.createNode(label).setMesh(document.createMesh(label).addPrimitive(primitive)));
}
await mkdir(OUT, { recursive: true });
await new NodeIO().write(`${OUT}/${name}.glb`, document);
console.log(`${OUT}/${name}.glb: a placeholder step, ${WIDTH} m wide and ${DEPTH} m deep`);
