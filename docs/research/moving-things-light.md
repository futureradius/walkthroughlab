# How moving things are lit under ground, from what the bake can store

Researched 2026-12-12 for issue #47 on the station map (#43). Nothing was changed in the walkthrough and nothing was measured on a phone. Sources are pinned so the line numbers stay valid:

- This repo at commit `7e9fe37`, written as `path:line`.
- three.js citations are to the installed package, `node_modules/three` version 0.186.1, relative to that folder.
- The Blender manual, read from its source on `projects.blender.org` (`manual/render/eevee/light_probes/volume.rst` and `manual/render/cycles/baking.rst`, branch `main`, fetched on the research date). The manual's own website refused automated reading.

How to read the claims:

- A statement followed by a path or link was **verified** in that source.
- **(computed)** means I worked the number out from figures given here.
- **(judgement)** means it is my inference. Everything about speed on a phone, and about how good something will look, is judgement until measured on the Redmi Note 8.

## 1. Short answer

- **Extend the light probe you already have into a line of probes along each route.** Props bake one small up-facing square above each crown and read its light in the walkthrough. A train has its track line, a car its road line, an escalator its own line: `npm run optimize` can lay a probe every couple of metres along each line, the bake paints them for almost nothing, and a moving thing looks up the probe nearest where it is now. No new technique, no new file format, and the author draws nothing extra. **(judgement)**
- **It handles the platform-to-tunnel case if the lookup is per vertex, by distance along the route**, not one value per train. A train is long: one value per section, or per train, would light the whole of a section by where its middle is.
- **Turn the sky off for a moving thing that takes probe light.** The probe's light already contains the sky (and the lamps) as the bake computed it; adding the live sky on top would light a tunnel from the open air. That is what the crowns already do (`src/props.ts:150-156`).
- **The train's own interior lamps are a separate matter.** Probes along the track show how bright the station is, not the lamps inside the train, because the train stays out of the bake (ADR 0003). The cheapest honest answer is to bake the train once on its own, lamps on, as part of its file, so its inside carries its own light with it, as a door does (ADR 0003, amended 2026-10-24). **(judgement)**
- **three.js now ships a real probe grid (`LightProbeGrid`), but it does not fit.** It is an add-on that works out its own light by drawing the scene in the browser, has no way to load light worked out in Blender, and costs seven 3D-picture lookups on every pixel of everything it lights (section 4).
- **Draft light does not change the answer.** Without a bake there are no probes, and today's code already falls back to full light (`src/props.ts:150-156`), which is what draft light shows on the architecture too (section 7).

## 2. How the probe works today

What `npm run optimize`, `npm run bake` and the walkthrough do for a tree:

1. **Optimize puts a small square above the crown.** `probeAt` (`scripts/optimize-environments.mjs:932-947`) makes a 0.4 m square facing up (`PROBE_SIZE`, line 64), 0.2 m above the top of the crown (`PROBE_ABOVE`, line 66), marked `walkthrough: "probe"`. It is laid out in the baked light picture like any other surface, at 0.03 m a pixel (`PIXEL`, line 1082), so one probe is about 13 by 13 pixels **(computed)**.
2. **The bake treats it as a surface that takes light but gives none.** `scripts/bake.py:174-184` makes a probe cast no shadow and invisible to light bouncing, so it measures the light at its spot without changing it. The bake then writes diffuse light, direct and indirect (`bake.py:236-241`).
3. **Optimize notes where the probe lies.** `noteProps` (`optimize-environments.mjs:1015-1030`) averages the probe's picture coordinates into one spot and notes which picture it is in.
4. **The probe itself is thrown away.** The shipped file does not contain it (`optimize-environments.mjs:1423-1427`), so the probe costs no model bytes: only its pixels in the baked light.
5. **The walkthrough reads it once per corner of a leaf.** `src/props.ts:150-156` reads the picture at that spot and multiplies by `lightRange` (4, the brightest light the picture can hold); the leaf colour is multiplied by it (`props.ts:182`), with no live sky. Grass does the same with the light at its root (`src/scatter.ts:418-420`).

What this tells us:

- **One probe holds one number: light on a surface facing up, at one spot.** It cannot say that the left of a tunnel is lit and the right is dark.
- **The probe is baked with everything else**, sky and lamps included, so it follows the sun's shadows and the station's lamps without any extra work.
- **The lookup is already cheap.** One picture fetch per corner, in the vertex shader. The picture is already downloaded.
- **Birds are lit another way.** They are lit by the live sky and cast no shadow (`src/flock.ts:430`), and they get no darkening at all, since they fly outdoors. Cars passing into shade on the street need more than birds do. **(judgement)**

## 3. The options

