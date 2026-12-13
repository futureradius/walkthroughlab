# walkthroughlab
Walk through an architectural space in the browser: https://futureradius.github.io/walkthroughlab/

## Preparing an environment

1. In Rhino, mark what the walkthrough needs to know with layers inside one top layer named `Walkthrough` (ADR 0004; the full convention is in issue #12). At the least: the collision mesh on `Walkthrough › collision mesh`, and one flat line on `Walkthrough › start` from where the viewer stands towards where they look. Keep those layers switched on, and export everything with "Export Layers" ticked as one `.glb` into `models-source/`.
2. Put the sky, an equirectangular `.exr` panorama, into `models-source/` as well.
3. Run `npm run optimize` (or `npm run optimize -- <environment>` when `models-source/` holds more than one Rhino export). It reads the marks and lists what is wrong with them, shrinks the textures and writes the file viewers download to `public/models/`, with each texture's sharp picture in `<environment>-textures/` beside it, which arrives after the viewer can move, and a finer one for a texture over 512 px, which arrives after everything else. From the sky it writes a picture and a light file to `public/skies/`, each also in a small version that arrives before the viewer can move while the sharp one follows; a sky already converted and unchanged since is skipped. It ends by saying how the opening download, the whole walkthrough and all sound compare with the download budget (#14). A model without a collision mesh or a start spot is refused; other mistakes are warnings, also listed under "Warnings and errors" in the `?config` panel.

4. Run `npm run bake`. It needs [Blender](https://www.blender.org/) installed and takes a few minutes: it computes the light and shadow the sky and the lamps cast on the environment and writes them as pictures next to the environment in `public/models/`, as many 2048 px pictures as the environment needs, at the detail its config file's `## Baked light` section sets (usually 5 cm a pixel, twice that on surfaces over 200 m²), with as many samples and bounces as it sets there (usually 256 and 4) (#27). Run it again whenever the environment or its sky changes. It reports each step as Blender reaches it, and names Blender's process, which keeps running if the bake is stopped by anything but Ctrl+C.

   To walk a change minutes after making it in Rhino, skip the bake: `npm run optimize -- <environment> --draft` makes the environment a **draft**. It lays out no baked light and deletes the old light pictures, which no longer fit the changed shapes, so the environment shows draft light: the sky alone, from every side and without shadows. A plain `npm run optimize` and then `npm run bake` bring back the finished look. A plain optimize warns when the shapes have changed since the last bake, since the old light pictures would scramble the light.

`models-source/` is not committed; `public/models/` and `public/skies/` are.

### Lamps

A lamp is a surface whose material glows with a plain colour: an Emission material, or a Physically Based one with Emission. It needs no mark. The bake turns its glow into light, and the walkthrough shows it glowing (#29). Rhino's own lights don't export, and a glow from a picture arrives black; optimize reports it.

**Rhino decides the brightness.** Tune lamps by eye in Raytraced mode, and the bake matches it, as long as Rhino has no light objects and no separate sun, its skylight is the same sky at intensity 1, post effects are off, tone mapping's black and white points are 0 and 1, and the document's linear workflow stays at its usual gamma of 2.2. Raytraced raises a glow's colour to that power before it lights anything, and optimize does the same. Keep the multiplier (or intensity) at 1 or above; make a dim glow with a darker colour instead.

**Colour.** Paste these into the colour's hex field. Rhino's own kelvin swatches are not the colours of those temperatures: its "2000K" is about 3000 K, and its 5000K is pure white.

| Temperature | Hex to paste |
|---|---|
| 2700 K, warm white | `#FFAD55` |
| 3000 K | `#FFB869` |
| 3500 K | `#FFC786` |
| 4000 K, neutral white | `#FFD4A0` |

**Front only.** A lamp glows from one side only, the side its surface faces in Rhino (`Dir` shows it; `Flip` turns it), and a closed solid from its outside. In Raytraced it glows from both sides, so the bake differs there: a panel modelled as one plane in a dropped ceiling lights the room and not the closed space above. A plane that should glow both ways is two planes, back to back.

**Check against the real fixture.** `npm run optimize` lists every lamp material with each object's lumen, its nearest colour temperature, and which way flat lamps face, for example `Panel: 1 lamp, 3,600 lm, ~4000 K, faces down`. A flat lamp facing up, or "not a lamp colour", is usually a mistake. To reach a fixture's lumen, set the strength to *strength × wanted lumen ÷ listed lumen* and optimize again. As a first guess, strength = lumen ÷ (2146 × glowing area in m² × the colour's luminance: 0.52 at 2700 K, 0.57 at 3000 K, 0.65 at 3500 K, 0.72 at 4000 K). The [lamp calculator](https://futureradius.github.io/walkthroughlab/lamps.html) works this out for any area and lumen, and gives the hex to paste for any temperature from 1700 to 12,000 K.

A lamp in an elevator's car lights only the car, so its light travels with it.

## Moving through it

- The joystick walks forward and back and turns on the spot.
- Dragging anywhere else is free look: the scene follows the finger or mouse. While a drag is held, pushing the joystick sideways sidesteps instead of turning.
- A drag let go of while moving throws the view: it coasts on, slowing to a stop, and the next touch on the view catches it. A finger that rests before lifting leaves the view where it is. With the device's reduced-motion setting on, it settles almost at once.
- Running goes forward at two and a half times walking pace. On the joystick, push it forward, let it back towards the middle (or let go) and push it forward again, each quickly; a push counts as long as it goes more forward than sideways. Running lasts until the push forward slows to walking pace or the joystick is let go, and then has to be started again. Walking backward, sidestepping and turning stay at walking pace, and turning eases off further the faster the viewer goes. The pace picks up and drops back over about a third of a second.
- On a keyboard, W/S or the up/down arrows walk, A/D sidestep, and the left/right arrows turn. Holding Shift while walking forward runs.
- A view tilted up or down returns to level once the viewer sets off, unless a drag is being held.
- Two fingers on the view zoom: spreading them zooms in towards the spot between them, which stays under the fingers, and moving them together drags the view as one finger does. On a computer the mouse wheel, or pinching on a trackpad, zooms towards the pointer. Zoom goes from 1× to 2.5×, stays while the viewer stands still or holds the view, and wears off as they walk, together with the view levelling out. Zoomed in, the joystick and the arrow keys turn more slowly.

## Running it

- `npm run dev` serves the walkthrough on your network, for testing on a phone.
- Grass grows over the surfaces on a `Walkthrough › scatter-grass` layer, as copies of `models-source/scatter/grass.glb` (made into `public/models/scatter/` by `npm run optimize`). Until the author's own tuft exists, `node scripts/placeholder-grass.mjs` writes placeholders: blades (`grass.glb`), which ran faster on phones, and cards (`grass-cards.glb`), kept to compare: rename it to `grass.glb` in `models-source/scatter/` and optimize again to try it. Density, distance, thinning and spreading far away, the share of the ground's colour and sway are under `## scatter-grass` in the config file, and the wind under `## Wind`. The safety net takes away some grass, in two steps, before ambient occlusion.
- Curtains and flags sway on a `Walkthrough › sway-<name>` layer: one line per cloth along the edge it hangs from (a rod, or for flags the middle of the pole), and the cloths on a `model` layer under it. Each cloth is held by its nearest line; the edge nearest it stays still. `npm run optimize` divides cloth into triangles no longer than 10 cm so it can bend. `sway-flags` turn about their pole to point downwind; any other name hangs where modelled. How far, how rippled and how fast each name's cloths move is under `## sway-<name>` in the config file. Cloth keeps its baked light, so a new bake is needed after changing it.
- Birds fly round each closed polyline on a `Walkthrough › traffic-birds` layer, a flock to a loop, as copies of `models-source/traffic/birds.glb` (`node scripts/placeholder-birds.mjs` writes a placeholder; see `docs/traffic.md` to make one). How many, how fast, how they flap and glide are under `## traffic-birds`. Viewers who ask for reduced motion see none.
- Doors open by themselves as the viewer comes near (`## door-hinged`, `## door-sliding`). An elevator is called and sent by buttons modelled in Rhino, pressed with a tap or click exactly on them, within 2.5 m: `elevator-1 › button-call-N` beside its floor doors calls the car to stop N, and `elevator-1 › model › button-N` in the car sends it there, counting stops along its route from where it starts (`## elevator` sets its speed).
- Escalators run on a `Walkthrough › escalator-<name>` layer: one polyline per escalator along its steps' front edges, drawn the way they move, with copies of `models-source/escalator/<name>.glb` riding it, and the smooth slopes that carry the viewer on `escalator-<name> › collision mesh` (`node scripts/placeholder-step.mjs` writes a placeholder step; see `docs/escalators.md` to draw one). `## escalator-<name>` sets their speed and how gently stepping on and off eases in and out.
- Add `?at=x,z,bearing` to open at a spot on the floor plan (x and z in metres, as in the walkthrough: Rhino's x, and minus Rhino's y), looking along a compass bearing (0 north, 90 east), to test a place without walking there; a fourth number, such as `,6.5`, picks the floor nearest that height, for upper storeys.
- Add `?view=stairs` to open at the spot on a `Walkthrough › view-stairs` layer: one flat line, like the start spot's, from where the viewer stands towards where they look. A name with no layer opens at the start spot and says so under "Warnings and errors" in the `?config` panel; `?at` wins over `?view`.
- The published walkthrough opens the station. Add `?environment=test-environment` to open the test environment, the pavilion, instead. Its export is `models-source/test-environment.glb`, and `npm run optimize -- test-environment` and `npm run bake -- test-environment` write its files to `public/models/`, which git ignores, so only the laptop serves them. With more than one export in `models-source/`, `optimize` and `bake` each need the environment's name, and `bake` the sky's too, such as `npm run bake -- station kloppenheim_07_puresky_4k`.
- `npm run screenshot -- <address> <picture.png>` saves what this computer's graphics card draws at an address, once the loading cover is gone, for example `"http://localhost:4173/?fps&at=27,-4,60"` with `npm run preview` running (the stairs up to the pavilion, with `&environment=test-environment`).
- Add `?fps` to the address to show the frame rate, and what the safety net has given up to hold it, such as `· no AO · 1.5×`. The safety net turns ambient occlusion off after two seconds below 28 fps, then lowers the resolution from 2 to 1.5 to 1, and gives them back, resolution first, once the frame rate holds 50 for five seconds; a step back up that fails within ten seconds isn't tried again that visit. The `?config` panel's "Safety net" section switches it off, to measure what something really costs.
- Add `?config` for a panel that changes settings while walking, with a line under each saying what it does; its sections start folded shut. Combine it with `?fps` to see what ambient occlusion's settings cost.
- Ambient occlusion is on wherever the device can work it out. Its "Method" switches between [N8AO](https://github.com/N8python/n8ao) (`n8ao`), which is the usual one, three.js's own ambient occlusion (`gtao`), and the fast ambient occlusion from [Glamarye Fast Effects for ReShade](https://github.com/rj200/Glamarye_Fast_Effects_for_ReShade) (`glamarye`). Only the method the config file chooses is downloaded, while the environment loads; one picked in the panel is downloaded then, and frames go without ambient occlusion until it arrives. The panel shows only the settings the chosen method uses, as each method lists them in `METHODS` in `src/occlusion.ts`.
- What suits Walking, Running, Coasting and the Joystick goes into their usual values by hand, since it is the same for every environment: in `src/motion.ts`, `src/running.ts`, `src/coasting.ts` and `src/steering.ts`. Each setting's range and what it does are written beside its usual value.
- `sound-loop/` (after the address) is a test page for how looping sounds play on phones (#35). `node scripts/sound-loop-test.mjs` remakes its sounds; it needs ffmpeg.

## Config file for an environment

`public/models/station-config.md` is the station's config file, beside `station.glb`: it names the environment as viewers see it while loading, the sky it is seen under (a sky `npm run optimize` has put in `public/skies/`; left out, Golden Gate Hills), sets its ambient occlusion, zoom and sound, and how finely and thoroughly its light is baked. Change a value there by hand, or tune in the `?config` panel and paste what a section's "Copy for the config file" button copies. A value the walkthrough cannot use is reported in the browser's console.

## Information and credits

The "i" button in the top-right corner opens a panel whose text is `content/about.md`. Edit that file to name sources and licences; ordinary Markdown works, and links open in a new tab. Note a texture's, model's or sound's source and licence there as soon as it goes into an environment, while it is still known.

## Licences

- **The code** is under the [MIT licence](LICENSE): use it for anything, including commercially, as long as the copyright notice and licence text stay with it. That includes the placeholder props, grass and birds in `public/models/props/`, `scatter/` and `traffic/`, which the `scripts/placeholder-*.mjs` scripts make.
- **The station** (`station` in `public/models/`, with its textures and light pictures) is **all rights reserved**, not under the MIT licence: a design by futureradius. Earlier versions of this repository also hold the test environment, a model of the Barcelona Pavilion by a university colleague, textured by futureradius, likewise all rights reserved; please reuse neither.
- **The sky and the sounds** are other people's work under [CC0](https://creativecommons.org/publicdomain/zero/1.0/), credited in `content/about.md`.
