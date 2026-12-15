# Device mockups

A marketing page where someone drops a picture and sees it inside a phone or a laptop, including devices drawn at an angle. The picture stays in the browser. The same warp is what the editor will call later. This version does not change the editor.

## Decisions

- Device frames only. Posters, shirts, billboards, and other scene mockups wait.
- The page ships first, at `/device-mockups`. The editor is a later caller of the same warp.
- Each screen is a four-corner quad, so an angled device warps the photo.
- The photo starts cropped to fill the screen. Dragging and zooming reframe it.
- One WebGL2 shader draws the live view and the downloaded PNG. No three.js, and no canvas mesh.
- Mockup art is rendered for this feature in Blender from CC0 device models, with its own materials, lighting, and screen geometry (see `design/device-mockups/README.md`). Product photos from device makers are out.

## Catalog

Four devices, in this order. The first is the default.

| Id             | Label         | Screen      |
| -------------- | ------------- | ----------- |
| `phone-front`  | Phone, front  | Straight-on |
| `phone-angle`  | Phone, angle  | Angled      |
| `laptop-front` | Laptop, front | Straight-on |
| `laptop-angle` | Laptop, angle | Angled      |

Each entry is:

```ts
interface DeviceMockup {
  id: string;
  label: string;
  // Width divided by height of the unwarped screen. A phone is below 1.
  screenAspect: number;
  // Pixel size of the three images. The canvas takes it before they load.
  size: Size;
  // Base-image pixels, top-left origin, in this order:
  // top-left, top-right, bottom-right, bottom-left.
  corners: readonly [Point, Point, Point, Point];
  base: string;
  mask: string;
  overlay: string;
}
```

`Point` and `Size` are the ones in `lib/document/geometry.ts`. Image paths point at WebP files under `public/mockups/<id>/`:

- `base.webp` is the device. The screen area is transparent.
- `mask.webp` is the screen shape in the same pixel size as the base, including rounded corners and a notch when the device has one. Solid white where the photo shows, transparent outside. Soft edges are allowed.
- `overlay.webp` is the glass and the bezel pixels that sit on top of the photo, transparent everywhere else. Same pixel size as the base.

All three images of a device share one pixel size, `size`. That size is at most 4096 on the long side, matching `MAX_IMAGE_SIDE`. Corners lie inside that image. The screen aspect is the physical screen, not the bounding box of the angled quad.

A later poster or shirt is another entry with the same three images and four corners. Nothing in the warp assumes the subject is a device.

## Placement

`lib/mockups/placement.ts` uses `ImageCrop`, `coverCrop`, and `clampCrop` from `lib/document/crop.ts`. It does not use `zoomCrop`, because that helper zooms around the crop's center and this page zooms around the pointer.

The initial crop is `coverCrop(photo, { width: screenAspect, height: 1 })`.

`panCrop(crop, deltaU, deltaV)` subtracts the pointer's movement in screen UV, scaled by the crop's width and height, from the crop origin, then clamps. The scaling turns screen UV into photo fractions, so the photo point under the pointer stays under it at any zoom. Positive `deltaU` means the pointer moved toward the right of the screen, and the crop's `x` decreases, so the photo follows the pointer. Each move passes the UV change since the previous move.

`zoomCropAt(crop, u, v, factor)` scales the crop's width and height by `factor` around the screen point `(u, v)`, then clamps. A factor below 1 zooms in. The photo point under `(u, v)` stays under that point unless clamping has to push the window back onto the photo. A wheel notch, a `deltaY` of 100 pixels, zooms in by `0.9` when negative and out by `1 / 0.9` when positive. A smaller `deltaY`, as a trackpad sends, zooms by its share of a notch (`0.9 ** (-deltaY / 100)`), and a larger one is held to one notch. Line and page deltas count as 40 and 800 pixels. A pinch uses `previousDistance / currentDistance` as `factor`, so spreading two fingers zooms in.

`isOnScreen(u, v, maskAlpha)` is true when both coordinates lie in `0..1` and `maskAlpha` is greater than `0.5`. The shader still uses the mask's real alpha for antialiasing. The threshold is only the hit test.

## Homography