Each option is judged on: what it costs to bake (Cycles time), to download, and to draw; the train passing from platform into tunnel; the train's own lamps; and the work in the bake and the walkthrough. Numbers marked computed use an example station of 120 m by 24 m by 40 m, which is a guess for scale, not the real model.

### A. A line of probes along each route (recommended)

Optimize lays probes along each track line, road line and escalator line, at a fixed spacing and a little above the floor or road, in the same way it places one above a crown.

- **Bake:** each probe is 13 by 13 pixels at today's size. A 150 m track with a probe every 2 m is 75 probes, about 13,000 pixels, 0.3 % of one 2048 by 2048 picture **(computed)**. Cycles spends its time per pixel painted (`bake.py` bakes into the picture, `scripts/bake.mjs:22-24` sets 256 samples a pixel), so the added time is about that share of one picture's bake. The stress copy baked in 21.7 minutes (`docs/plan.md:254`). Probes could be made smaller than 0.4 m to cost even less. **(judgement)**
- **Download:** nothing new if the picture is read as today. If the walkthrough is given a table instead (see below), it is a few kilobytes: 75 probes of 3 colours is about 450 numbers **(computed)**.
- **Draw:** one or two picture fetches per vertex, which is today's cost for grass and crowns, or a lookup in a small table. No cost per pixel. **(judgement)**
- **Platform to tunnel:** good if every vertex looks up the light at its own place along the route. A section knows how far along the route it is, and a vertex knows how far along the section it is, so the shader can compute the distance, look up the two probes either side and blend them. A carriage with only four corners per side would blend linearly across 20 m, which is soft but right in kind; the train file should have a few cross-cuts along its length for this. **(judgement)**
- **The train's own lamps:** not covered, see section 5.
- **Work in the bake:** almost none. A new kind of probe line in `placeProps`'s neighbour, and `bake.py` already knows how to treat a probe (the same `walkthrough: "probe"` mark).
- **Work in the walkthrough:** a route-light lookup shared by train, escalator steps and cars, with the live sky left out where it applies.

The second step, if a train's flanks look wrong: **six probes at each spot, one facing each of up, down, left, right, forward and back**, which is what game engines call an ambient cube (a standard technique, **not** something I verified in a primary source here). A surface blends the six by which way it faces. It costs six times the pixels (about 2 % of one picture in the example, **computed**) and shows which side of a tunnel has the lamps. Start with the up-facing one only: it is what the crowns use, and the author can see in the first walkthrough whether the flanks need more.

**Where the numbers come from (small choice inside A).** Either (a) leave each probe's light in the baked picture, and give each copy a spot to look up (what crowns do), or (b) have `scripts/bake.mjs`, which already reads the raw light as it writes the WebP (`bake.mjs:83`), also write the probes' values to a tiny file. (a) needs no new file but one thing that moves along a route needs two spots (the probes either side) per vertex and a spot table; (b) needs a new small file and one more step, but makes the lookup a few numbers instead of picture fetches and makes blending between probes trivial. For a thing that travels, I would choose (b). **(judgement)**

### B. three.js `LightProbeGrid` (a 3D grid of spherical harmonics)

Check of what current three.js ships (0.186.1):

- **It exists, as an add-on**: `examples/jsm/lighting/LightProbeGridWebGL.js` for the WebGL renderer (the walkthrough uses `WebGLRenderer`, `src/main.ts:46`) and `LightProbeGrid.js` for WebGPU. Its own description: "A 3D grid of L2 Spherical Harmonic irradiance probes that provides position-dependent diffuse global illumination." (`LightProbeGridWebGL.js:64`). That is nine colours per probe, which say how bright the light is from every direction, not only from above.
- **It bakes by drawing the scene**: "Baking is fully GPU-resident: cubemap rendering, SH projection, and texture packing all happen on the GPU" (`LightProbeGridWebGL.js:81-82`), with cube pictures 8 pixels a side by default and "one bounce per extra pass" (`bake`, lines 187-210). It lights the scene with three.js lights. The walkthrough has none: its light is baked. So, as it stands, it would not see the station's baked lamps or Cycles' bounces. **(judgement)**
- **I found no way to save or load it.** The file has no `toJSON`, `fromJSON` or data setter (searched the file). Its atlas is a render target's texture (`_ensureTextures`, lines 511-532). The renderer only reads `volume.texture`, `boundingBox` and `resolution` (`WebGLRenderer.js:2780-2788`), so an author-written 3D texture in the same layout might be accepted, but that is not a documented use. **(judgement)**
- **Seven lookups on every pixel**: `getLightProbeGridIrradiance` (`src/renderers/shaders/ShaderChunk/lightprobes_pars_fragment.glsl.js:20-70`) reads seven pieces of a 3D picture for each pixel, then works out nine terms. It applies to the lit materials only (standard, physical, Phong, Lambert): the baked surfaces use `MeshBasicMaterial` (`src/environment.ts:240`) and would not use it. **(judgement)** on how heavy that is on a phone.
- **Which grid an object uses is picked by where its middle is.** With several grids, `findLightProbeGrid` (`WebGLRenderer.js:2346-2362`) checks whether the object's origin lies in each grid's box. Within one grid, each pixel is lit by where it is.
- **Size (computed)**: its atlas is 32-bit decimals, 4 numbers a texel, and `7 * (nz + 2)` slices (`lightprobes_pars_fragment.glsl.js:9-10`, `LightProbeGridWebGL.js:519-531`). For the example station at 2 m spacing, 61 by 13 by 21 probes, that is 61 x 13 x 161 = 127,673 texels, about 2 MB as it is held; at 4 m spacing, 31 by 7 by 11, about 0.3 MB. Held as half-size decimals, half that. For comparison, a baked light picture of the test environment is 250 KB as WebP (`public/models/test-environment-light-0.webp`).
- **Platform to tunnel**: good, since every pixel looks up its own position and normal.
- **The train's own lamps**: no.
- **Cycles time**: would need Cycles to compute the grid (cubemaps or panoramic renders from each of 127,000 points, which is hours to days, **judgement**), then an in-house conversion to three.js's layout; Blender's own grid (below) cannot be taken out.

