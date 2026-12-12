// List an environment's floors from its collision mesh, each with a point
// standing on it, for ?at=x,z,bearing,height when screenshotting a spot
// below or above the street:
//
//   npm run floors -- public/models/station.glb
//
// x and z are the model's own, as ?at takes them. A floor is every level
// triangle at one height, so two platforms at the same height are one floor:
// the point is the middle of its largest triangle, which is always on it.
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";

const file = process.argv[2];
if (!file) {
  console.error("npm run floors -- <environment.glb>");
  process.exit(1);
}
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const document = await io.read(file);

const inCollisionMesh = (node) => {
  for (let at = node; at; at = at.getParentNode()) if (at.getExtras()?.walkthrough === "collision mesh") return true;
  return false;
};

const floors = new Map();
for (const node of document.getRoot().listNodes()) {
  if (!node.getMesh() || !inCollisionMesh(node)) continue;
  const m = node.getWorldMatrix();
  for (const primitive of node.getMesh().listPrimitives()) {
    const position = primitive.getAttribute("POSITION");
    const indices = primitive.getIndices();
    const corner = (i) => {
      const [x, y, z] = position.getElement(i, []);
      return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
    };
    const count = indices ? indices.getCount() : position.getCount();
    for (let t = 0; t < count; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => corner(indices ? indices.getScalar(t + k) : t + k));
      if (Math.abs(a[1] - b[1]) > 0.01 || Math.abs(a[1] - c[1]) > 0.01) continue;
      const height = a[1].toFixed(2);
      const area = Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])) / 2;
      const floor = floors.get(height) ?? { area: 0, largest: 0, x: 0, z: 0 };
      floor.area += area;
      if (area > floor.largest) {
        floor.largest = area;
        floor.x = (a[0] + b[0] + c[0]) / 3;
        floor.z = (a[2] + b[2] + c[2]) / 3;
      }
      floors.set(height, floor);
    }
  }
}

for (const [height, floor] of [...floors].sort((p, q) => p[0] - q[0])) {
  if (floor.area < 2) continue;
  console.log(`height ${height}  ${floor.area.toFixed(0)} m²  ?at=${floor.x.toFixed(1)},${floor.z.toFixed(1)},0,${height}`);
}
