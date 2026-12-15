# 0001. How to render a design to PNG on the server

- Status: **proposed, waiting on the owner's call**. Nothing is decided and no rendering code changes with this record.
- Date: 2026-12-15, `main` at `dde86a8`.
- Method: plan 08 ("let two different models decide on their own. then make them argue"), [plans/delusional/08-two-models-argue.md](../../plans/delusional/08-two-models-argue.md).

## The question

How should Orcanva render a design page to a PNG on the server (MCP `export_png` today, any server export later) so that it matches what the editor shows?

The full brief, with the facts and constraints both models got, is [0001/brief.md](0001/brief.md). In short:

- The editor draws with Konva in the browser.
- The server has a separate 378-line SVG + `sharp` renderer (`lib/export/server-png.ts`).
- It has to run on Vercel (`/api/mcp`, 60 s), in the Alpine Docker image, and in the stdio MCP server.
- Open PR #8 found that the two renderers already disagree: text came out as boxes, and rotated graphics disappeared.

## How it was run

| Step | Who | Context |
| --- | --- | --- |
| Brief | Claude Opus 5.5 (this thread, the moderator) | Facts checked in the repo before writing. Options A–D listed without pros or cons. |
| Round 1 | Claude Opus 5.5 | Fresh subagent: only the brief and a read-only `dde86a8` checkout. |
| Round 1 | Gemini 4 Neon | Fresh Ghostex thread (started by the coordinator): only the brief and a `dde86a8` checkout. |
| Round 2 | Each model, in its own Round 1 session | Shown the other's Round 1 answer. Asked for its strongest objections, the claims it disputes, what it learned, and its pick now. |
| Fact checks | The moderator | Every disputed claim that can be checked from Warchief, by reading the code, running something, or looking it up (below). |

Neither Round 1 saw the other: the Opus answer was kept out of every checkout until Neon's Round 1 was written. The four answers are kept word for word: [Opus round 1](0001/round1-opus.md), [Neon round 1](0001/round1-neon.md), [Opus round 2](0001/round2-opus.md), [Neon round 2](0001/round2-neon.md).

Audit: each adviser was asked whether this record states its own position fairly. Opus found two misstatements in this section (it had already raised the stdio cost and the WebGL2 fact in Round 1); both are corrected. Neon's audit comes with the PR review.

Caveat: the moderator is the same model family as one adviser (Opus). The brief, the fact checks and the synthesis below are Opus's work, which is why the PR that adds this record is reviewed by Neon.

## The two positions

