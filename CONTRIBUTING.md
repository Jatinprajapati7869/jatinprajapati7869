# Replace the pixel sprite

The figure in the night scene is an original placeholder. It is a 30×50 pixel drawing with a four-frame blink. Swap it for your own frames without editing the renderer.

## What you need

One PNG per frame, in playback order. Frame 0 is the resting pose. The profile shows frame 0 when animation is off, so that frame has to be a complete picture.

Upscaled AI output is fine. The importer snaps it back to the pixel grid.

## Import the frames

From the repository root:

```bash
npm install
node scripts/import-sprite.mjs \
  --out data/sprite.json \
  --colors 24 \
  --durations 3200,90,150,90 \
  idle.png half.png closed.png half.png
```

`--cell auto` is the default. It picks the block size by looking for flat squares of colour. If the frames disagree, pass the block size yourself, for example `--cell 8`.

`--colors` cannot go above 24. Transparent pixels stay transparent. A flat corner colour that fills the background is treated as transparent when the PNG has no alpha.

## What you should see

The command prints the grid size, the detected cell size, the palette size, and the frame count. `data/sprite.json` then contains:

- `w` and `h`, the grid size
- `palette`, hex colours, at most 24
- `frames`, each with `dur` in milliseconds and `rows` of letters

`.` is empty. `a` is the first palette colour, `b` the next, and so on.

Draw the scene again:

```bash
npm run render
```

Open `assets/hero-dark.svg` on a dark page. The new figure should stand on the waterline and blink.

## Keep the loop stable

Edit the resting frame, then change only the eyes for the blink. If a whole limb moves by a pixel, the loop jitters. Feet should stay on the same row in every frame.

The placeholder was drawn by `scripts/make-placeholder.mjs`. Running `npm run sprite` overwrites `data/sprite.json` with that placeholder.
