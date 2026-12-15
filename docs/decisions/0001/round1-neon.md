# Round 1, Gemini 4 Neon (fresh Ghostex thread, brief only, read-only checkout at dde86a8)

## 1. Recommendation

Adopt a **shared Canvas 2D renderer** (a C+D hybrid without Konva on the server): extract the remaining small drawing functions from `components/editor/canvas/` into pure `CanvasRenderingContext2D` modules shared by both the editor's Konva `sceneFunc`s and a Node server renderer backed by `@napi-rs/canvas` (Google Skia, https://github.com/Brooooooklyn/canvas).

## 2. Why

1. **The editor is already ~80% pure Canvas 2D, not Konva primitives.** Text (`components/editor/canvas/text-node.tsx:216-247`), tables (`components/editor/canvas/table-node.tsx:76-138`), and graphics (`components/editor/canvas/graphic-node.tsx:13-18`) all bypass Konva built-ins and draw directly onto raw `context._context` using shared `lib/` modules (`lib/text/layout.ts:246-307`, `lib/text/curve.ts:29-102`, `lib/text/canvas.ts:107-170`, `lib/text/effects.ts:99-203`, `lib/table/layout.ts:145-266`, `lib/graphics/draw.ts:98-132`). Cropped/flipped/frame-clipped photos (`lib/photo-effects/mask.ts:67-93`) and CPU photo outline/glow/shadow (`lib/photo-effects/fallback.ts:122-174`, `lib/photo-effects/distance.ts:54-90`) already run on Canvas 2D without WebGL2. Only ~4 `document.*` calls (`lib/text/canvas.ts:27,55`; `lib/photo-effects/fallback.ts:19,117`) need an injected `CanvasEnv`, plus extracting trivial background/box/line helpers (`components/editor/canvas/background-node.tsx:11-48`, `box-shape-node.tsx:27-47`, `line-node.tsx:11-33`). One painting codebase eliminates renderer drift permanently.
2. **Same Skia engine as Chrome, fitting Vercel, Alpine Docker, and local stdio MCP cleanly.** `@napi-rs/canvas` ships zero-system-dependency N-API Skia binaries (~13–32 MB unpacked per target) for both `linux-x64-gnu` (Vercel) and `linux-x64-musl`/`arm64-musl` (Alpine). That fits comfortably under Vercel's 250 MB uncompressed limit (https://vercel.com/docs/functions/limitations) alongside `sharp` (`next.config.ts:42`), preserves the pinned `alpine:3.24` runner that already installs `libstdc++` (`Dockerfile:9,38-41`, enforced by `dockerfile.test.ts:106-112`), and works identically in local stdio MCP (`mcp/server.ts:1-21`) with no running Next.js server.
3. **Every alternative fails a core constraint.**
   - **A (SVG + `sharp`/librsvg):** `lib/export/server-png.ts` already misses text marks, curves, gradients, all 6 text effects (`server-png.ts:143-166`), real wrapping (`AVERAGE_GLYPH_EM = 0.55`, `server-png.ts:113-141`), frame shapes (`server-png.ts:330-339`), table wrapping/clipping/inner borders/stripe parity (`server-png.ts:252,258-301`), image filters, photo effects, and even has a rotation pivot bug (`server-png.ts:60`) and CSS `clip-path="inset(...)"` (`server-png.ts:179`) that librsvg does not support (https://gitlab.gnome.org/GNOME/librsvg). Patching SVG creates permanent dual-renderer maintenance.
   - **B (Headless Chromium):** `@sparticuz/chromium` (https://github.com/Sparticuz/chromium) targets glibc and does not run natively on Alpine musl; Alpine needs `apk add chromium` (~350–500 MB) and a second browser pipeline, Vercel needs `-min` `/tmp` Brotli unpack (3–5 s cold starts) and software WebGL2 (`--enable-unsafe-swiftshader`), and stdio MCP has no HTTP server to serve `StaticPage` (`components/editor/canvas/static-page.tsx:1,77-110`).
   - **C (Konva in Node):** `react-konva` components (`static-page.tsx:1`) cannot run in Node without DOM/React shims, `konva@10.9.0` (`pnpm-lock.yaml:3330-3339`) predates `konva/napi-backend` (v10.10+, https://github.com/konvajs/konva), and Konva adds indirection when editor nodes already paint directly to `CanvasRenderingContext2D`.
   - **Pure D (layout-only sharing):** still leaves two rasterizers to maintain for effects, clipping, and filters.

## 3. What you give up

- **Image filters (`lib/image-filters/shader.ts:58-137`) need a ~120-line CPU `ImageData` port** because `lib/image-filters/renderer.ts:372-382` is WebGL2-only today (bonus: it also becomes the browser fallback without WebGL2).
- **Font distribution for 40 families (`lib/fonts/catalog.ts:14-300`):** Google Fonts CSS2 slices responses by `unicode-range` (https://developers.google.com/fonts/docs/css2; `lib/fonts/loader.ts:59-72`), which `GlobalFonts` does not route per glyph. You must fetch/cache un-subsetted TTF/OTF/WOFF2 faces per `(fontId, weight, italic)` into `/tmp` with explicit `{ weight, style }` descriptors (plus bundle 3–5 core display/sans faces for offline Docker).
- **Sub-pixel/compositing differences:** Skia CPU vs browser GPU/Safari text hinting, Konva's `perfectDrawEnabled` group-opacity buffering (`graphic-node.tsx:28-38`, replicated with an offscreen canvas when `opacity < 1`), and `MAX_CANVAS_SIZE = 4096` (`lib/document/schema.ts:7`) CPU time on heavy photo filters/EDT outlines.

## 4. Key factual claims

- **Claim:** Editor text, tables, graphics, frame masks, and photo-effect fallback already paint directly to `CanvasRenderingContext2D`. / **Checked:** yes (read `text-node.tsx:216-247`, `table-node.tsx:76-138`, `graphic-node.tsx:13-18`, `lib/photo-effects/mask.ts:67-93`, `fallback.ts:122-174`).
- **Claim:** `@napi-rs/canvas` supports `linux-x64-gnu` and `linux-x64-musl`, `Path2D.addPath`, `DOMMatrix`, `fontKerning`, `GlobalFonts`, and fits Vercel's 250 MB limit (~13–32 MB unpacked). / **Checked:** partially via upstream docs (https://github.com/Brooooooklyn/canvas, https://vercel.com/docs/functions/limitations); **must measure** actual `VERCEL_ANALYZE_BUILD_OUTPUT=1` bundle size with `sharp` and test Alpine `3.24` runtime.
- **Claim:** `@napi-rs/canvas` `GlobalFonts` renders all 40 catalog families (`lib/fonts/catalog.ts:14-300`), including variable weights (`catalog.ts:12`), with metrics matching Chrome `measureText`. / **Checked:** no (prototype a visual diff suite against headless Chrome across all 40 families and swap to `skia-canvas`, https://skia-canvas.org/, if variable-weight matching fails).
- **Claim:** CPU `image-filters` (`lib/image-filters/shader.ts:58-137`) + `lib/photo-effects/fallback.ts:122-174` photo effects at 4096×4096 finish well within `/api/mcp`'s 60 s timeout (`app/api/mcp/route.ts:12`) and Vercel memory limits. / **Checked:** no (benchmark worst-case 4K filtered/outlined design latency and RSS in Node on 1 vCPU / 1 GB RAM).

## 5. What would change your mind

1. If a 1-day prototype shows `@napi-rs/canvas` **and** `skia-canvas` cannot match Chrome's variable-font metrics or `GlobalFonts` weight selection across the 40 catalog families.
2. If CPU image filters + photo-effect EDT at 4K routinely exceed ~10 s or OOM a 1 GB Vercel function.
3. If Orcanva plans browser-only rendering primitives (CSS/HTML foreignObject, custom WebGL shaders without CPU equivalents) — at that point, move to a dedicated glibc headless-Chromium rendering worker (Option B) rather than forcing Chromium into Alpine + Vercel serverless.

## 6. Confidence

**Medium** — high confidence in rejecting A, serverless B, and Konva-in-Node; medium overall until the 40-family font-matching, Vercel bundle, and 4K CPU filter measurements pass.