`lib/mockups/homography.ts` builds a 3×3 matrix with the direct linear transform from the unit square to the four corners. `(0, 0)` is the top-left, `(1, 0)` the top-right, `(1, 1)` the bottom-right, and `(0, 1)` the bottom-left. It also returns the inverse. Mapping a corner through the matrix and back returns that corner. A point that is not on the screen maps outside `0..1`.

## Warp

`lib/mockups/warp.ts` owns the only WebGL2 context. It is created once for the viewport. The context does not set `preserveDrawingBuffer`. Drawing and reading the PNG happen in the same turn, before the browser clears the canvas.

The canvas backing store is the base image's pixel size. CSS scales it down to the column. `gl_FragCoord` is converted to the same top-left pixel space as the corners before the inverse matrix runs.

Four textures: base, mask, photo, overlay. They upload when the device or the photo changes. A crop change updates uniforms only. A photo whose long side exceeds `Math.min(MAX_IMAGE_SIDE, MAX_TEXTURE_SIZE)` is drawn into a smaller canvas that keeps its aspect, and that canvas is the photo texture. The crop stays in fractions of the photo. A device image is never scaled at runtime. If one fails to load, or exceeds the GPU's maximum texture size, that device is the one that errors.

The fragment shader, for each pixel:

1. Sample the base, the mask, and the overlay at that device pixel.
2. Map the pixel through the inverse matrix to a screen UV.
3. When the UV is inside `0..1`, sample the photo at `crop.xy + uv * crop.zw`. Otherwise the photo sample is transparent.
4. Composite, source-over: the photo sample modulated by the mask alpha, over the base, then the overlay over that.

Every texture is premultiplied: the images are decoded with `createImageBitmap(blob, { premultiplyAlpha: "premultiply" })`, and the canvas a large photo is scaled into uploads with `UNPACK_PREMULTIPLY_ALPHA_WEBGL`. Filtering then never bleeds the colour of transparent texels, and source-over is `photo × mask.a + base × (1 − that alpha)`, then `overlay + that × (1 − overlay.a)`. `scripts/build-device-mockups.ts` draws the same composite on the CPU for the design previews.

Download calls that draw, then copies the canvas into an `OffscreenCanvas` before yielding and encodes that copy with `convertToBlob({ type: "image/png" })`. The file name is the upload's name with its extension removed, then `-`, then the device id, then `.png`. A name that is empty after removing the extension becomes `image`.

## Page

`DEVICE_MOCKUPS_PATH` is `/device-mockups` in `lib/routes.ts`. It is added to `TOOL_LINKS`, which puts it in the footer and the sitemap.

`app/(marketing)/device-mockups/page.tsx` is a server page in the same shape as the image upscaler: nav, intro, the tool, steps, FAQ, related pages, footer, canonical metadata, and an `opengraph-image.tsx` that uses `renderShareImage`.

- Title: `Free device mockups, no sign-up`
- Description: `Put a screenshot on a phone or a laptop, free. It runs in your browser, so nothing is uploaded: no sign-up, no watermark.`
- Share card title: `Free device mockups.`
- Share card subtitle: `On a phone or a laptop, in your browser. No sign-up.`

Steps:

1. Add a picture. Choose a JPG, PNG, WebP or GIF, drop it on the box, or paste it.
2. Pick a device. Switch between a phone and a laptop, straight-on or at an angle. The picture fills the screen.
3. Frame it. Drag to slide the picture. Scroll or pinch to zoom.
4. Download. Save a PNG of the device with the picture on its screen. No watermark.

FAQ, as question and answer pairs:

- "Is it really free?" Yes. There is no account, no credits, and no watermark.
- "Is my image uploaded anywhere?" No. The browser reads the picture and draws the mockup on the device. Nothing is sent to a server.
- "What do I get when I download?" A PNG of the device at the device image's pixel size, with the picture on its screen.
- "What can I put on a device?" A picture on a phone or a laptop screen, straight-on or at an angle. A GIF uses its first frame.

## Components

`components/landing/device-mockup-tool.tsx` is the client tool. It uses `ImageDropZone` and `useObjectUrl`, and accepts `UPLOAD_MIME_TYPES`. State is idle, or a photo (blob URL and pixel size), the selected device id, and the crop.

