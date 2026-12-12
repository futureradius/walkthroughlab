# Config file for the station

The walkthrough reads this file each time it opens the environment. To change
a setting, change its value, save, and publish.

Only headings and lines of the form `- name: value` are read; everything else
is notes. A value is a number, `yes` or `no`, or words. A setting left
out keeps its usual value. One the walkthrough cannot use, such as a misspelt
name, a number outside its range or a word it does not know, is reported in
the browser's console and keeps its usual value too.

Add `?config` to the walkthrough's address for a panel that changes these
while walking and says what each one does. A section's "Copy for the config
file" button copies its list with the panel's values, ready to paste over the
one below. Only the name and the sky are read as the environment opens; the rest can
also be changed in the panel.

## Environment

The name viewers see while it loads, as "Loading into …".

- name: U-Bahnstation Sallplatz

The sky the station is seen under, and lit by where no lamp reaches: a sky
`npm run optimize` has put in public/skies/. Left out, Golden Gate Hills.

- sky: kloppenheim_07_puresky_4k

## Sound

No ambient sound: the street and the underground should sound different,
by their placed sounds.

- ambient: no

## Baked light

How finely and how thoroughly `npm run optimize` and `npm run bake` work
out the light: centimetres a pixel (surfaces over 200 m² get pixels twice
as large), light paths a pixel, and bounces off matt surfaces. Coarse while
the station is designed; finer for the final bake.

- detail: 50
- samples: 256
- bounces: 4

## Ambient occlusion

- on: yes
- method: n8ao
- reach: 0.2
- strength: 4
- spare: 1
- sunlit: 0.2
- samples: 12
- detail: 0.5
- smooth: yes
- blur: box2
- falloff: 3
- edges: no
- shade: 1.65
- shine: 0.5
- radius: 0.6
- points: 4
- shape: 1432
- gap: 1.04
- fade: 0.25
- dither: no
