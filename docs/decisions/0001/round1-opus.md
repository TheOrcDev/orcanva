# Round 1, Claude Opus 5.5 (fresh session, brief only, read-only checkout at dde86a8)

1. **Recommendation:** Use approach B. Render server-side PNGs in headless Chromium by loading a small, token-gated internal route that mounts the editor's existing `StaticPage` and calls `renderStaticPage`. Use `puppeteer-core` with `@sparticuz/chromium` on Vercel and Alpine's `chromium` package in Docker. Retire `lib/export/server-png.ts` instead of extending it as PR #8 does.

2. **Why**
   - **The editor's drawing is far richer than the SVG renderer, and most of it can't be ported to sharp cheaply.** The schema and editor support image adjustments (brightness, blur and others) written as WebGL2 shaders (`lib/image-filters/renderer.ts`). Photo outlines and shadows also use WebGL2, with a 2D fallback (`lib/photo-effects/`). Text has six effects (`lib/text/effects.ts`), curved text, rich-text marks, auto-fit and gradient fills. Tables have their own layout and grid lines. `server-png.ts` handles none of this. It even guesses line breaks with a fixed glyph width (`AVERAGE_GLYPH_EM = 0.55`). PR #8 would add a third text engine (opentype.js) and still miss the shaders. Approach A means rewriting every feature twice, permanently.
   - **The repo already has a browser renderer built for this job.** `components/editor/canvas/static-page.tsx` says it draws a document "read-only through the editor's own nodes … so photos, filters, photo effects, text effects and graphics look exactly as they do in the editor and in downloads". `renderStaticPage` first waits for fonts and images through `prepareForRender`. B is mostly plumbing around code that is already tested in production. Only a real browser runs the WebGL2 filters: `@sparticuz/chromium` supports WebGL through SwiftShader.
   - **C and D are larger and riskier than they look.** The editor nodes are React client components. Their measuring and loading depend on the browser (`document.createElement("canvas")`, `document.fonts.check` in `lib/text/canvas.ts`, FontFace loading, WebGL2). Neither skia-canvas nor node-canvas has WebGL, so filtered photos would still come out wrong. D (a shared layout step) is partly in place already (`lib/text/layout`, `lib/table/layout`, `lib/graphics/draw`), but it still leaves two painters to keep in step.

3. **What you give up**
   - **Docker image size.** Alpine's `chromium` is about 322 MiB installed. The image is currently plain Alpine with only Node, so this is a big jump. A build flag or a separate `-render` image tag could keep the slim image for people who don't need server export.
   - **Two Chromium builds to maintain.** Sparticuz's build targets Amazon Linux on x64 and won't run on musl. Docker needs the distro build, and arm64 needs checking.
   - **Speed and memory.** Expect a slower cold start: unpacking Chromium plus loading the editor bundle takes seconds (not measured). Memory needs about 1.6 GB (Sparticuz recommendation; Vercel's default is 2 GB). Each export costs more CPU than sharp.
   - **The renderer must load the app over HTTP.** Hosted, the function calls its own deployment. The stdio MCP would need a running Orcanva URL plus a local Chrome, or would have to call a hosted render endpoint.
   - **New security surface.** The render route needs a short-lived token, and the browser should block every request except the app's own origin, asset storage and font hosts.
   - **Fonts still load over the network** through the editor's loader, so font CDN outages hit exports.

4. **Key factual claims**
   - Claim: `server-png.ts` ignores filters, photo effects, text effects, curve, marks and fit / Checked: yes (read the file and grepped the schema fields in `lib/document/schema.ts`).
   - Claim: image filters are WebGL2-only with no 2D fallback, while photo effects have a 2D fallback / Checked: yes (`renderFilter` in `lib/image-filters/renderer.ts` returns false without WebGL2; `lib/photo-effects/fallback.ts` exists).
   - Claim: `StaticPage`, `renderStaticPage` and `PageRenderHost` already render any document off screen with the editor's nodes / Checked: yes (read `static-page.tsx` and `lib/export/prepare.ts`).
   - Claim: text measuring depends on the DOM / Checked: yes (`lib/text/canvas.ts`).
   - Claim: Konva 10 ships Node backends for `canvas` and `skia-canvas` (optional peer dependencies), but neither offers WebGL / Checked: yes (`node_modules/konva/lib/*-backend.js` and the package.json peers). That neither has WebGL is from their documentation, not tested.
   - Claim: Vercel functions allow 250 MB uncompressed (5 GB "large functions" beta), 2 GB default memory, and recommend puppeteer-core with `@sparticuz/chromium` / Checked: yes (vercel.com/docs/functions/limitations).
   - Claim: `@sparticuz/chromium` is x64, targets Amazon Linux, doesn't support musl, supports WebGL via SwiftShader, and bundles only Open Sans / Checked: yes (its GitHub README).
   - Claim: Alpine `chromium` is 322.5 MiB installed (x86_64, edge) / Checked: yes (pkgs.alpinelinux.org). Not checked for aarch64 or for Alpine 3.24 specifically.
   - Claim: an end-to-end render fits well within 60 s on Vercel / Checked: no. A prototype route on a Preview deployment, timing a cold and a warm `export_png`, would show this.
   - Claim: SwiftShader output for the filter shaders matches GPU output closely enough / Checked: no. Compare the browser export and the server export for a filtered photo, pixel by pixel.

5. **What would change my mind**
   - A Preview prototype showing cold renders above about 20 s, or out-of-memory failures at 2 GB.
   - The owner deciding the Docker image must stay small and without Chromium, with no opt-in variant.
   - The owner accepting that server export may skip image filters. In that case I'd pick C+D: pull the sceneFunc painting out of the components into `lib/render/*`, run it through Konva on skia-canvas with the catalog fonts registered, and write a CPU version of the adjust/blur shaders. That stays in-process and small, but it's a larger refactor.
   - Evidence that most `export_png` use is simple designs where a "good enough" render is acceptable.

6. **Confidence:** Medium. The direction (one renderer, the editor's own) is high confidence; whether it runs well enough on Vercel and in Docker is unmeasured.
