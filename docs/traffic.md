# Traffic: birds and trains

Traffic is birds and trains so far. Birds are a **flock** of copies of one
bird flying round a loop the author draws (see **Traffic** and **Flock** in
`GLOSSARY.md`, decided in #11, #12 and #32). This is how to make the bird and
draw its loop.

## The file

- Export it as glTF binary (`.glb`) to `models-source/traffic/<name>.glb`.
  `npm run optimize` compresses it into the walkthrough's files.
- A layer `traffic-<name>` inside `Walkthrough` in the Rhino model flies it:
  `traffic-birds` flies `birds.glb`.
- Work in metres, at the size it really is. A crow is about 0.7 m across its
  wings. Keep it to a few hundred triangles: it is seen small, and many times.

## Where its middle is and which way it faces

- **The origin is its middle**, between the wings. That point follows the loop.
- **Its front is what Blender's Front view (numpad 1) looks at**: the side
  facing −Y in Blender. The beak points that way.
- **The wings lie level, spread out along X**, as in a glide. The walkthrough
  turns each wing about the bird's length, from the body outwards.

## Painting the flap

Paint how much each part flaps as vertex colour: black stands still, white
flaps the most. Keep the body and the shoulders black and lighten the wings
evenly to white at their tips. A wing painted that way bends as it beats,
rather than swinging stiffly.

**Export with Data › Mesh › Vertex Color: Active.** Blender writes vertex
colour only if a material uses it, and otherwise drops the paint without a
word.

Without paint, a part flaps more the further it is from the centre line, and
optimize says the bird arrived unpainted.

## The loop in Rhino

Draw one closed polyline per flock on the `traffic-<name>` layer, the loop
the flock flies round. It may rise and fall, and its corners may be sharp:
the walkthrough smooths them into arcs, and the flock cuts inside every
corner. An open polyline is closed from its last point back to its first,
and optimize says so when its ends are more than 1 m apart.

A bird climbing steeply flaps without a pause, flying level it pauses
between bursts of flapping, and sinking steeply it only glides. So the
loop's rises and falls show in how the birds fly. On a loop that climbs only
gently, lower the angles in the config file.

## Its settings

A traffic mark's settings go in the config file under `## traffic-<name>`:
`count`, `speed`, `spread`, `size`, `flap` (wingbeats a second), `bank`
(degrees, in the tightest turns), `climb` and `dive` (degrees), `pause` and
`burst` (seconds). The `?config` panel explains each one.

Birds have no shadow and stay out of the baked light. They are lit by the sky
and arrive near the end of the trailing download. Viewers who ask for reduced
motion see none.

`node scripts/placeholder-birds.mjs` writes a placeholder bird to try all of
this with.

# Trains

A **train** runs along a **track line** and stops where its **stop line**
says (see **Train**, **Unit**, **Section**, **Track line** and **Stop line** in
`GLOSSARY.md`, decided in #46 and #49). A layer `traffic-<name>` whose file
`models-source/traffic/<name>.glb` has sections in it is a train's: optimize
says which it found, its sections, bogies, doors and triangles.

## In Rhino

- **One track line per track** on `traffic-<name>`, such as `traffic-tram`:
  a polyline along the rail top, between the rails, **drawn the way its
  trains run**. Flipping it (`Dir`, `Flip`) reverses them. Corners are
  rounded into curves of up to 60 m radius.
- **Both ends deep in the tunnel**, out of sight: trains appear at the start
  and vanish at the end.
- **One stop line per track** on `traffic-<name> › stop`: it starts on the
  track line where a stopping train's front halts, whether it has 2 or 3
  units, and points towards the platform. Only its start and its direction
  count: the doors on that side open. A track without one is passed through.
- **The rails, the track bed and the overhead wire** are ordinary geometry.
  The wire hangs 4.10 m above the rail top, where the pantograph meets it.
- **The collision mesh needs a floor in the track trough**: viewers may step
  off the platform onto the tracks, and without a floor there they fall
  without end.

## The unit in Blender

One file holds one **unit**; the walkthrough couples copies of it into
trains. Its front faces −x, rail top at height 0, and it reads these names:

- `section_<…>`: an empty for each rigid body, holding all of it.
- `section_<…> › bogie`: one short line per bogie, from the bogie's centre at
  rail-top height one metre forward. The walkthrough puts those starts on the
  track line. A section with one bogie hangs its other end at the joint on its
  neighbour.
- `section_<…> › collision mesh`: floor and walls the viewer stands on and
  is stopped by.
- `section_<…> › door-sliding-<n> › leaf-left` / `leaf-right`: each with its
  `model`, its `collision mesh` where it stands shut, and a line from there
  through each corner of its path: out a little, then sliding.
- The bellows between sections, skinned to bones named like the sections;
  the walkthrough moves each bone with its section.
- Glass is a material blending with what is behind it, without a picture: its
  colour and alpha say how much light gets through. A blending material with a
  picture, such as a barred screen, is cut out where the picture is clear.
  A material that glows keeps its glowing picture.

Its textures are kept up to 1024 px. The TW 3000's scripts, in the author's
train folder, write all of this.

## Its settings

The config file's `## traffic-<name>` sets `interval` (90 s each way, the
tracks half an interval apart), `dwell` (20 s with the doors open),
`speed` (50 km/h), `units` (`2, 3`: trains take turns), `coupler` (the gap
between units) and `first` (15 s: when the first train stands at its stop).
All are in the `?config` panel.

## Trains and the viewer

- A train brakes for a viewer on its track ahead, within its own width,
  looking 20 m ahead or as far as it needs to stop at its speed, and waits
  until they leave its way. Trains on one track keep 10 m apart.
- A viewer who touches a train moving faster than 15 km/h is sent back,
  through black, to where they entered: the start spot, the named view or the
  `?at` spot. Slower, a train is solid and pushes them.
- A closing door that meets the viewer goes back open and tries again 3 s
  later; the train leaves once all its doors are shut. A viewer still inside
  then is sent back too, until riding along is built (#50).
- Trains are lit by the sky for now and are silent; see "Trains" in
  `docs/ideas.md`. They run for viewers who ask for reduced motion too.
