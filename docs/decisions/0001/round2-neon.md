# Round 2, Gemini 4 Neon (same thread as its Round 1, after reading Opus's Round 1)

## 1. Strongest objections

1. **HTTP self-fetch + `StaticPage` is not "mostly plumbing" — it breaks or complicates all three runtimes.**
   - **Stdio MCP (`mcp/server.ts:1-21`):** has no running Next.js server, so requiring an HTTP render route breaks standalone local `export_png` (`mcp/tools.ts:629`).
   - **Vercel & Docker loopback traps:** a Vercel function calling its own Preview URL hits Deployment Protection (`401`) unless Protection Bypass for Automation is configured and forwarded (`x-vercel-protection-bypass`, https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation); in Docker, `SITE_URL` (`lib/site.ts:6-8`) may point to an external reverse proxy rather than `127.0.0.1:${PORT}` (`Dockerfile:45,56`).
   - **Hidden `StaticPage` render races:** `waitForImages` (`lib/editor/image-cache.ts:49-64`) reads a module-global `assetUrls` map (`image-cache.ts:31-38`) that `createStaticStore` (`components/editor/canvas/static-page.tsx:115-143`) never populates; images must be served same-origin to avoid tainting (`image-cache.ts:5-6`); and if headless WebGL2 fails, `useFilteredImage` (`hooks/use-filtered-image.ts:87-91`) silently draws an unfiltered photo with a UI toast instead of failing export.
2. **Severe deployment footprint and maintenance split.**
   - Full `@sparticuz/chromium` unpacks to ~220–240 MB (https://github.com/Sparticuz/chromium), leaving almost no headroom under Vercel's 250 MB uncompressed limit alongside `sharp` (`next.config.ts:42`) and Next.js tracing — forcing `@sparticuz/chromium-min` (runtime binary downloads + `/tmp` unpack cold starts) or Large Functions beta (https://vercel.com/docs/functions/limitations).
   - Alpine's `chromium` adds >320 MiB to the intentionally minimal plain-Alpine runner (`Dockerfile:37-41`, tested by `dockerfile.test.ts:106-112`), requires maintaining a second musl browser stack (plus unverified `aarch64`/Alpine 3.24 WebGL2), and introduces Chromium zombie/OOM lifecycle risk inside a single-process container (`Dockerfile:58`).
3. **False dichotomy on C+D:** Opus assumes sharing code leaves two painters and needs Konva in Node. In fact, `TextNode` (`text-node.tsx:216-247`), `TableNode` (`table-node.tsx:76-138`), `GraphicNode` (`graphic-node.tsx:13-18`), `drawPhoto` (`lib/photo-effects/mask.ts:67-93`), and `renderWithCanvas` (`lib/photo-effects/fallback.ts:122-174`) already paint directly to `CanvasRenderingContext2D`. Sharing those Canvas 2D painters on `@napi-rs/canvas` leaves **one** 2D painter; only the 100-line pixel/blur filter (`lib/image-filters/shader.ts:58-137`) needs a CPU port.

## 2. Claims you dispute

- **Claim:** "`renderStaticPage` first waits for fonts and images through `prepareForRender`" and "B is mostly plumbing around code that is already tested in production." / **Why disputed:** `createStaticStore` never calls `setAssetUrls`, so `waitForImages` resolves immediately with `urls = []` unless wired explicitly; `TextNode`/`TableNode` also mutate `autoWidth`/`fitRows` post-mount (`text-node.tsx:352-379`, `table-node.tsx:195-215`) with only one `requestAnimationFrame` in `prepareForRender` (`lib/export/prepare.ts:22-28`). / **How to check:** Read `lib/editor/image-cache.ts:30-66`, `components/editor/canvas/static-page.tsx:115-155`, and `lib/export/prepare.ts:16-28`.
- **Claim:** "`@sparticuz/chromium` supports WebGL through SwiftShader" and works reliably in headless serverless exports. / **Why disputed:** Unproven on current Chromium (modern versions gate SwiftShader behind `--enable-unsafe-swiftshader`, and `useFilteredImage` silently degrades to unfiltered output when `getContext("webgl2")` returns `null`). / **How to check:** Run `canvas.getContext("webgl2")` inside `@sparticuz/chromium` on Vercel and inspect `hooks/use-filtered-image.ts:87-91` and `lib/image-filters/renderer.ts:145-155`.
- **Claim:** "D ... still leaves two painters to keep in step." / **Why disputed:** Only true for layout-only D; extracting the existing Canvas 2D `sceneFunc` painters gives one shared painter across browser and Node, with only ~4 DOM references (`lib/text/canvas.ts:27,55`, `lib/photo-effects/fallback.ts:19,117`) to inject. / **How to check:** Read `components/editor/canvas/{text,table,graphic}-node.tsx` and `lib/photo-effects/{mask,fallback}.ts`.

## 3. What their answer taught you

- **Vercel's default Fluid Compute memory is 2 GB** across Hobby/Pro (https://vercel.com/docs/functions/limitations), not the 1 GB I conservatively assumed in Round 1 — giving both 4K CPU filters/EDT and Node rendering comfortable memory headroom.
- **Unbaked auto-sizing matters:** `StaticPage` runs `fitTextElement` (`lib/text/fit.ts:60`, `text-node.tsx:362`) and `fitRows` (`lib/table/ops.ts:372`, `table-node.tsx:200`) on mount; a direct Canvas 2D server renderer must explicitly run those same pure helpers before painting MCP-created designs.
- **Alpine `chromium` is ~322.5 MiB** and `@sparticuz/chromium` bundles only Open Sans (https://github.com/Sparticuz/chromium), reinforcing that even B still depends on network font loading.

## 4. Your recommendation now

**Unchanged:** use a **shared Canvas 2D renderer on `@napi-rs/canvas` (https://github.com/Brooooooklyn/canvas, Google Skia) without Konva on the server**, plus a ~120-line CPU port of `lib/image-filters/shader.ts:58-137` (which also fixes non-WebGL2 browsers in the editor) and calling `fitTextElement`/`fitRows` before painting. Porting one 100-line pixel shader is vastly cheaper and safer than shipping two Chromium builds, bloating Alpine by >320 MiB, and breaking standalone stdio MCP.

## 5. Confidence now

**Medium** (high confidence against serverless/Alpine Chromium; medium overall until a 1-day prototype verifies 40-family font metrics on `@napi-rs/canvas`/`skia-canvas` (https://skia-canvas.org/), Vercel bundle size with `sharp`, and 4K CPU filter latency at 2 GB RAM).