|  | Claude Opus 5.5 | Gemini 4 Neon |
| --- | --- | --- |
| Round 1 pick | **B**: headless Chromium runs the editor's own `StaticPage` / `renderStaticPage`. Retire `server-png.ts`. | **Shared Canvas 2D painters** on `@napi-rs/canvas` (Skia), with no Konva on the server. Port the image filters to the CPU. |
| Core argument | Only a real browser gives filters, photo effects, font loading and auto-fit that match by construction. | Most of the editor already paints straight to `CanvasRenderingContext2D`. Share that code and one painter runs everywhere, in-process, with no browser. |
| Round 2 pick | B, served as an HTTP render endpoint that stdio calls. **Fallback if Chromium is ruled out: Konva ≥ 10.10 on `@napi-rs/canvas`** (Konva's own napi backend), sharing the sceneFunc painters. | Unchanged: a Konva-free shared painter, a CPU filter port, and `fitTextElement` / `fitRows` run before painting. |
| Confidence | Medium (both rounds) | Medium (both rounds) |

What the argument brought out (things neither Round 1 had):

- From Neon, against B:
  - The stdio MCP server renders in-process and has no Next server for Chromium to load. (Opus listed this as a cost in Round 1; Neon showed it matters more.)
  - `StaticPage` outside the editor doesn't wait for its images.
  - Without WebGL2, the export silently drops filters instead of failing, so B depends on SwiftShader working. (Opus had the fact in Round 1, not the risk to B.)
  - A Vercel function that loads its own Preview URL meets Deployment Protection.
- From Opus, against Neon's plan:
  - Konva also places every element: transforms, clipping and opacity buffering. A Konva-free painter has to redo all of that, and that is exactly the kind of bug PR #8 hit (a wrong rotation pivot).
  - The browser-only code to inject is far more than "about 4" calls.
  - The blur shader samples mipmaps, so a CPU port won't match without copying that.
- Common ground:
  - Both reject A (patching the SVG renderer) as permanent double maintenance.
  - Both want one painting codebase shared with the editor.
  - Both say a one-day prototype measured on the same designs should decide.
  - After Round 2, Opus's fallback (Konva on `@napi-rs/canvas`) and Neon's pick (shared painters on `@napi-rs/canvas`) differ only in whether Konva places the nodes on the server.

## Fact checks

Each disputed or load-bearing claim, checked on Warchief on 2026-12-15. "Read" means the code at `dde86a8`; "ran" means the moderator ran it; "looked up" means a primary source.

| # | Claim (who) | How checked | Result |
| --- | --- | --- | --- |
| 1 | Full `@sparticuz/chromium` leaves "almost no headroom" under Vercel's 250 MB and forces `-min` (Neon) | Ran `npm pack @sparticuz/chromium@158.0.1` (nothing executed), measured the files, and decompressed each `.br` with Node's zlib. Looked up Vercel's limits page. | **Wrong.** The package that counts toward the bundle is **76.5 MB** (`chromium.br` 73.7 MB). It unpacks into `/tmp` at run time: 221.2 MB binary + 5.1 MB SwiftShader + 3.6 MB libraries + 0.5 MB fonts ≈ **230 MB**, which isn't bundle size. Vercel's docs give full `@sparticuz/chromium` as the standard setup and `-min` only for functions over the limit. |
| 2 | `@sparticuz/chromium` does WebGL through SwiftShader (Opus); modern Chromium gates SwiftShader behind a flag (Neon) | Grepped the packed build; looked up its README. | **Both partly right.** The default args include `--use-gl=angle`, `--use-angle=swiftshader`, `--enable-unsafe-swiftshader` and `--ignore-gpu-blocklist`, so the flag is set by default. Whether `getContext("webgl2")` really works on Vercel is **not checked** (needs a deployment). The npm package is **x64 only**; arm64 needs `-min`. |
| 3 | Alpine `chromium` is about 322 MiB (Opus); about 350–500 MB (Neon) | Looked up pkgs.alpinelinux.org for v3.24, the image's release. | **322.3 MiB** installed on x86_64 and **305.1 MiB** on aarch64 (158.0.8127.107-r0, 72 dependencies). Neon's range is too high. Either way it's a large jump for the plain-Alpine runner. |
| 4 | `@napi-rs/canvas` ships musl and arm64 binaries, 13–32 MB (Neon) | Looked up the npm registry (`optionalDependencies`, `dist.unpackedSize`, v1.2.1). | **Right on targets, low on size.** linux-x64-gnu 35.9 MB, linux-x64-musl 32.2 MB, linux-arm64-musl 28.2 MB (also arm64-gnu, darwin, win32). For scale, sharp's libvips is 18.9 MB. |
| 5 | Konva 10.9.0 (the repo's) has no napi backend; 10.10+ does (Neon); Konva on `@napi-rs/canvas` is supported upstream (Opus) | `node_modules/konva/lib`; ran `npm view konva@<v> exports`. | **Both right.** 10.9.0 exports `canvas-backend` and `skia-backend`. 10.10.0 adds `napi-backend`, with `@napi-rs/canvas ^1.1.0` as an optional peer. Latest is 10.14.0. |
| 6 | librsvg doesn't support the CSS `clip-path="inset(...)"` that `server-png.ts:179` writes (Neon; Opus accepted it unchecked) | Ran: rendered an 80×80 red square with `clip-path="inset(0 round 30)"` through the repo's sharp 0.35.5 (librsvg 2.63.2), with a real `<clipPath rx=30>` as the control. | **Right.** With the inset, the corner pixel stays red (`255,0,0`). The control clips it to white (`255,255,255`). **Images with rounded corners come out square from `export_png` today.** |
| 7 | Only about 4 `document.*` calls need injecting for a shared painter (Neon); 29 browser-only calls in 10 files (Opus) | Ran grep over the non-test files in `lib/text`, `lib/fonts`, `lib/photo-effects` and `lib/image-filters`. | **Neon is wrong; Opus is close.** There are **25** runtime call sites (`document.`, `window.`, `new FontFace`, `requestAnimationFrame(`) in **11** files, and 90 lines that use browser-only globals or types in 24 files. |
| 8 | `renderStaticPage` waits for fonts and images, so B is "mostly plumbing" (Opus); `StaticPage` never fills the asset-URL map, so images aren't awaited (Neon) | Read `lib/editor/image-cache.ts:31-64`, `static-page.tsx:115-152`, and the callers of `setAssetUrls`. | **Neon is right.** Only `hooks/use-asset-url-sync.ts` calls `setAssetUrls`, and only the editor (`editor.tsx:72`) uses it. `createStaticStore` doesn't. Outside the editor, `resolveAssets` is null, so `waitForImages` waits on nothing. A render route has to wire this up itself. |
| 9 | Without WebGL2, the photo is drawn unfiltered and the export doesn't fail (Neon) | Read `lib/image-filters/renderer.ts:372-382` and `hooks/use-filtered-image.ts:87-91`. | **Right.** `renderFilter` returns false; the hook calls `warnUnsupported()` and keeps the unfiltered image. |
| 10 | The stdio MCP server has no Next server; `export_png` renders in-process (Neon) | Read `mcp/server.ts` and `mcp/store.ts:531-532`. | **Right.** `pnpm mcp` runs `createServer()` over stdio with `.env.local`. `exportPage` (`mcp/store.ts:523`) calls `renderPagePng` directly. For B, stdio would need a hosted render endpoint and a token for it. |
| 11 | Konva places every element (Group with x, y, rotation and opacity; frame `clipFunc`; `Konva.Image`; `perfectDrawEnabled` on graphics) (Opus) | Read `element-node.tsx:250-258`, `frame-node.tsx:45`, `photo-node.tsx:45-50`, `graphic-node.tsx:35`. | **Right.** A Konva-free server painter has to reproduce each of these. |
| 12 | The blur samples mipmaps (Opus) | Read `lib/image-filters/shader.ts:133` (`textureLod`) and `renderer.ts:258` (`generateMipmap`). | **Right.** A CPU port must copy the mip filtering or its blur will look different. |
| 13 | Text and tables auto-fit after mount, so a server painter must run the same helpers first (Neon) | Read `text-node.tsx:353-362` (`fitTextElement`), `table-node.tsx:201-209` (`fitRows`), and `lib/export/prepare.ts` (a single `requestAnimationFrame` after the preparers). | **Right.** |
| 14 | Google Fonts serves faces sliced by `unicode-range`, so Node needs whole font files (Neon) | Read `lib/fonts/loader.ts:17,85`. | **Right.** The loader parses `unicode-range` and asks for the subset that matches the text. |
| 15 | `server-png.ts` has a table stripe-parity bug (Neon; Opus accepted it unchecked) | Read `server-png.ts:244-255` against `lib/table/layout.ts:38-52`. | **Right, when the header is off.** The editor stripes body rows 1, 3, 5…; the server stripes rows 2, 4…. With a header they agree. Also, a `null` stripe fill gives the server no fill, where the editor uses the table's fill. Found by reading, not rendered. |
| 16 | A Vercel function that loads its own Preview URL meets Deployment Protection (Neon) | Looked up Vercel's "Protection Bypass for Automation" page. | **The mechanism is real**: the `x-vercel-protection-bypass` header and the automatic `VERCEL_AUTOMATION_BYPASS_SECRET`. Whether this project protects its Previews is **not checked** (no Vercel access from here). |
| 17 | Vercel memory is 2 GB by default (Opus; Neon took it up in Round 2) | Looked up Vercel's limits page. | **Right**: 2 GB / 1 vCPU default. Hobby's maximum is 2 GB; Pro's is 4 GB / 2 vCPU. Function duration can go to 300 s, but the repo sets 60 s on `/api/mcp`. |

Totals: 17 rows checked. **11 confirmed** (rows 5, 6, 8–15 and 17). **4 partly right** (rows 2, 3, 4, 16). **2 wrong** (rows 1 and 7, both Neon's). Row 8 also shows that Opus's "mostly plumbing" was wrong, and row 3 that Neon's size range was too high.

Not measurable from here, and these are what decide between the remaining options:

- Cold and warm `export_png` time for B on a Vercel Preview.
- Whether WebGL2 works in `@sparticuz/chromium` on Vercel, and in Alpine Chromium on x86_64 and aarch64.
- Whether Skia text metrics from `@napi-rs/canvas` match Chrome's across the 40 catalog families, including variable weights.
- CPU filter and photo-effect time and memory at 4096 × 4096 on 1 vCPU / 2 GB.
- How close SwiftShader's output is to GPU output for the filter shaders.

## Options for the owner

Both models advise against **A** (extending `server-png.ts`). Rows 6 and 15 add two user-visible differences it has today that nobody had reported: rounded image corners and stripe rows.

| Option | For | Against (checked facts in brackets) |
| --- | --- | --- |
| **B**: headless Chromium runs `StaticPage` | Filters, effects, fonts and fit match by construction. | Docker image grows by about 305–322 MiB [3]. x64-only npm build, arm64 needs `-min` [2]. Stdio needs a hosted endpoint and a token [10]. The render route must wire up asset loading [8]. Filters silently drop without WebGL2 [9]. Cold start not measured. |
| **Konva ≥ 10.10 on `@napi-rs/canvas`**, sharing the sceneFunc painters (Opus's fallback) | In-process everywhere, stdio included [10]. Konva keeps transforms, clips and opacity the same on both sides [11]. musl and arm64 binaries are about 28–36 MB [4]; the napi backend is upstream [5]. | Needs a Konva upgrade from 10.9.0 [5]. 25 browser-only call sites to inject [7]. A CPU filter port with mip-matching blur [12]. Fonts as whole files [14]. Text metrics not measured. |
| **Konva-free shared Canvas 2D painters** on `@napi-rs/canvas` (Neon's pick) | Same in-process benefits. No Konva on the server. | Everything in the row above, plus reimplementing Konva's transform stack, clipping and opacity buffering by hand [11], which is the class of bug PR #8 fixed. |

Moderator's synthesis (Claude Opus 5.5, so not neutral): the fact checks removed B's main deployment objection (bundle size, row 1), but added two real costs to it (stdio, row 10; asset wiring, row 8). They also confirmed Opus's main objection to the Konva-free painter (row 11). The option that survives both rounds' objections best is **Konva ≥ 10.10 on `@napi-rs/canvas`**, with B kept as the fallback if Skia's text metrics or the CPU filters fail. That is a hypothesis for a prototype, not a verdict.

What the owner decides:

1. **Whether to prototype before choosing.** Both models recommend it. A one-day spike per candidate, rendering the same set of test designs, judged on:
   - Pixel difference against the browser export.
   - Cold render time on a Vercel Preview.
   - Bundle size.
   - Whether it runs in Docker and in stdio.
2. **Which candidates the spike covers**: B, Konva on `@napi-rs/canvas`, or both.
3. **PR #8 in the meantime.** It is approach A, and both models advise against building on A. But it fixes text that renders as boxes today. Merging it as a stopgap is a separate call; this record doesn't make it.

## Follow-ups (not done here)

- `export_png` ignores rounded corners on images (row 6), and stripes headerless tables differently from the editor (row 15). Both are on `main` today. They are small to fix inside A, and any later renderer has to get them right.
- Whatever gets picked, add a parity check: render a fixed set of test designs both ways and compare pixels. Without it, the next divergence will only be found by users, as PR #8's were.
