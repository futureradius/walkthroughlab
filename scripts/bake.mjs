// Bakes the light a sky casts on an environment into one picture, by driving
// Blender in the background. Run `npm run optimize` first, then
// `npm run bake`, or `npm run bake -- <environment> <sky>` when
// public/models/ or public/skies/ hold more than one.
import { spawn, spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readdir, readFile, rm, stat } from "node:fs/promises";
import { join as joinPath, resolve } from "node:path";
import sharp from "sharp";
import { bakedLightOf } from "./baked-light.mjs";
import { FloatType } from "three";
import { EXRLoader } from "three/examples/jsm/loaders/EXRLoader.js";

const MODELS = "public/models";
const SKIES = "public/skies";
/**
 * Blender's raw output, kept out of git with the other source files.
 * `npm run optimize` leaves each environment here too, before compressing
 * its geometry, which Blender cannot read.
 */
const WORK = "models-source/baked";
/** Width and height of the baked light picture, in pixels. */
const SIZE = 2048;
/** Must match SKY_EXPOSURE in optimize-environments.mjs. */
const SKY_EXPOSURE = 1;
/**
 * Brightest light the picture can hold; anything brighter is clipped. The
 * walkthrough multiplies by the same number, BAKED_LIGHT_RANGE in
 * environment.ts.
 */
const LIGHT_RANGE = 4;
/**
 * WebP, written straight from Blender's lossless output: half the size of the
 * JPEG it replaced, with no banding to be seen in shadow gradients (#23).
 */
const PICTURE_QUALITY = 85;

function findBlender() {
  if (process.env.BLENDER) return process.env.BLENDER;
  const home = "C:/Program Files/Blender Foundation";
  if (existsSync(home)) {
    const versions = spawnSync("cmd", ["/c", "dir", "/b", home.replaceAll("/", "\\")], {
      encoding: "utf8",
    }).stdout.split(/\r?\n/).filter(Boolean).sort();
    const newest = versions.at(-1);
    if (newest) return joinPath(home, newest, "blender.exe");
  }
  return "blender";
}

/** The one file with this extension in a folder, or the one that was named. */
async function pick(folder, extension, name) {
  // The small skies that arrive first are not for baking.
  const files = (await readdir(folder)).filter(
    (file) => file.endsWith(extension) && !file.endsWith(`-small${extension}`),
  );
  if (name) return `${name.replace(extension, "")}${extension}`;
  if (files.length === 1) return files[0];
  throw new Error(
    `${folder}/ holds ${files.length} ${extension} files; name one: npm run bake -- <environment> <sky>`,
  );
}

const toScreen = (linear) =>
  linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055;

/** Blender's raw light becomes an ordinary picture viewers download. */
async function writeLightPicture(from, to) {
  const raw = await readFile(from);
  const { data, width, height } = new EXRLoader()
    .setDataType(FloatType)
    .parse(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const channels = data.length / (width * height);
  const bytes = new Uint8Array(width * height * 3);
  let clipped = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Rows arrive bottom first.
      const source = ((height - 1 - y) * width + x) * channels;
      const target = (y * width + x) * 3;
      for (let c = 0; c < 3; c++) {
        const light = data[source + c] / LIGHT_RANGE;
        if (light > 1) clipped++;
        bytes[target + c] = Math.round(255 * toScreen(Math.max(0, Math.min(1, light))));
      }
    }
  }
  await sharp(bytes, { raw: { width, height, channels: 3 } })
    .webp({ quality: PICTURE_QUALITY })
    .toFile(to);
  return (100 * clipped) / (width * height * 3);
}

const [environmentName, skyName] = process.argv.slice(2);
const environment = await pick(MODELS, ".glb", environmentName);
const sky = await pick(SKIES, ".hdr", skyName);
// One raw picture from Blender, and one light picture, for each of the
// baked light pictures `npm run optimize` laid the surfaces out in (#27).
const raw = joinPath(WORK, environment.replace(".glb", "-{}.exr"));
const lightPicture = (number) => joinPath(MODELS, environment.replace(".glb", `-light-${number}.webp`));
await mkdir(WORK, { recursive: true });
if (!existsSync(joinPath(WORK, environment))) {
  throw new Error(`${WORK}/${environment} is missing; run npm run optimize first.`);
}

// How thoroughly, from the config file's Baked light section.
const { samples, bounces } = await bakedLightOf(joinPath(MODELS, environment.replace(".glb", "-config.md")));
console.log(`bake: ${samples} samples a pixel, light bouncing up to ${bounces} times off matt surfaces`);

const started = Date.now();
const blender = spawn(
  findBlender(),
  [
    "--background",
    "--factory-startup",
    "--python",
    "scripts/bake.py",
    "--",
    resolve(WORK, environment),
    resolve(SKIES, sky),
    resolve(raw),
    String(SIZE),
    String(samples),
    String(SKY_EXPOSURE),
    String(bounces),
  ],
  { stdio: ["ignore", "pipe", "inherit"] },
);
// Stopping the bake stops Blender too; a hard stop that skips this leaves it
// running, so say which process it is.
const stopBlender = () => blender.kill();
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.once(signal, () => (stopBlender(), process.exit(1)));
console.log(`bake: Blender is process ${blender.pid}; if the bake is stopped some other way, end that process too`);
// Blender narrates every step; show what the bake script says as it says it,
// and keep the last lines for when it fails.
const last = [];
createInterface({ input: blender.stdout }).on("line", (line) => {
  if (line.startsWith("bake:")) console.log(line);
  last.push(line);
  if (last.length > 30) last.shift();
});
const status = await new Promise((done, failed) => {
  blender.on("error", failed);
  blender.on("close", done);
});
if (status !== 0 || !existsSync(raw.replace("{}", "0"))) {
  console.error(last.join("\n"));
  throw new Error("Blender did not finish the bake.");
}

// Pictures left from an earlier bake with more of them would be downloaded for nothing.
const stem = environment.replace(".glb", "-light");
for (const old of await readdir(MODELS)) if (old.startsWith(stem)) await rm(joinPath(MODELS, old));
let bytes = 0;
let clipped = 0;
let number = 0;
for (; existsSync(raw.replace("{}", String(number))); number++) {
  clipped = Math.max(clipped, await writeLightPicture(raw.replace("{}", String(number)), lightPicture(number)));
  bytes += (await stat(lightPicture(number))).size;
  await rm(raw.replace("{}", String(number)));
}
// Which layout these pictures fit, so a later optimize can tell when they no longer do.
const layout = joinPath(WORK, environment.replace(".glb", ".layout"));
if (existsSync(layout)) await copyFile(layout, joinPath(WORK, environment.replace(".glb", ".baked")));
const minutes = ((Date.now() - started) / 60000).toFixed(1);
console.log(
  `${environment} under ${sky}: ${number} light pictures, ${(bytes / 1024 / 1024).toFixed(2)} MB, baked in ${minutes} min`,
);
if (clipped > 0.5) {
  console.log(`${clipped.toFixed(1)}% of the light was brighter than the pictures can hold and was clipped.`);
}