Verdict: the closest to what a graphics programmer would reach for, and the heaviest. Not worth it for what a line of probes already does.

### C. `LightProbe`, three.js's single scene-wide probe

- A `LightProbe` holds one set of nine colours (`src/lights/LightProbe.js:8-21`) and lights **every** lit material in the scene by it (`lights_fragment_begin.glsl.js:228-232`). The baked surfaces are `MeshBasicMaterial` and would not change.
- **Fits one small moving thing** (a car, a single escalator step), by copying the nearest probe's colours into it every frame. A train spanning platform and tunnel would be lit by one value. **(judgement)**
- **Sky:** a `MeshStandardMaterial` with no `envMap` of its own also takes `scene.environment`, at `scene.environmentIntensity` for the whole scene (`WebGLRenderer.js:2735-2738`). That intensity is not per object. To drop the sky from some objects, those objects need their own `envMap`, with its own `envMapIntensity` (`webgl/WebGLMaterials.js:58`). So three.js's built-in route to "this thing is lit by something other than the sky" needs this workaround for each thing. **(judgement)**
- It is the standard three.js answer, but it is for the few things where one value will do.

### D. Read the baked light under the object

This is what grass does (`scatter.ts`, light at the root of each blade). For a car on the street: a car's route lies on a road, whose baked light already holds the shade of buildings, so the walkthrough could read the road's light under the car. To do it, optimize must know which picture spot lies under each point of the road line, which is exactly what probe A's lookup is, with the difference that a floor is lit by what is above it and a probe above the road is lit the same way and cannot be hidden by the car itself. A is this idea made regular. **(judgement)**

- **Under ground**, the floor of a platform is lit with the train out of the bake (so no train shadow on it), and a train rides on rails with a bed between them, whose baked light is dim in shadow of the rails; a probe 0.5 m above the track avoids that. **(judgement)**

### E. A fixed darkness per place, drawn by the author

Mark a volume or a stretch of a route as "underground, this dark", and multiply the moving thing by it. Cheapest to bake (nothing), download (a number) and draw. Handles the tunnel as a fade only if the author draws the fade. Also loses the lamps and the sun on the street. Useful as the draft-light answer (section 7), not as the finished one.

### F. Blender's own light probe volumes

Eevee has them, but the manual says the data "is stored inside the object data-block and can be moved, animated and linked between blender files" (`eevee/light_probes/volume.rst`). It says nothing about exporting it, and Cycles' bake types have no probe volume (`cycles/baking.rst`: Combined, Ambient Occlusion, Shadow, Position, Normal, UV, Roughness, Emit, Diffuse, Glossy, Transmission, Environment). The bake in this repo runs on Cycles (`bake.py:26`). Dead end, and not needed given A.

### G. Baking the light of every state, or live lights

Ruled out by ADR 0003 (download and bake time multiply). A live light on a moving train (a point light that follows it) would light platform and tunnel walls, but the baked surfaces are `MeshBasicMaterial`, which three.js's lights do not touch, so it would light nothing of the station anyway. **(judgement)**

## 4. Side by side

