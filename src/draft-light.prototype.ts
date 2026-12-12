// PROTOTYPE (#44, draft light): throwaway, lives only on the branch
// prototype/draft-light. Four ways to light an environment that has no bake,
// switchable while walking with ?draft=A|B|C|D, the bar at the bottom, or the
// [ and ] keys. With ?draft the bake is ignored, as if never made.

import {
  AmbientLight,
  FloatType,
  DirectionalLight,
  HemisphereLight,
  type Light,
  type PerspectiveCamera,
  PointLight,
  type Scene,
  Vector3,
} from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";

export const drafting = new URLSearchParams(location.search).has("draft");

type Variant = { key: string; name: string; note: string; make: (sun: Vector3) => { lights: Light[]; sky: number; follows?: Light } };

const VARIANTS: Variant[] = [
  {
    key: "A",
    name: "Sky alone",
    note: "What an unbaked surface gets today: the sky's light from every side, nothing shaded.",
    make: () => ({ lights: [], sky: 1 }),
  },
  {
    key: "B",
    name: "Sun and fill",
    note: "Light from the sky's sun, no shadows, the sky dimmed to an even fill. As early games did.",
    make: (sun) => {
      const light = new DirectionalLight(0xfff4e5, 7);
      light.position.copy(sun).multiplyScalar(100);
      return { lights: [light], sky: 0.45 };
    },
  },
  {
    key: "C",
    name: "Headlamp",
    note: "A lamp at the viewer's eyes, as Rhino's shaded view lights from the camera: near walls bright, far ones dimmer.",
    make: () => {
      const lamp = new PointLight(0xffffff, 30, 0, 1);
      return { lights: [lamp, new AmbientLight(0xffffff, 0.4)], sky: 0.25, follows: lamp };
    },
  },
  {
    key: "D",
    name: "Faces by direction",
    note: "No sky: tops brightest, floors' undersides darkest, each wall direction its own fixed shade, as in a model-making photo.",
    make: () => {
      const key = new DirectionalLight(0xffffff, 4);
      key.position.set(0.5, 1, 0.8);
      const side = new DirectionalLight(0xffffff, 1.5);
      side.position.set(-1, 0.2, -0.3);
      return { lights: [new HemisphereLight(0xffffff, 0x8a8a8a, 3), key, side], sky: 0 };
    },
  },
];

/** The sky picture's brightest spot, as a direction: where the sun is. */
async function findSun(address: string): Promise<Vector3> {
  const sky = await new HDRLoader().setDataType(FloatType).loadAsync(address);
  const { data, width, height } = sky.image as { data: Float32Array; width: number; height: number };
  let best = -1;
  let at = 0;
  for (let i = 0; i < width * height; i++) {
    const v = Number(data[i * 4]) + Number(data[i * 4 + 1]) + Number(data[i * 4 + 2]);
    if (v > best) (best = v), (at = i);
  }
  const u = ((at % width) + 0.5) / width;
  const v = 1 - (Math.floor(at / width) + 0.5) / height;
  const phi = (u - 0.5) * 2 * Math.PI;
  const theta = (v - 0.5) * Math.PI;
  sky.dispose();
  return new Vector3(Math.cos(theta) * Math.cos(phi), Math.sin(theta), Math.cos(theta) * Math.sin(phi));
}

export async function draftLight(scene: Scene, camera: PerspectiveCamera) {
  if (!drafting) return;
  const sun = await findSun(`${import.meta.env.BASE_URL}skies/golden_gate_hills_8k-small.hdr`);
  console.log("draft light: sun from", sun.toArray().map((n) => n.toFixed(2)).join(", "));
  let index = Math.max(0, VARIANTS.findIndex((v) => v.key === new URLSearchParams(location.search).get("draft")?.toUpperCase()));
  let current: Light[] = [];
  let follows: Light | undefined;
  scene.onBeforeRender = () => follows?.position.copy(camera.position);

  const bar = document.createElement("div");
  bar.style.cssText =
    "position:fixed;left:50%;bottom:12px;transform:translateX(-50%);z-index:1000;background:#111;color:#fff;" +
    "font:14px system-ui,sans-serif;border-radius:999px;padding:6px 10px;display:flex;gap:10px;align-items:center;" +
    "box-shadow:0 2px 10px #0008;max-width:90vw";
  const prev = document.createElement("button");
  const next = document.createElement("button");
  const label = document.createElement("span");
  for (const b of [prev, next]) b.style.cssText = "background:#333;color:#fff;border:0;border-radius:999px;width:32px;height:32px;font-size:16px;cursor:pointer";
  prev.textContent = "◀";
  next.textContent = "▶";
  bar.append(prev, label, next);
  document.body.append(bar);

  const show = () => {
    for (const light of current) scene.remove(light), light.dispose();
    const variant = VARIANTS[index];
    const made = variant.make(sun);
    current = made.lights;
    follows = made.follows;
    // The walkthrough draws by layers, and a light only lights the layers it is on.
    for (const light of current) light.layers.enableAll(), scene.add(light);
    scene.environmentIntensity = made.sky;
    label.textContent = `${variant.key} · ${variant.name}`;
    label.title = variant.note;
    const params = new URLSearchParams(location.search);
    params.set("draft", variant.key);
    history.replaceState(null, "", `?${params.toString().replace(/=(?=&|$)/g, "")}`);
    console.log(`draft light ${variant.key} (${variant.name}): ${variant.note}`);
  };
  const step = (by: number) => {
    index = (index + by + VARIANTS.length) % VARIANTS.length;
    show();
  };
  prev.onclick = () => step(-1);
  next.onclick = () => step(1);
  // Arrow keys walk, so [ and ] switch.
  addEventListener("keydown", (event) => {
    if (event.key === "[") step(-1);
    if (event.key === "]") step(1);
  });
  show();
}
