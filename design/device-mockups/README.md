# Mockups

The art behind `/mockups` and the editor's Mockups panel. The original views were drawn by Google's Nano Banana 3 and measured by `scripts/generate-device-mockup.ts`. Four more views use the Blender workflow below. The build records the bounds of the visible pixels of each base layer in `devices.json`. The editor uses these bounds for placement, effects and selection. The standalone tool keeps the full render.

## The source art lives outside the repository

Git holds only what the site ships (`public/mockup-files/`) and the small files needed to make more: `catalog.json`, the prompts, the sample screens and this README. The working art is kept outside the repository by the maintainers, so it doesn't weigh down every clone: each mockup's `renders/<id>/` folder (the layers, `metadata.json` and `generation.json`), the earlier Blender scenes (`blender/`) with the Grab3D models and their licences (`sources/`), and the flat illustrations' images (`illustrations/<view>/`). Ask a maintainer for a copy and put its folders back here (Git ignores them) before you rebuild or re-measure a mockup. `pnpm mockups:build` stops with "No render for …" until they're back.

## Where things live

| What | Where |
| --- | --- |
| The list the site ships, including the retired `laptop-open` art for existing designs and links | `catalog.json` |
| Prompts for the generated views | `prompts/<id>.txt` |
| Each mockup's source and layers | `renders/<id>/` (outside the repository, see above) |
| What the page and the editor load | `public/mockup-files/<id>/{base,mask,overlay,preview}.webp` |
| What the code reads (generated) | `lib/mockups/devices.json`, through `lib/mockups/catalog.ts` |
| The sample screens drawn into previews | `phone-screen.png`, `laptop-screen.png` |

In `renders/<id>/`:

- `source.png` is the model's drawing, with the screen as flat chroma green.
- `screen-off.png` is the model's repaint of only the screen, as switched-off glass.
- `base.png`, `mask.png`, and `glass.png` are the layers: the device, the screen's coverage, and the glass pass the reflection comes from.
- `metadata.json` holds the pixel size, the four screen corners (top-left, top-right, bottom-right, bottom-left), and the screen's width per height.
- `generation.json` records the prompts, the API interactions, and the hash of the scene each file belongs to.
- `fit.png` shows the fitted screen over the base, with the larger ring at the top-left. `mockup.png` is the sample screen composited the way the page's shader does it.

None of `renders/` is in Git. A new mockup's folder joins the copy kept outside the repository. `source.png`, `screen-off.png` and `fit.png` (about 12 MB a mockup), rejected attempts, the build's `mockup.png` and `preview.png`, and the Blender and Affinity outputs were never committed. Keep `source.png` and `screen-off.png` somewhere if you may need to re-measure a mockup: the model never draws the same scene twice.

## Adding a mockup

1. Write `prompts/<id>.txt`, starting from one of the others. The id starts with `phone-` or `laptop-`, which picks the sample screen and which way is up. Keep it generic: no brand names, logos, or recognisable product designs.
2. Run `GEMINI_API_KEY=… pnpm mockups:generate <id> [--aspect 4:3] [--screen-aspect 8/17] [--occluded]`. Pass `--screen-aspect` when the screen is seen at an angle (the measured one is only right straight on), and `--occluded` when something covers part of the screen. The script prints why it rejects a drawing; edit the prompt and rerun with `--regenerate`.
3. Look at `fit.png` and `mockup.png`.
4. Add the printed line to `catalog.json` where the mockup should appear.
5. Run `pnpm mockups:build <id>`. It writes the files the page loads and updates `lib/mockups/devices.json` and `preview.png`. `pnpm mockups:build` with no ids rebuilds everything and fails if a catalog entry has no renders.

The new mockup then shows on `/mockups` and in the editor's Mockups panel. Nothing in TypeScript changes.

## How a drawing is measured

Everything the page needs to be exact comes from the drawing, not from the model:

1. The model draws the scene on a transparent background with the display as one flat chroma-green panel. A scene whose background isn't transparent is rejected; the faint speckle the model leaves around the subject is cleared.
2. The green is keyed into the mask, so it follows the bezel and anything in front of the screen, such as a thumb. Inside its edge the screen is fully covered whatever shading the model drew. At the edge, coverage is measured between the panel and the colour in front of it as both are drawn nearby, so a skin edge is matted as well as a grey bezel. A screen in two pieces (something across the whole display) is rejected.
3. Four straight lines are fitted to the screen's outline for the corners; holes in the green, such as a camera cutout, are ignored. The script rejects a screen cut off by the frame, an edge that bends, a screen that spills outside the fit, or a fit that overshoots it by more than rounded corners explain. With `--occluded` it allows the overshoot, but not onto the bezel. The top is a short side on a phone and a long side on a laptop, so a tilted phone keeps its picture upright; when that is a guess the script says so, and `--turn 1|2|3` turns the picture.
4. A second request repaints only the screen as switched-off glass. It is the base under the picture and the glass pass for the reflection. It is rejected if any part of the screen stays green or the scene around the screen moved.

Rerunning costs nothing: the script reuses `source.png`, and `screen-off.png` while it belongs to that scene. `--regenerate` and `--repaint` ask for new ones. Nothing in the folder changes until a scene and its repaint both pass. A rejected drawing stays in `source.next.png`, and the next run refits it (say with `--occluded`) rather than drawing again. A rejected repaint stays in `screen-off.next.png`. `--source file` measures a picture you already have.

Generated pictures carry Google's invisible SynthID watermark.

## The Blender renders

The files this section uses (`blender/`, `sources/`, `affinity/`) are in the copy kept outside the repository.

`blender/<view>/` holds the views rendered from the CC0 [Grab3D smartphone](https://grab3d.com/models/electronics/smartphone/) and [Grab3D laptop](https://grab3d.com/models/electronics/laptop/) models (licences in `sources/`), with their own materials, lighting, and screen geometry. `affinity/<view>/` holds layered Affinity documents made from them. The catalog uses `phone-side`, `phone-isometric`, `laptop-left` and `laptop-above`. The Blender front and angle views are for reference.

To re-render: `/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python scripts/render-real-device-mockups.py` (`MOCKUP_DEVICE=phone-angle` renders one view). It writes the same passes and `metadata.json` into `blender/<view>/`. To rebuild a catalog view, copy its `base.png`, `mask.png`, `glass.png` and `metadata.json` into `renders/<view>/`, then run `pnpm mockups:build <view>`. Keep the scenes and source layers in the ignored directories.

To rebuild the Affinity documents: run `node scripts/prepare-real-device-mockups.mjs`, which copies the layers to `~/Desktop/Orcanva Mockups/` (Affinity's scripting can only read the Desktop). Refresh `METADATA` in `create-affinity-mockups.js` from `blender/metadata.json` and run that script through Affinity's MCP `execute_script` tool. Then run `node scripts/install-real-device-mockups.mjs` to copy the documents and exports into `affinity/<view>/`. The two laptop documents predate the 2026-12-14 fix that centred the laptop's screen on its lid.

`illustrations/render-illustrations.ts` draws the flat illustrations the page used before any of this. Its images are in the copy kept outside the repository.