| | Bake time | Download | Draw on a phone | Platform to tunnel | Own lamps |
|---|---|---|---|---|---|
| A. Probes along each route | Under 1 % of a picture (computed) | None, or a few KB | One or two fetches a vertex | Good, if a lookup per vertex | Not alone |
| A with six probes a spot | About 2 % of a picture (computed) | Same | Same, a little more maths | Better on flanks | Not alone |
| B. LightProbeGrid | Hours or more, and a converter | 0.3 to 2 MB (computed) | Seven 3D fetches a pixel | Good | No |
| C. Single LightProbe | One probe per route spot, as A | As A | A few numbers per frame | One value per thing | No |
| D. Light under the object | Same as A | None | One fetch a vertex | Fine | No |
| E. Author's fixed darkness | None | Bytes | Nothing | Only as the author draws it | No |

## 5. The train's own lamps

ADR 0003 leaves the train out of baked light, so the bake neither lights the platform from the train's lamps nor lights the train's inside from them. The Consequences section says the same of shadow (large traffic such as a metro wagon shows it most).

- **Its inside**: bake the train once on its own, in Blender, lamps on and no sky, into a baked light picture that travels with it, as ADR 0003's amendment gives doors and swaying trunks their baked light. The inside seats and walls then carry their lamp light wherever the train goes. The lamps already glow where they are (`withGlow`, `src/environment.ts:257`). Its outside (the body) takes the route probe. **(judgement)** This asks the Blender session making the train (#46) for a second set of picture coordinates and a baked-light pass on the train's own file, which `bake.py` already does for any file it is given.
- **Its light on the platform and tunnel**: lost, as ADR 0003 accepts. A cheap fake is a lit patch on the floor beside the train that comes and goes with it, but it is not recommended before someone misses it. **(judgement)**
- **Windows and doors** let platform light in: a train standing at the platform has an outside lit like the platform and an inside lit like itself, which the above gives. A viewer who boards moves from probe light to the train's own light at the door, a step the viewer may notice. **(judgement)**

## 6. Escalators and cars

- **Escalator steps** are copies drawn along a short route, the same lookup as a train, with each step's place along the slope changing every frame, so the lookup is by distance each frame, not once. Steps are small, so one value per step is enough; the escalator can use a plain table of the probes along its slope. The viewer riding it sees the light change from the lower hall to the upper hall.
- **Cars** on the street take the road line's probes. A road in the sun and then in a building's shadow has a baked change in the picture, so the probes see it. A car's bright paint and shiny body reflect the sky live today; where probes apply, the reflection of the sky should be dimmed by the same light so a car in shade does not still mirror a sunny sky. **(judgement)**
- **Sky reflection under ground** matters for the glossy train body too: dimming the sky's reflection by the probe's brightness (one number) is cheap. **(judgement)**

## 7. Does draft light change the answer?

Draft light is plain live light from the sky and the sun's direction, without shadows, shown when an environment has not been baked (`GLOSSARY.md`; #44 is still open, so it is not built yet).

- **Today unbaked things already fall back to full light.** The crowns use `vLight = vec3(1.0)` when there is no baked light (`src/props.ts:150-156`), and surfaces without baked light keep their material, lit by the sky alone (#44's own description of `prepareSurfaces`).
- **So an unbaked moving thing is lit the same as unbaked architecture**, which is consistent: under ground everything is wrongly bright together. Nothing needs sampling, so the probe line need not exist until the first bake.
- **One thing to keep in step**: if draft light adds a sun direction and a fill to the architecture, moving things must take the same draft light, or a train will look lit by one sun and the platform by another. If draft light is done as ordinary three.js lights in the scene, a moving thing built from a lit material (`MeshStandardMaterial`) receives them without change, while the baked path keeps using the probe. That is the same two-path split `props.ts` already makes with its `BAKED` define (`props.ts:298`).
- **If an author wants an unbaked station to read as dark under ground**, option E (a fixed darkness per place) is the cheap draft-only tool. I would not build it unless the unbaked walk misleads someone. **(judgement)**

## 8. What to do, in order

1. **Reuse the probe for what moves along a route.** In optimize, lay probes along each track line, road line and escalator line (spacing a setting, 2 m to start), note their spots as it does for crowns, and keep their pixels small.
2. **Bake step**: write each route's probe values to a small file beside the pictures (the choice in A).
3. **Walkthrough**: one shared lookup, by distance along the route, used by trains, escalator steps and cars, replacing the live sky for those things where there is baked light and falling back to full light where there is none.
4. **Train file** (#46): ask for cross-cuts along each section and for its interior to be baked on its own, with the lamps on.
5. **Later, only if the flanks look wrong**: six probes at each spot.

## 9. What I did not do

- No test of any option, and no time on a phone.
- I did not read three.js's separate documentation page for `LightProbeGrid`, only its source; I did not try to feed it data.
- Cycles panoramic rendering from many points, as a way to fill a `LightProbeGrid`, is from general knowledge, not a source read here.
- The ambient cube is a standard game technique that I named from general knowledge, not a source read here.
- The example station size is invented for scale.
