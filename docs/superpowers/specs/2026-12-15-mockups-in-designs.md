# Mockups in designs

Follows `2026-11-05-device-mockups-design.md`. The page moves to `/mockups`, opens on a gallery, and hands a mockup to the editor, where a mockup is a live element: its picture, device, and framing can change at any time, and every export draws it.

## Decisions

- The route is `/mockups` (`MOCKUPS_PATH`); device art is served from `public/mockup-files/<id>/` so the page and the files don't share a path.
- The catalog is data. Adding a mockup is a prompt, the generator, one line in `design/device-mockups/catalog.json`, and the build; no TypeScript edit.
- All mockups are drawn by Nano Banana 3 through `scripts/generate-device-mockup.ts`. The Blender renders stay in `design/device-mockups/blender/` for reference.
- In a design, a mockup is a new element type, `"mockup"`. It is not an image with a baked PNG.
- Device ids are open strings in documents. An id this build doesn't know draws a placeholder, so older and newer clients keep the element.
- `DOCUMENT_VERSION` is 3. A design that holds a mockup, or ever did, is stored with version 3 (`MOCKUPS_VERSION`; raised by the changes statement, and set by `documentVersionFor` when a design is made or duplicated), so tabs from before mockups stop with a reload prompt instead of deleting a mockup they can't read along with its page. Other designs keep their version, so older tabs still edit them. The server enforces it too: each save sends the tab's `documentVersion` (a batch without one counts as 2), and the save statement refuses the whole batch on the locked design row when the design's version is newer, answering 409, which puts the tab in the reload prompt. A duplicate's version is raised in the same transaction from the rows it copied. Restores do the same: the restore request sends `documentVersion`, and the restore statement refuses, from the locked design row, to restore into a design newer than the tab (409 with `code: "outdated"`, the reload prompt). Both statements read the version they decide on from a `SELECT … FOR UPDATE` of the design row, so a batch that waited behind the one that raised the version is told it's outdated, not that the design is gone.

## 1. Catalog as data

`design/device-mockups/catalog.json` lists the mockups the site ships, in order:

```json
[{ "id": "phone-front", "label": "Phone, front" }, …]
```

`scripts/build-device-mockups.ts` (`pnpm mockups:build [ids]`) reads it, and for each entry reads `renders/<id>/metadata.json` and the passes. It writes `public/mockup-files/<id>/{base,mask,overlay,preview}.webp` (`preview.webp` is `mockup.png`, the sample composite, at 640 px on its long side, quality 85) and `lib/mockups/devices.json`:

```json
[{ "corners": [...4 points], "id": "phone-front", "kind": "phone", "label": "Phone, front", "screenAspect": 0.4706, "size": { "height": 1600, "width": 1200 } }, …]
```

`kind` is the id's prefix. The build no longer compares against hand-pasted corners: the render is the source of truth. `pnpm mockups:generate <id> [flags]` runs the generator.

`lib/mockups/catalog.ts` imports `devices.json` and exports:

```ts
export interface DeviceMockup {
  id: string;
  kind: "phone" | "laptop";
  label: string;
  screenAspect: number;
  size: Size;
  corners: readonly [Point, Point, Point, Point];
  base: string;    // /mockup-files/<id>/base.webp
  mask: string;
  overlay: string;
  preview: string; // /mockup-files/<id>/preview.webp
}
export const DEVICES: readonly DeviceMockup[];
export const DEFAULT_DEVICE: DeviceMockup; // DEVICES[0]
export const findDevice: (id: string) => DeviceMockup | undefined;
```

`DeviceId` is gone; ids are `string`. The catalog test checks `devices.json` against the files as before, and that `catalog.json` and `devices.json` list the same ids in the same order.

## 2. The page

`/mockups` opens on a gallery: every mockup's `preview.webp`, grouped under "Phones" and "Laptops", each a button with its label. Choosing one opens the tool on that mockup with a prompt to choose an image: the device is drawn with its sample screen, and a drop zone over the controls says "Choose your image" (button, drop, or paste). A picture dropped or pasted on the gallery opens the tool on the first mockup with it.

