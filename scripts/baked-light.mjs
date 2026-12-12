// How finely and how thoroughly an environment's light is baked: the
// `## Baked light` section of its config file, read by `npm run optimize`
// (detail) and `npm run bake` (samples, bounces).
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { applyConfig, fixed, number, readConfig, section } from "../src/settings.ts";

/** The usual values, for a config file that sets none. */
export const BAKED_LIGHT = { detail: 5, samples: 256, bounces: 4 };

const BAKED_LIGHT_DESCRIBED = {
  detail: number({
    label: "Detail",
    about:
      "Centimetres each pixel of baked light covers; a surface over 200 m² gets pixels twice as large. Half the size is four times the pixels, and about four times the bake.",
    min: 1,
    max: 100,
    step: 1,
    show: fixed(0, " cm"),
  }),
  samples: number({
    label: "Samples",
    about: "Light paths traced for each pixel. Fewer bake faster and look grainier, most in dim places.",
    min: 16,
    max: 4096,
    step: 1,
    show: fixed(0),
  }),
  bounces: number({
    label: "Bounces",
    about: "How often light may bounce off matt surfaces. More reach deeper into rooms the sky barely lights, and bake slower.",
    min: 0,
    max: 32,
    step: 1,
    show: fixed(0),
  }),
};

/**
 * The baked light settings of the environment whose config file lies at
 * `configFile`: the usual values where it sets none, or one it cannot use,
 * which is reported.
 */
export async function bakedLightOf(configFile, report = console.warn) {
  const config = existsSync(configFile) ? readConfig(await readFile(configFile, "utf8")) : {};
  const baked = section("Baked light", { ...BAKED_LIGHT }, BAKED_LIGHT_DESCRIBED, true);
  const refused = applyConfig(baked, config["baked light"]);
  if (refused.length > 0) report(`${configFile}: the Baked light section could not use ${refused.join("; ")}, so those keep their usual values.`);
  return baked.settings;
}
