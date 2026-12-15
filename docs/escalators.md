# Drawing an escalator

An **escalator** is drawn in Rhino as a line its steps ride, with one step
made in Blender and copied along it; a smooth slope the author models carries
the viewer (see **Escalator** and **Escalator line** in `GLOSSARY.md`,
decided in #48, built in #59). This is how to draw one and make its step.

## In Rhino

- A layer `escalator-<name>` inside `Walkthrough`, such as `escalator-main`,
  holds the escalators that share one step, `models-source/escalator/<name>.glb`.
  Escalators of the same width can all go on one layer.
- **One escalator line per escalator**: a polyline along the steps' front
  edges, through the middle of their width: the flat run at the bottom, the
  slope, the flat run at the top.
- **Draw it the way the steps move**, from where a step appears to where it
  vanishes, as the start spot's and the doors' lines are drawn. Flipping the
  line (`Dir`, `Flip`) turns an escalator going up into one going down.
- **Dip both ends just under the floor**, beneath the comb plate, so a step
  appears and vanishes out of sight. There is no return run underneath.
- **Leave the floor open where the steps run flat**: their tops are level with
  the landing, so a floor drawn over them flickers against them.
- **The slope the viewer stands on** goes on `escalator-<name> › collision mesh`:
  one smooth surface per escalator, with no steps in it, from comb plate to
  comb plate and as wide as the steps. Standing on it carries the viewer along
  the nearest escalator line. The landings stay in `Walkthrough › collision mesh`,
  and so do the balustrades' walls, which keep the viewer from stepping off
  sideways.
- Balustrades, handrails, comb plates and side walls are ordinary geometry,
  baked with the environment. Only the steps move.

## The step in Blender

- Export it as glTF binary (`.glb`) to `models-source/escalator/<name>.glb`.
  `npm run optimize` compresses it into the walkthrough's files.
- Work in metres, at real size: 1 m wide for the station's escalators.
- **The origin is the middle of the front edge of its top surface**: the
  point that rides the line.
- **Its front is what Blender's Front view (numpad 1) looks at**: the side
  facing −Y in Blender. The front edge is the one that faces down the
  escalator, with the riser hanging below it; the tread runs back from it
  along +Y. The walkthrough turns every step so its front faces down the
  escalator, whichever way it moves, so steps lie flat at the ends and form
  stairs on the slope, their tops always level.
- **The spacing between steps is the step's own depth**, front to back as
  modelled (about 0.4 m), stretched or squeezed by a few millimetres so a whole
  number of steps fits the line.
- **Each step slides its texture front to back (along V) by its own random
  amount**, which rides with it, so neighbouring steps do not all show the
  same scuffs. Make the texture tile front to back, with its grooves running
  front to back, so they line up from step to step whatever the shift.
- No collision mesh: the slope in Rhino carries the viewer.
- Until the real step exists, `node scripts/placeholder-step.mjs <name>`
  writes a grey one with yellow lines.

`npm run optimize` warns when the origin is more than 2 cm from the middle of
the top front edge, when the step is shallower than 0.25 m or deeper than
0.6 m front to back (usually a step turned the wrong way, or not at real
size), when a layer has no line or no slopes, and when its step file is
missing.

## Speed and light

- The config file's `## escalator-<name>` sets `speed`, how fast the steps
  move along the line (0.5 m/s), and `easing`, how long stepping on takes to
  reach that speed and stepping off to lose it (0.4 s), which drifts the viewer
  about 10 cm onto the landing. Both are in the `?config` panel too. The
  viewer's own walking adds to the escalator's speed; standing still on it,
  they hear no footsteps and their eyes do not bob.
- Baked, the steps take their light from a line of light probes that
  `npm run optimize` lays along each escalator line, at most 2 m apart and
  0.5 m above it (#47). A draft has no probes, so the steps are lit by the
  sky alone, like the rest of it.