Choosing a photo, switching devices, or replacing the photo sets the crop to a fresh cover fit of that device. With a photo showing, pasting or dropping another image replaces it and keeps the selected device. "Another image" revokes the blob URL and returns to the drop zone. Download asks the viewport for the PNG and saves it; the download's blob URL is revoked 30 seconds later, because some browsers read it after `click` returns.

On a wide layout the controls sit in a side column: the four devices, another image, and download. The viewport fills the rest. On a narrow layout the controls sit above the viewport in two columns. The viewport is a card with the canvas centred in it, no taller than 70% of the window, so the whole device is always in view.

`components/landing/mockup-viewport.tsx` receives the device, the photo, and the crop, and reports a new crop. It does not know about files or routes. The tool does not call GL.

The canvas is focusable. The arrow keys move the picture by 5% of the screen, and `+`, `=`, and `-` zoom around the centre by one wheel notch. With Ctrl, Cmd, or Alt held the keys are left to the browser.

A pointer down on the screen starts a drag. The drag keeps panning if the pointer leaves the screen, and it ends on pointer up. A pointer down off the screen does nothing, and only the main mouse button drags. Every pointer that is down keeps its position up to date, so a pinch measures from where the fingers are. Lifting one finger of a pinch carries on as a pan with the other when it is on the screen. A lost pointer capture, or a mouse move with no button held, ends that pointer. Wheel and pinch zoom only when the pointer is on the screen. The viewport reads that mask alpha from the decoded mask image at the device pixel under the pointer, so the hit test does not call `readPixels`.

## Errors

Each failure shows a message next to the part that failed:

- A file of an accepted type that fails to decode leaves the tool on the drop zone with "This picture could not be opened." When it was meant to replace a picture that is showing, the mockup stays and the message shows in the controls.
- A dropped file of another type is ignored, and the browser does not open it.
- If WebGL2 is missing, or the shader fails to compile or link, the viewport shows "This browser can't draw the mockup." The rest of the page still works.
- On `webglcontextlost`, the viewport calls `preventDefault`, stops drawing, and shows that same message. It does not recreate the context, and the loss stays even if the browser restores the context, because the warp's program and textures went with it. Switching devices or photos does not clear the message, and download returns nothing. Reloading the page is the recovery.
- A device image that fails to load, or that is larger than the GPU allows, shows "This device couldn't be loaded." The other devices stay selectable.
- A `toBlob` that returns nothing shows "The download failed." The preview stays as it is.

## Testing

Vitest covers the modules that do not need a GPU.

`placement.test.ts`: a cover fit fills the screen aspect and stays inside the photo. `panCrop` with `deltaU` `0.1` decreases `x` by `0.1 × width` before clamping. A wheel notch zooms by `0.9`, a trackpad step by less, and a big jump by one notch. A zoom keeps the photo point under the anchor fixed. Clamping holds the window on the photo and refuses a crop smaller than `MIN_CROP_FRACTION`. `isOnScreen` is false outside `0..1` and at mask alpha `0.5` or below, and true inside at alpha above `0.5`.

The catalog test checks that the files exist, reads each WebP header for its pixel size without decoding the picture, and checks that the three images match `size` and that every corner lies inside it.

`homography.test.ts`: each corner maps to its unit-square corner, and the inverse maps it back, within `1e-4`. The center of a rectangle maps to `(0.5, 0.5)`. A point beside an angled quad maps outside `0..1`. A few interior points survive a round trip within `1e-4`.

`catalog.test.ts`: four devices, unique ids, the default first. Each screen aspect is positive and finite. Each corner is finite and inside `size`. The three WebP files exist for every device and have that size.

`landing-links.test.ts` already fails when a `TOOL_LINKS` href has no page. That is the check that the route is wired.

The shader and the page are checked in the browser: drop an image, see it fill the screen, drag, zoom, switch devices, and download a PNG that matches the preview. A file that fails to decode stays on the drop zone with its message.

## Out of scope

- An editor element, a document schema change, or saving a mockup into a design.
- Scene mockups, user-supplied mockup templates, and video.
- Uploading the picture or the result to the server.