With a picture, the tool is as before (device strip, drag and zoom, download), plus "Use in a design". "All mockups" returns to the gallery and keeps the picture, so choosing another mockup shows it at once.

The selected device is in the URL as `?device=<id>` (replaced, not pushed), so a mockup can be linked; an unknown id shows the gallery.

## 3. The mockup element

`lib/document/schema.ts`:

```ts
export const mockupElementSchema = z.object({
  ...baseElement,
  assetId: z.uuid().nullable(), // the picture on the screen; null = empty
  crop: imageCropSchema.nullable().default(null), // the part of the picture on the screen; null = cover fit
  deviceId: z.string().min(1).max(64),
  height: length,
  type: z.literal("mockup"),
  width: length,
});
```

It joins `elementSchema`; `MockupElement` is exported. The box keeps the device's aspect: resizing scales both sides, and switching device keeps the box's centre and width. The picture field is `assetId`, so asset reference tracking (`isAssetReferenced`, version `asset_ids`, `findImageFamily`) covers it; every hard-coded `"image" | "frame"` photo list adds `"mockup"` (`listDesignAssets`, `image-cache`, `asset-resolver`, `selection-view`, `mcp/store.ts` `photoAssetIds`, `lib/templates/export.ts`). Derived-image tools (background removal, upscale) and `bake` don't apply to mockups.

`lib/document/factories.ts`: `createMockupElement(page: Size, device: DeviceMockup, assetId: string | null = null, photo?: Size)` makes a mockup centred on the page, as large as fits in 70% of it, with a cover crop when a photo is given.

`lib/editor/mockups.ts` (pure document operations, unit-tested):

- `fillMockup(doc, id, assetId, photo: Size)`: sets the picture and a cover crop for the device's screen aspect.
- `clearMockup(doc, id)`: empties it.
- `switchDevice(doc, id, device)`: new device, same centre and width, height from the new aspect, crop reset to cover (kept null when empty).
- `mockupFromImage(doc, imageId, device)`: replaces an image element with a mockup of its picture, centred where the image was and as wide as it, in the same place in the z-order. A mockup has no mirroring, filter or effects, so those are not carried over; the Mockups tab says so when the selected image is mirrored, filtered or has effects (`mockupDropsLook`). A locked or missing image (or another element) is left as it is.
- `setMockupCrop(doc, id, crop)`: clamped with `clampCrop`.

Every other switch on `element.type` handles `"mockup"`: rendering, `bakeTransform`, `scaleElement`, magic resize (scale like an image, keep aspect), palette (none), comment anchors, labels and icons, the server PNG renderer.

## 4. Drawing

`lib/mockups/shader.ts` holds the vertex and fragment shader source and the uniform layout, shared by both renderers.

`lib/mockups/render.ts` draws a mockup on the editor's shared WebGL2 context (`sharedGl()` in `lib/image-filters/renderer.ts`) into a caller-owned canvas, the way `renderFilter` does:

```ts
export interface MockupSources {
  device: DeviceMockup;
  base: ImageBitmap; mask: ImageBitmap; overlay: ImageBitmap;
  photo: CanvasImageSource | null; // null: the screen shows EMPTY_SCREEN (a light grey)
  crop: ImageCrop | null;          // null: cover fit
}
export const renderMockup: (sources: MockupSources, target: HTMLCanvasElement) => boolean;
export const loadDeviceImages: (device: DeviceMockup) => Promise<{ base; mask; overlay }>; // cached per id
```

It sets all the GL state it relies on, since filters and effects share the context; device textures are cached per id and the photo texture per source object. `false` means no WebGL2, or the GPU failed the draw (`getError` or a lost context after the uploads and the draw: out of memory, say); then nothing is copied out and that draw's textures leave the caches.

Without WebGL2, or when the GPU fails the draw, the editor composites on the CPU (`lib/mockups/render-cpu.ts`, through `paint.ts`) with the same arithmetic as the server (`lib/mockups/compose.ts`, shared with `raster.ts`, which keeps only the sharp-specific reading, fitting and encoding). Only when both fail is the screen left empty, and the canvas is marked undrawn.

