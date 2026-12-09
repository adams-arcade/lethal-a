# Lethal A

A first-person horror game in a two-storey research lab, for the browser.

You are an ape with no legs. You get around on your arms. So do some of the
things down there with you.

**Play it:** open `index.html`, or serve the folder and visit it.

It runs on tablets, phones and computers. There is nothing to install and
nothing to download — every texture, sound and monster is generated when the
page loads.

## What you do

Six samples are scattered across both floors of the lab. Collect them all and
get back to the **safe zone**. Nothing can follow you in there.

The elevator at the east end is the only way between the two floors, so you
have to use it — and it is not always empty when the doors open.

## The monsters

Every one of them is an ape. What changes is what it has, and what it hasn't.

| | |
|---|---|
| **RUNNER** | Has legs. Runs. |
| **CRAWLER** | No legs — drags itself along on its arms, the same way you do. |
| **BUTCHER** | Carries a chainsaw in one hand. |
| **ARMSAW** | Chainsaws bolted on where its forearms used to be. The big one. |
| **HANDSAW** | No legs, and a chainsaw driven through each hand. |

Each one has its own jump scare, its own scream, and its own chainsaw pitch —
so you can hear which one is coming before you see it.

## Your own jump scare videos

When a monster catches you the game cuts to a full-screen video. Put your own
videos in the `videos/` folder and it plays those instead of the built-in ones.

See **[videos/README.md](videos/README.md)** for the file names to use. Any
that are missing fall back to the built-in 3D scare, so the game works fine
with an empty folder.

## Controls

**Computer** — `W A S D` move, mouse to look, `Shift` to scramble (faster, but
louder), `E` to grab or use the elevator, `F` for the light, `Esc` to pause.

**Tablet or phone** — drag the left side to move, the right side to look. Push
the stick all the way to scramble. `GRAB` and `LIGHT` buttons on the right.

## How it is built

Plain HTML, CSS and JavaScript with [three.js](https://threejs.org/) r128 from
a CDN. No build step, no package manager, no bundler — edit a file and reload.

| File | What is in it |
|---|---|
| `js/core.js` | Procedural textures, materials, and the synthesised audio |
| `js/lab.js` | The two storeys, the elevator, collision boxes, nav waypoints |
| `js/player.js` | Arm-walking movement, the first-person arms, the flashlight |
| `js/apes.js` | The five monsters, their models and their AI |
| `js/scare.js` | Jump scares, and loading your own videos |
| `js/input.js` | Keyboard, mouse and touch |
| `js/ui.js` | HUD, menus, title screen |
| `js/main.js` | Renderer setup, post-processing, the game loop |

The surfaces are not photographs — they are noise fields turned into colour
and normal maps at load time, so the walls and floors still catch the
flashlight the way real grimy concrete does. The look is "realistic lab" in
the sense of lighting and materials rather than scanned assets; proper
photorealism would mean real textures and models, which would need actual
files and a much longer load.

### Running it locally

```bash
python3 -m http.server 8777
```

Then open <http://localhost:8777>. A server is needed because the game fetches
`videos/manifest.json`; opening `index.html` straight off disk works too, but
the browser blocks that fetch and you always get the built-in scares.
