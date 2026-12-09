# Jump scare videos

Drop your own videos in this folder. The game plays one full screen when a
monster catches you.

## What to name them

| File | Plays when this one gets you |
|---|---|
| `runner.mp4` | RUNNER — the ape with legs |
| `crawler.mp4` | CRAWLER — no legs, drags itself |
| `butcher.mp4` | BUTCHER — holds a chainsaw |
| `armsaw.mp4` | ARMSAW — chainsaws instead of forearms |
| `handsaw.mp4` | HANDSAW — chainsaws through both hands |
| `generic.mp4` | any monster with no video of its own |

You do not need all six. Any that are missing use the built-in 3D scare
instead, so the game never breaks because a file is not there.

If you want different names, edit `manifest.json` in this folder.

## What format

- **MP4 (H.264 + AAC audio)** is the safest — it plays everywhere.
- Keep each one **under about 6 seconds**. The game cuts away after 8.
- Loud is fine. The sound plays with the video.
- Shoot them however you like: phone video, screen recording, anything.

## Testing one

Put the file in, reload the game, and open the browser console. It prints how
many of your videos it found.