The landing viewport keeps its own `MockupWarp` (the page has no other GL user) but takes its shaders from `shader.ts`. The first draw after new pictures, and every download's draw, checks `getError` and a lost context (not every frame, since `getError` waits for the GPU); when the GPU failed (out of memory, say) the warp deletes its textures, the viewport shows "This browser can't draw the mockup." instead of marking the picture shown, and Download saves nothing until a device or picture loads cleanly.

`lib/mockups/raster.ts` (server and scripts): `renderMockupPng` composites already-decoded device layers (read once per device per export, at the size needed) with the picture and encodes a PNG. The server PNG renderer (`lib/export/server-png.ts`, MCP `export_png`) groups visible mockups by device, picture, crop and size (a mockup at 0% opacity draws nothing, so it's skipped and can't fail the export), composites each group once (at most two at a time, at the size it's drawn), puts each composite in the SVG's `<defs>` once, and draws every mockup with `<use>` and its affine transform. Pictures an export doesn't draw (hidden, fully transparent, or on an unknown device) aren't fetched (`lib/export/drawn-pictures.ts`, shared with the editor's export preparation). The hosted MCP server reads device art over HTTP from `SITE_URL`, as it reads the graphics catalog and template images: production's MCP server and site are the same release, but on a preview deploy that adds a device, exporting that device fails with a clear error until the device reaches production. Like the editor's downloads, it refuses a page whose mockup with a known device and a picture can't be drawn: when the picture wasn't read (storage failed, or the asset is gone), sharp can't decode it, or the device art can't be read, `renderPagePng` throws an error naming the mockup (its id and name) and the cause, which `export_png` returns as a tool error instead of an incomplete PNG; after a failure no further composites start. A mockup without a picture whose art can't be read, and an unknown device, draw the grey box; an image or frame whose photo wasn't read also stays a grey box.

In the editor, `MockupNode` (`components/editor/canvas/mockup-node.tsx`, through `hooks/use-mockup-canvas.ts`) loads the device images and the picture (through the asset store) and shows a composite as a Konva image scaled to the box. Composites come from a refcounted cache (`lib/mockups/composites.ts`): mockups with the same device, picture, crop and raster size share one canvas, idle ones are capped and released, and a hidden mockup, or one at 0% opacity, isn't mounted (an empty box of its size stands in for the 0% one, so it can still be clicked and resized), so it holds none, loads no picture and keeps no export waiting; raising its opacity mounts it again. A composite is drawn at the fraction of the art the mockup needs (`mockupRasterScale`): enough pixels per design pixel for the largest download (`MAX_EXPORT_PIXEL_RATIO`, 4) and for the screen at the current zoom, in eighths of the art, never more than the art. An unknown device draws a grey box with the id. It registers with `registerRenderPreparer` so exports wait for its first draw.

Downloads (PNG, JPG, WebP, PDF, and the agent's download tool) never ship a picture that isn't ready: a mockup's, or an image's or a frame's photo. A mockup with a known device and a picture is ready only once its composite was drawn with that picture. Each mockup marks the Konva node it draws (its loading box, its grey box, or its composite's image; `lib/mockups/undrawn.ts`, kept by `MockupNode` and `lib/mockups/node-canvas.ts`), and `renderPage`'s `failOnUnready` refuses the page with an error naming the problem when any mark says the device art or picture is still loading (past the export's wait: every render preparer gives up, so preparation always settles — effects, mockup composites and asset lookups after `PREPARE_TIMEOUT_MS`, 10 s, and picture downloads after `IMAGE_PREPARE_TIMEOUT_MS`, 60 s, long enough for a big photo on a slow connection, which exports always waited for; the mockup composites' wait starts once the pictures' wait is over and a frame has passed (`registerPaintWaiter`), so a picture that decoded late is painted before the check; it and the photo effects' wait cover only the page being drawn (mockup work is tagged with its device and waited for by pages showing that device, `pageDeviceIds`; effects work with its element), so a mockup or photo stalled on another page doesn't hold up each page of a multi-page download, and each page is prepared once (`lib/export/draw-pages.ts`: the one on screen just before it's drawn, after a frame lets an ended text edit commit); a picture whose load failed is tried again by the export, and a node on screen that showed the failure draws it once any load of it succeeds), the device art or picture failed (or the picture is gone), or neither painter could draw the picture. A photo's placeholder (`PhotoNode`) is marked the same way (`markPhotoNode`): a photo still loading past the wait refuses the download with "A picture is still loading. Try again in a moment.", and one that failed or is gone (its asset reported missing) refuses it as a mockup's picture does, asking to replace or remove it; a photo that loaded draws even if its asset has since gone. The off-screen pages of a multi-page download draw through the same nodes, so they're checked the same way; each looks up its unknown pictures (within the same wait) before copying the editor's assets, and the copy follows the editor's assets and missing marks until the page is drawn, since a lookup only fills the editor's store and preparation can find a picture the first lookup missed. A mark on a node that adds no pixels (hidden, or at 0% opacity, itself or through its element's group) doesn't refuse the download, and the export's preparation doesn't look up or wait for the picture of a hidden element or one at 0% opacity. Nor does the canvas, on screen or off: an image or frame that's hidden or at 0% opacity doesn't mount its photo or its effects, as a mockup doesn't mount its composite (`pictureMount`, `lib/editor/draws-picture.ts`, the rule `drawnPictureIds` applies; at 0% an empty stand-in of its shape stays clickable, resizable and croppable), so it fetches no photo and queues no effects for the export to wait on, and an effects node that unmounts cancels its work in the same commit. A mockup without a picture, an empty frame, and an unknown device's grey box download as they are; thumbnails and previews draw whatever is there, placeholders included.

## 5. Editing

- Sidebar: a "Mockups" tab after Templates, the same previews as the gallery. Clicking inserts an empty mockup. With one image selected, clicking puts that picture on the device instead (`mockupFromImage`), and the panel says so. While that image is being cropped, the crop is kept first and the image checked again against the design as it then is, so a collaborator's lock that waited for the crop stops the change.
- An empty mockup's screen reads "Drop an image" until filled. Dropping an upload or library image on a mockup fills it, as on a frame; uploads dropped there fill it when they finish, if it's still on the same page with the same device, picture and framing, unlocked and visible (an upload from the Uploads panel for the mockup "Replace picture" opened it for may fill it while it's hidden); otherwise the picture goes on that page as a new mockup (`lib/upload/upload-place.ts`). An upload or handoff that lands while another element is being adjusted is its own undo step, so cancelling the adjustment doesn't take it back. A library picture or graphic dropped on the canvas, or a picture clicked in Uploads (to add it, or to put it on the mockup "Replace picture" opened Uploads for), keeps a crop or adjustment under way first (`lib/editor/outside-changes.ts`), so it's an undo step of its own too. The frame or mockup it fills is checked again after that, against the design as it then is: if it was deleted or locked meanwhile (a collaborator's lock waits for the adjustment to end), or hidden when the picture was dropped on the canvas, the picture is added as a new image instead and selected. A picture clicked in Uploads for the mockup "Replace picture" opened it for fills that mockup even while it's hidden (chosen in Layers), as the panel's upload does; one rule per kind of action, `isFillTarget`/`takesPicture` in `lib/editor/photo-drop.ts` with aim `"panel"` or `"canvas"`.
- Dragging an image element on the canvas over a visible, unlocked mockup or frame highlights it, and releasing fills it and removes the image (one undo step). The target is checked again on release with the same rule (`isFillTarget` in `lib/editor/photo-drop.ts`): if it was locked, hidden or deleted meanwhile, or left the page, the image just moves.
- Properties: a device picker (the previews; choosing the current device changes nothing), "Adjust picture" (also double-click), "Replace picture" (opens Uploads with a hint to drop or click; the picture it's choosing for lasts that visit only, ending when the sidebar switches tabs, a phone's panel closes or switches, or the selection stops being just that mockup, and opening Uploads by hand adds pictures as usual; `hooks/use-sidebar-tab.ts`), "Remove picture", opacity, and the common box controls. Choosing a device, "Replace picture" and "Remove picture" while the picture is being adjusted keep the adjustment first (`changeAfterAdjusting`, `lib/mockups/adjust-picture.ts`), so each is an undo step of its own and cancelling the adjustment doesn't take it back.
- Adjust picture: crop mode (`store.startCrop`) on the mockup, once its overlay and toolbar are loaded and mounted (`startAdjusting`, `mockupCropMounted`): they're a chunk of their own, fetched as the editor opens, so Escape, the toolbar and pinching the picture work from the start. If they aren't loaded and mounted within 5 seconds of the request (one deadline covering the chunk's download and the mount, on the monotonic clock and checked again as they become ready, so a main thread that holds up the timer doesn't let late controls start it) it doesn't start, and a waiting start is dropped (never selecting the mockup back) when the selection changes, a crop, erase, page crop, comment mode or version preview starts, Escape is pressed, or another start comes. Dragging on the screen pans and the wheel or pinch zooms, with `panCrop` and `zoomCropAt` through the inverse homography in the element's own coordinates (pointer → element-local → device pixel → screen UV). The arrow keys pan too, `panCrop` by 2% of the screen per press (Shift: 10%), unless focus is in a field, a popup or the zoom slider, which keep their arrows (`cropKeyAction`); the toolbar's hint, also its description, says so. Escape, Enter, or a click outside ends it; it's one undo step. Starting it (or a crop) on another element keeps the one under way first and lets go of it, so that element takes others' edits again; starting it again on the same element leaves it running. Pressing or focusing any other control in the properties panel (an element's, a multi-selection's or the page's, on phones the Edit sheet too) keeps the adjustment first (`lib/editor/panel-adjusting.ts`), so that control's change is an undo step of its own; the control that started it is marked and leaves it running. Showing, hiding, locking, renaming or reordering in the Layers panel keeps it first too (`changeAfterAdjusting`); a reorder is worked out after that, from the design as it then is, so a collaborator's reorder of the adjusted layer that waited for it stays (a drop that can't happen leaves the adjustment running).

## 6. Use in a design

On the page, "Use in a design" needs an account:

- Each handoff has a token (`crypto.randomUUID()`). Before leaving the page, the picture is stashed in IndexedDB (`lib/mockups/handoff.ts`) under that token: `{ blob, name, deviceId, crop, createdAt }`, or `{ blob: null, deviceId, createdAt }` when the viewer goes on without a picture (one that didn't come back from signing up), so every handoff to the editor has a stash. Stashes are keyed by token, so two tabs handing over different pictures, even for the same device, keep their own. Stashing also drops stashes older than an hour (and anything that isn't one). The token rides in the destination URL as `?handoff=<token>` (`HANDOFF_PARAM`); the page that gets it takes that stash and deletes it in one readwrite transaction, so it's used once and two readers can't both get it. One older than an hour, or for another device, is ignored. If the browser won't keep a picture (IndexedDB refuses the write, e.g. over quota), the page doesn't leave: the dialog says so ("Your browser couldn't keep the picture for the editor. Free some space, or download the mockup instead.") and offers "Continue without the picture", which stashes only the device; for a guest the note shows under the controls with "Sign up without the picture", which comes back to the "didn't come back" dialog. A device alone that can't be kept (no IndexedDB) goes on as before.
- "Use in a design" waits for the session: while it's still loading the button shows a spinner, and once it says, a signed-in viewer gets the dialog and a guest goes to sign-up. If the session turns out to have no user while the dialog is open (the one reopened after signing up too), it closes, drops a choice under way, and sign-up starts, once the picture being taken back after signing up shows (or is gone), so it isn't stashed as an empty mockup. Closing the dialog drops a choice under way: it's checked after the picture is stashed, before a new design is made, and again before leaving.
- A guest goes to sign-up with a fresh token and comes back to `/mockups?device=<id>&use=1&handoff=<token>`, which takes the stash back, shows the picture, and, once the session says the viewer is signed in, reopens the dialog as if they'd asked for it again (`askedOnReturn`), so it closes and goes to sign-up like any other. A guest landing there (signed out meanwhile, or a link passed on) isn't sent to sign-up as the page loads: the page shows the picture and "Use in a design". `?use=` and `?handoff=` leave the URL once the dialog shows. Choosing another picture or device, "Another image" or "All mockups" while a guest's picture is being stashed drops that sign-up (`goToSignUp`): it neither leaves nor says how the stash went. A picture picked, dropped or pasted drops it as it's chosen, not once it decodes (`startChoice`). Choosing a design from there stashes the picture again under a new token.
- The dialog offers "New design" and the signer's recent designs they can edit (a server action, newest twelve, with thumbnails).
- New design: the Server Action `createMockupDesign({ deviceId, handoff })` (`lib/actions/mockups.ts`), a POST, creates a private design sized to the device art with a white background and an empty mockup filling 90% of the page (`createMockupDocument`, through `insertNewDesign`), and the page then opens `/design/<id>?mockup=<deviceId>&handoff=<token>`. No URL makes a design, so reopening or reloading one doesn't make another. The token is the idempotency key: the design's id is derived from the viewer and the token (`handoffDesignId`, a UUID v8 from SHA-256), so a retry or a second request for the same handoff returns the design the first one made. The page keeps one token per "Use in a design" through retries, and starts a new one after Back from the editor.
- Existing design: `/design/<id>?mockup=<deviceId>&handoff=<token>`.
- The editor (`hooks/use-mockup-handoff.ts`), given `?mockup=` or `?handoff=`, removes both parameters at once, whatever they hold. Only a stash changes the design (`arrivingHandoff`, `lib/mockups/handoff-arrival.ts`): with a well-formed token and a known device it takes the stash named by `?handoff=`, and only when that's for that device, under an hour old and not taken yet does it go on; a link without a token, or with a malformed, unknown, stale or used one, or one for another device, changes nothing, so opening a crafted link never saves a layer. With a stash it puts an empty mockup on the page on screen: the first empty, unlocked mockup of that device, or a new one (an undo step of its own, so cancelling an adjustment under way leaves it). It remembers that page and mockup, uploads the picture into the design (`uploadImage`), and then puts it in place by them, not by what's on screen by then (`lib/mockups/handoff-target.ts`): on that mockup if it's still on that page, still that device, unlocked and empty; otherwise (deleted, switched to another device, locked, or filled by someone else) on a new mockup on that page, leaving the other one as it is. If that page is gone, the page on screen takes it. A stash with only the device leaves that empty mockup. Without a stash (no IndexedDB) nothing changes: a new design already has its empty mockup, and an existing one gets none.

## Testing

Vitest: the schema accepts a mockup from the factory and an unknown device id; `fillMockup`, `clearMockup`, `switchDevice`, `mockupFromImage`, `setMockupCrop`; `scaleElement` and magic resize keep the aspect; asset references include mockups; the catalog checks above; `composeMockup` against a known-pixel case; the handoff ignores stale and mismatched stashes, keeps two tabs' stashes apart, and the editor acts only on a valid, untaken stash (no token, a malformed, stale, used or mismatched one: no change), gives a stash to one reader, and prunes abandoned ones; the same viewer and token give the same design id; "Use in a design" waits for the session before choosing the dialog or sign-up, and sends an open dialog to sign-up when the session has no user, the one reopened after signing up too, while a guest landing back there isn't sent; a guest's sign-up dropped by a later choice doesn't leave, even when the old picture's stash finishes while the new one decodes, and one started while the picture is being taken back waits for it; a picture the browser wouldn't keep stops the handoff, and a dialog closed while stashing makes no design (`components/landing/handoff-flow.ts`); the uploaded picture lands on the mockup and page the handoff started with, and beside a target that changed meanwhile.

The browser checks: the gallery, choosing an image, linking `?device=`, and the editor's mockup panel, drop, adjust, device switch, and PNG/PDF export.

## Out of scope

- Curved or textured surfaces, and mockups users make from their own photos (answered separately).
- Friendly agent and MCP specs for mockups; `update_elements` already sets raw fields.
