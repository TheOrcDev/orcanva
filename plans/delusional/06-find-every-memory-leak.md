# 06. find every memory leak

Status: done (slice 1: the font-box and colour caches, PR #22; slice 2: the decoded-image cache, PR #23; closing audit and Result, this PR)

Fit: partial (static leak audit and Node heap soak tests for pure modules & MCP work locally; live-editor browser heap soaks require `.env.local` + Postgres/R2 + Playwright)

## Measured baseline

- Metric:
  - Live browser editor heap growth across repeated open/edit/export/close rounds and live server RSS soak: **not measurable** on this machine.
    - What would make it measurable: `.env.local` with test Neon Postgres + R2/MinIO storage credentials (so `/design/[id]` boots with real data), plus a headless Chromium/Playwright soak script taking CDP `HeapProfiler` / `Performance.getMetrics` snapshots across 20+ rounds after warm-up.
  - Static resource-lifecycle & unbounded-cache inventory across all 521 non-test `.ts`/`.tsx` files (measured directly):
    - **7 unbounded module-level caches that never evict:**
      1. `lib/editor/image-cache.ts`: `cache` (`Map<string, Promise<HTMLImageElement>>`) and `loaded` (`Map<string, HTMLImageElement>`) — retains decoded full-resolution `HTMLImageElement` bitmaps forever across design switches and edits.
      2. `lib/graphics/catalog.ts`: `shards` (`Map<number, Promise<Shard>>`) and `loaded` (`Map<string, GraphicEntry>`) — keeps every fetched graphic shard and entry in memory for the tab's lifetime.
      3. `lib/fonts/loader.ts`: `registrations` (`Map<string, Promise<void>>`), `registeredFonts`, `previews` (`Map<string, Promise<string>>`) — bounded by catalog size (~40 fonts) unless preview URLs/fonts grow.
      4. `lib/text/canvas.ts`: `fontBoxes` (`Map<string, FontBox>`) — grows with every distinct `(font, weight, style, size)` combination measured.
      5. `lib/photo-effects/color.ts`: `resolved` (`Map<string, Rgba>`) — unbounded map keyed by arbitrary color strings (color-picker scrubs can insert thousands of entries).
      6. `mcp/graphics.ts`: `shards` (`Map<number, Promise<Shard>>`) — long-running MCP server process caches shards forever.
      7. `lib/ai/worker.ts`: `models` (`Map<ModelId, Promise<LoadedModel>>`) — unloads _other_ heavy models when loading a new heavy one, but keeps the last heavy ONNX/WebGPU model resident forever with no idle disposal timer.
    - **Already bounded (verified):** `lib/image-filters/renderer.ts` caps `textures` at `MAX_TEXTURES = 6` with `gl.deleteTexture`, and `lib/editor/history.ts` caps undo stack at `HISTORY_LIMIT = 100`.
    - **Event listeners:** `41` `addEventListener` vs `36` `removeEventListener`; **4 files** register listeners without removing them (`lib/ai/client.ts` 2/0, `lib/ai/worker.ts` 1/0, `lib/image-filters/renderer.ts` 1/0, `lib/webmcp/register.ts` 1/0).
    - **Animation frames:** `5` `requestAnimationFrame` vs `2` `cancelAnimationFrame` (`lib/export/prepare.ts` 1/0, `lib/photo-effects/scheduler.ts` 1/0, `components/editor/comments/comment-pins.tsx` 2/1).
    - **Object URLs:** `7` `createObjectURL` vs `13` `revokeObjectURL` across 7 files (every file calls `revokeObjectURL`, though error/unmount/rapid-retrigger paths need verification).
    - **Timers & observers:** `3` `setInterval` / `3` `clearInterval`; `21` `setTimeout` / `25` `clearTimeout`; `4` `ResizeObserver` in 4 files.
- Value: Runtime heap growth **not measurable** here; static audit found **7 unbounded caches**, **4 unmatched `addEventListener` files**, and **3 unmatched `requestAnimationFrame` files**.
- Command or tool that produced it:
  - Python static scanner over all non-test `.ts`/`.tsx` files (`createObjectURL`, `revokeObjectURL`, `addEventListener`, `removeEventListener`, `setInterval`, `setTimeout`, `ResizeObserver`, `requestAnimationFrame`, `cancelAnimationFrame`, module-level `new Map`/`new Set`)
  - Direct reads of `lib/editor/image-cache.ts`, `lib/image-filters/renderer.ts`, `lib/graphics/catalog.ts`, `lib/fonts/loader.ts`, `lib/ai/client.ts`, `lib/ai/worker.ts`, and `lib/editor/history.ts`
- Machine and input: Linux `7.3.6-17-omarchy` x86_64, clean checkout at `4861ae4`.
- Date measured: 2026-12-14

## Delusional target

The prompt taken literally (100x, half, every, zero):

Find and eliminate **every** memory leak across the browser editor, WebGL2 renderers, AI Web Worker, Realtime subscriptions, and long-running MCP server (`0 B` steady-state heap growth from round 2 onward).

Where the target is real, and where it is not (one or two lines):

Finding and fixing unbounded module caches, missing listener/RAF cleanups, and Node-side leaks in `lib/` and `mcp/` with `--expose-gc` soak tests is **real right now**. Proving zero leaks in live browser Konva stages, WebGL2 contexts, Neon Realtime sockets, and ONNX WebGPU workers is **not measurable** here until `.env.local` + Postgres/R2 + Playwright are available.

## Likely real gain

- **Estimated:** Eliminates concrete unbounded growth in long-lived editor tabs and MCP processes — bounding `lib/editor/image-cache.ts` (LRU eviction + cleanup on design unmount), `lib/photo-effects/color.ts` (LRU cap), `lib/text/canvas.ts` (`fontBoxes` cap), `lib/graphics/catalog.ts` & `mcp/graphics.ts` (bounded shard LRU), adding idle disposal for heavy ONNX models in `lib/ai/worker.ts`, and fixing listener/RAF/objectURL edge leaks — backed by Node soak tests now and a ready-to-run Playwright soak script for live environments.

## Steps

1. **Build repeatable Node heap soak tests (local, no secrets needed).** Run under `node --expose-gc` across 10 rounds (comparing round 2 vs round 10 so warm-up is excluded) exercising:
   - `lib/editor/store.ts` + `lib/collab/sync-state.ts` + `lib/collab/outbox.ts` (1,000 edit/undo/remote-merge cycles)
   - `lib/photo-effects/color.ts` (10,000 unique color strings — demonstrates unbounded `resolved` Map growth!)
   - `lib/graphics/catalog.ts` & `mcp/graphics.ts` (repeated shard loads)
   - `lib/export/pdf.ts` & `lib/export/zip.ts` (repeated multi-page exports)

   Record exact `heapUsed` at start, after round 2, and after round 10.

2. **Audit and fix all 7 unbounded module caches.** Introduce a tiny shared LRU helper (or bounded Map eviction) for `lib/editor/image-cache.ts` (plus a `clearImageCache()` / eviction hook when switching designs), `lib/photo-effects/color.ts`, `lib/text/canvas.ts`, `lib/graphics/catalog.ts`, and `mcp/graphics.ts`. Add idle timeout disposal (or explicit `disposeWorker()` on unmount) in `lib/ai/worker.ts` & `lib/ai/client.ts`.
3. **Audit and fix listener, RAF, objectURL, and WebGL lifecycle edge cases.** Inspect the 4 unmatched `addEventListener` files (`lib/ai/client.ts`, `lib/ai/worker.ts`, `lib/image-filters/renderer.ts`, `lib/webmcp/register.ts`), the 3 `requestAnimationFrame` files (`lib/export/prepare.ts`, `lib/photo-effects/scheduler.ts`, `components/editor/comments/comment-pins.tsx`), all 7 `createObjectURL` files (verify rapid-change and unmount revocation), and `lib/photo-effects/renderer.ts` + `lib/image-filters/renderer.ts` WebGL buffer/program cleanup on context loss.
4. **Re-run Node heap soak tests and add unit regression tests.** Prove round-2-to-round-10 growth drops to flat (`<= 0` or bounded constant) on every fixed cache/module, and keep a fast unit test that fails on the old unbounded code.
5. **Write a documented Playwright browser soak script (for when `.env.local` is available).** Provide a reproducible script + exact instructions to measure Chromium JS heap & GPU/canvas memory over 20 open/edit/filter/export/close rounds once DB/storage credentials exist, and clearly list browser/WebGL/Realtime paths as **still unmeasured** in the final report.

## Risks and guardrails

- Risk: Evicting `HTMLImageElement`s from `image-cache.ts` that are still drawn on an active Konva stage can cause flicker or extra fetches; disposing an AI model mid-inference would crash an in-flight job.
- Guardrail (from `references/06-find-every-memory-leak.md`):
  - Compare heap growth from **round 2 onward** so one-time warm-up is never mistaken for a leak.
  - Identical input and identical round count before and after.
  - Never hide a leak with a higher limit, a restart, or a dead cache.
  - Every leak fix gets a unit test or soak check that **fails on the old code**.
  - Explicitly state what was measured (Node pure/MCP paths) and what was NOT measured (live browser Konva/WebGL/Realtime/AI paths pending `.env.local`).
- Rollback: One commit per cache/lifecycle fix; revert cleanly if any cache hit-rate or redraw regression appears.

## Effort

**M** — Concrete static targets are already mapped; writing bounded LRU eviction, cleanup hooks, and Node `--expose-gc` soak tests is well-scoped, while browser soak measurements are cleanly separated as a follow-up requiring `.env.local`.

## Proof to show when done

- Before: Round 2 → Round 10 Node `heapUsed` numbers (showing climbing heap on unbounded caches like `photo-effects/color.ts` and `mcp/graphics.ts`) + static inventory of 7 unbounded caches and 4 unmatched listener files.
- After: Same Node soak commands showing flat heap from round 2 to round 10, plus static inventory showing all targeted caches bounded and listeners/RAFs cleaned up.
- Test that fails on the old code: Unit/soak tests proving cache size stays bounded under 10k distinct keys and `revokeObjectURL`/listener/RAF cleanup fires on unmount/cancel — verified to fail on `4861ae4`.
- Reviewer (different model) and findings: Opposite model family (Claude Opus 5.5 ↔ Gemini 4 Neon) verifies LRU eviction cannot drop in-use images/models and independently re-runs the soak tests.

## Ledger

### Slice 1: the caches keyed by free-form input

Re-measured at `b8f9fa2` (latest `main`). Each of the 7 caches the baseline called unbounded was read for what its keys can be:

| Cache | Keys | Verdict |
| --- | --- | --- |
| `lib/text/canvas.ts` `fontBoxes` | the whole CSS font, **size included**; auto-fit's search and corner-scaling measure a new size at almost every step | **grows without bound**: fixed here |
| `lib/photo-effects/color.ts` `resolved` | any CSS colour that isn't hex (hex skips the cache, and the pickers store hex) | **grows without bound**, slowly in practice: fixed here |
| `lib/graphics/catalog.ts` `shards`, `loaded` | shard number, graphic id | bounded by the catalog's size: not a leak |
| `mcp/graphics.ts` `shards` | shard number | bounded by the catalog: not a leak |
| `lib/fonts/loader.ts` `registrations`, `registeredFonts`, `previews` | font family | bounded by the font catalog: not a leak |
| `lib/editor/image-cache.ts` `cache`, `loaded`, `assetUrls` | image URL | grows with every distinct image opened in the tab, as decoded bitmaps: real, and the largest. Evicting needs care so in-use images don't flicker; next slice |
| `lib/ai/worker.ts` `models` | model id | one heavy model stays loaded by design (others are unloaded): an idle-disposal question, not growth; later slice |

The baseline's claim that "colour-picker scrubs can insert thousands of entries" doesn't hold: `effectRgba` returns hex without touching the cache.

**Soak.** `node --expose-gc --import tsx scripts/soak-caches.ts` runs the real modules with a stand-in canvas. Each of 10 rounds measures 10,000 font sizes no earlier round used and resolves 10,000 CSS colours, and the heap is read after a full GC. Growth is compared from round 2 to round 10, so warm-up isn't counted. Each run was done twice, with the same numbers both times.

|  | `heapUsed` round 2 | round 10 | growth, round 2 → 10 |
| --- | --- | --- | --- |
| `main` at `b8f9fa2` | 12.46 MB | 32.97 MB | **20.52 MB** (80,000 new keys) |
| this branch | 7.03 MB | 7.04 MB | **0.01 MB** |

**Fix.** `lib/lru.ts` is a least-recently-used map of a fixed size. `fontBoxes` keeps 512 fonts and `resolved` keeps 256 colours. A miss costs one `measureText`, or a one-pixel canvas read, so nothing a user sees changes; the cache only stops holding fonts and colours no longer in use.

**Tests that fail on `b8f9fa2`.** Both fail with "expected to be called 1 times, but got 0 times":

- `canvasMeasurer.fontBox > forgets the fonts it measured longest ago`: after 5,000 new sizes, the first is measured again.
- `effectRgba > forgets the colours it read longest ago`.

Guard tests (pass on both): a font or colour in use is measured once; hex skips the canvas; `lib/lru.test.ts`.

After Neon's review of PR #22 (PASS, 2 minor), both findings were fixed in the same PR:

- **F1:** the soak's colours wrapped after 65,536 steps, because blue was fixed at 7, so main was measured on fewer distinct colours than claimed. Blue now carries the third byte, and all 80,000 colours are unique. Re-measured twice each: main grows **20.52 MB** (it was 14.82 MB with the wrapping keys), and this branch grows 0.01 MB.
- **F2:** `lib/lru.test.ts` now pins two behaviours:
  - Overwriting a key makes it the newest (two keys).
  - A stored `undefined` is refreshed when read.

  Each test fails on its seeded break: `set` without `entries.delete(key)`, and `get` treating a stored `undefined` as missing (1 failed | 3 passed each).

**Not in this slice.**

- `image-cache.ts` and the AI model's idle disposal (step 2).
- Listener, animation-frame, object-URL and WebGL lifecycles (step 3).
- The store, collab and export soaks (step 1).
- The browser soak script (step 5).
- Runtime heap in the live editor stays **not measurable** here: there's no `.env.local`, database or storage.

Measured after (this branch): 2 of 7 listed caches fixed, 3 shown bounded, 2 left for later; 129 test files (1,194 tests), all passing; `lib/` lines covered 68.65%.

### Slice 2: the decoded-image cache

Measured at `728e2e2` (latest `main`). `lib/editor/image-cache.ts` keeps one decoded `HTMLImageElement` per image URL, in `cache` (the load's promise) and `loaded` (the image), and never removes one unless its load fails. Every caller (photo node, crop overlay, image filters, photo effects, magic eraser, the export preloader) takes its URL from the editor's `assets`. For a signed-in viewer those are their **whole upload library** plus the design's own (`app/design/[id]/page.tsx`), and version previews and templates add to them. So the editor's assets don't say which images the open design uses; its pages do.

**Soak.** `node --expose-gc --import tsx scripts/soak-images.ts`. A signed-in viewer owns 10 designs of 20 photos each, so the editor's assets are a library of 200. Each round opens the next design in a real editor store, wired as the editor wires it, draws its 20 photos and closes it. Images are a stand-in holding 256 KB, about what a 256×256 decoded bitmap takes (Node has no `Image`). Memory is the JS heap plus array buffers, read after a full GC, compared from round 2 to round 10. Code from before this fix runs with the wiring its hook had (every asset to `setAssetUrls`). Each was run twice with the same numbers.

|  | heap + array buffers, round 2 | round 10 | growth, round 2 → 10 |
| --- | --- | --- | --- |
| `main` at `728e2e2` | 23.91 MB | 64.02 MB | **40.11 MB** (160 new photos, all kept) |
| first cut, `880b643` | 23.89 MB | 64.01 MB | **40.12 MB** (the library was pinned) |
| this branch | 19.11 MB | 19.17 MB | **0.06 MB** |

**Fix.**

- `setAssetUrls` is only the assetId → URL lookup again, for every asset the editor knows. Exports still find a library photo.
- Images stay decoded only while something pins them, by owner:
  - `"editor"`: the URLs of the photos the open design's pages use, every page and hidden ones included (`watchEditorImages` in `lib/editor/editor-images.ts`, re-pinned when assets, pages or the page on screen change, unpinned when the editor closes).
  - `version:<id>`: a version preview's photos while it's on screen (`holdImages`).
- Of everything not pinned, the 16 used most recently stay, so going back to the last design is quick; older ones are dropped from both maps. The trim runs when a decode finishes and whenever pins change.
- Reading an image (`getLoadedImage`, or `loadImage` on a cached URL) marks it as used. Only decoded images are dropped, never a load in flight. Dropping the cache's reference never blanks a picture on screen: a mounted node holds its own element, and a remount decodes again from the browser's HTTP cache.

**Tests.** `lib/editor/image-cache.test.ts` (8) and `lib/editor/editor-images.test.ts` (6, a real editor store).

- On `728e2e2`, the first cut's 6 cache tests gave **2 failed | 4 passed (6)**:
  - `forgets decoded images of designs no longer open past the limit`: main kept 40, not 16.
  - `keeps the closed-design images used most recently`: main kept all 20.
- On `880b643` (with its hook's wiring in place of `editor-images.ts`), these fail on behaviour:
  - `doesn't keep an image decoded just because its URL is known`: 40 kept, not 16.
  - `keeps the design's photos decoded, not the viewer's whole library`: 40 library photos kept, not 16.
  - `lets a photo go once no page uses it`, and `lets the design's photos go when the editor closes`.
  - 5 more fail only because `pinImages` didn't exist yet.
- Guards: the open design is kept however many photos it has; a closed design under the limit is kept whole; a load in flight is never dropped; a failed load can be tried again; exports find every asset's URL; another page's photos stay; a version preview's stay until it closes.

Seeded breaks of the fix, each caught (tests failing, of 13; the last two of 14):

| Break                                               | Failing |
| --------------------------------------------------- | ------- |
| No pinning                                          | 7       |
| Dropping in-flight loads                            | 4       |
| Keeping the promise when dropping the image         | 1       |
| No refresh on read                                  | 1       |
| No trim when pins change                            | 1       |
| Pinning every asset the store knows (the first cut) | 2       |
| Pinning only the page on screen                     | 1       |
| Re-pinning only when assets change                  | 1       |
| No unpin when the editor closes                     | 1       |
| Lookup holding only what pages use                  | 1       |
| A preview hold that pins nothing                    | 1       |
| A new pin keeping the owner's old ones              | 3       |
| Unpinning one owner with `pins.clear()`             | 1       |
| Unpinning one owner's URLs from every owner         | 1       |

The guard "a closed design that fits under the limit" was added after a first cut sliced with a negative count and dropped images under the limit; it fails on that cut.

After Neon's review of PR #23 (NOT PASS: 1 major, 1 minor), both findings were fixed in the same PR:

- **F1 (major):** the first cut pinned every asset the editor knows, and for a signed-in viewer that is their whole library, so switching between their own designs evicted nothing (Neon: 40.06 MB on `880b643` with 200 library photos). Pins now come from what the pages use, plus a mounted version preview. The soak now uses the signed-in shape and shows the first cut at 40.12 MB.
- **F2 (minor):** the first cut's tests on `728e2e2` are 2 failed | 4 passed (6), not "2 failed | 3 passed".

Neon's re-review at `c46efe5` (PASS, 1 minor; it re-ran the soak independently: 40.11, 40.12 and 0.06 MB) found no test for two owners pinning one URL, so `unpinImages` calling `pins.clear()` would have passed every test: closing a version preview would have unpinned photos the editor behind it still draws. `keeps a photo two owners pin when one of them lets go` covers it, and fails on both `pins.clear()` and on dropping the owner's URLs from every owner (1 failed | 13 passed each).

**Not in this slice.**

- How much memory a browser really spends on a decoded image (it can discard decoded data itself) stays **not measurable** here: there's no `.env.local`, database or storage for the live editor.
- The AI model's idle disposal (step 2); listener, animation-frame, object-URL and WebGL lifecycles (step 3); the store, collab and export soaks (step 1); the browser soak script (step 5).

Measured after (this branch): 3 of 7 listed caches fixed, 3 shown bounded, 1 left (the resident AI model); 131 test files (1,208 tests and 1 expected fail), all passing; `lib/` lines covered 69.21%.

### Closing audit: what's left after slice 2

Re-checked at `fe93207` (latest `main`), to decide whether another slice is worth it. Only a measured leak would be.

**Store soak (step 1).** `node --expose-gc --import tsx scripts/soak-store.ts`: a design of 20 photos in a real editor store. Each of 10 rounds makes 1,000 edits (moving a photo), then undoes 50 and redoes them. No server confirms the writes, so the queue of unsent writes is at its largest.

| Run | `heapUsed` round 2 | round 10 | growth, round 2 → 10 |
| --- | --- | --- | --- |
| `main` at `fe93207`, three runs | 13.16 / 13.02 / 13.00 MB | 13.22 / 13.07 / 13.07 MB | **0.06 / 0.05 / 0.07 MB** over 8,000 edits |
| Same, undo history uncapped (`HISTORY_LIMIT` 1,000,000, not committed) | 14.69 MB | 21.18 MB | **6.49 MB** |

So the soak does see growth when there is some, and as shipped the store is flat. Unsent writes stay at 20, one per photo: they're keyed by element, not by edit.

**The rest of the baseline's list, read one by one:**

| Baseline item | What it is | Verdict |
| --- | --- | --- |
| `lib/ai/client.ts`, 2 listeners, 0 removed | on the one worker per tab; a crashed worker is terminated and dropped with them | not a leak |
| `lib/ai/worker.ts`, 1 listener | the worker's own `message` handler, for its whole life | not a leak |
| `lib/image-filters/renderer.ts`, 1 listener | `webglcontextlost` on each renderer's own canvas, dropped with it | not a leak |
| `lib/webmcp/register.ts`, 1 listener | `abort` on the registration's signal, `{ once: true }` | not a leak |
| `lib/export/prepare.ts`, 1 frame, 0 cancelled | one frame per export, awaited | not a leak |
| `lib/photo-effects/scheduler.ts`, 1 frame | one frame per flush while work is queued; owners are dropped when done, held, released (on unmount too) or after 120 tries | not a leak |
| `comment-pins.tsx`, 2 frames, 1 cancelled | one loop that reassigns its request; the cleanup cancels the current one | not a leak |
| Object URLs, 7 created, 13 revoked | each is revoked on replace, on unmount or after a timeout (one bounded edge below) | not a leak |
| `lib/ai/worker.ts` `models` | one heavy model stays loaded once used, by design, so the next run is quick | not growth; idle disposal is a product choice, not a leak fix |

One edge, bounded and left as it is (found by Neon's review of PR #24): if the YouTube compare picker unmounts while `createImageBitmap` is still reading files, the blob URLs made after its cleanup ran are never revoked. That's at most the files of one drop, once per unmount.

No measured leak is left that's worth a slice, so plan 06 closes here.

## Result

```
Prompt: find every memory leak
Baseline: 7 module caches that never evict, 4 files with unmatched listeners, 3 with unmatched animation frames (static scan at 4861ae4); runtime heap not measured
After: 3 caches grew without bound and are capped (font boxes, CSS colours, decoded images); Node soaks from round 2 to 10 go from 20.52 MB to 0.01 MB (80,000 new keys) and from 40.11 MB to 0.06 MB (160 new photos, signed-in viewer); the other 4 caches, the listeners, frames and object URLs are bounded or released; the editor store is flat (0.05 to 0.07 MB over 8,000 edits)
Target: zero leaks in every long-running browser and server path. Real gain: every leak a Node soak or a read could find here is fixed or shown bounded; the live browser (Konva, WebGL, Realtime, the AI worker) is not measured
Why the gap: a live-editor heap soak needs .env.local, a database and storage, which this machine doesn't have, and a stand-in Image is not a browser's decoded bitmap
Reviewed by: Gemini 4 Neon, findings closed: 5 (PR #22: 2 minor; PR #23: 1 major and 1 minor, then 1 minor on re-review)
Tests added: 4 fail on main (slice 1: 2; slice 2: 2), 4 more fail on slice 2's first cut, the rest fail on seeded breaks; lib/text/canvas.test.ts and lib/photo-effects/color.test.ts (slice 1's 2), lib/lru.test.ts, lib/editor/image-cache.test.ts, lib/editor/editor-images.test.ts
```

- After value: **3 of 7** listed caches grew without bound, and all 3 are capped. The other 4 are bounded by a catalog (graphics in the browser and the MCP server, fonts) or by design (the one resident AI model).
  - Font boxes (`lib/text/canvas.ts`) and CSS colours (`lib/photo-effects/color.ts`): a 512 and a 256 entry LRU (`lib/lru.ts`). Soak growth **20.52 MB → 0.01 MB** from round 2 to 10, 80,000 new keys.
  - Decoded images (`lib/editor/image-cache.ts`): the photos the open design's pages use and a version preview's stay; of the rest, the 16 used most recently. Soak growth **40.11 MB → 0.06 MB** over 160 new photos, signed-in viewer with a 200-photo library.
- Listeners, animation frames, object URLs: all **14** files the baseline flagged (4 listener, 3 animation-frame, 7 object-URL) were read, and each releases with its owner or is one-shot. None was changed, because none grows.
- Editor store: **0.05 to 0.07 MB** growth over 8,000 edits, with no server confirming writes. The soak grows 6.49 MB with the undo cap lifted, so it can see a leak.
- Real gain vs target: the target was zero leaks everywhere. Real: every leak this machine can measure is fixed, about 40 MB per 160 photos and 20 MB per 80,000 font sizes or colours in a long session. The live browser is not proven leak-free.
- Not measured, stated plainly:
  - Live-editor heap in Chromium (Konva stages, WebGL textures, Realtime sockets, the ONNX worker): needs `.env.local` with a test database and storage, plus a Playwright soak with CDP heap snapshots across 20 rounds (step 5). Not written here, because it couldn't be run.
  - A browser's real decoded-bitmap memory: the soaks use a 256 KB stand-in per image.
  - PDF and ZIP exports were not soaked: they build bytes and return them, holding nothing between runs.
- Why the gap: no `.env.local`, database or storage on this machine (by rule), so nothing runs in a live editor.
- Review findings closed: PR #22 PASS, 2 minor (soak colour keys wrapped; LRU recency tests), both fixed. PR #23 NOT PASS, 1 major (the first cut pinned the viewer's whole library) and 1 minor (a test count), both fixed; then PASS with 1 minor (no test for two owners pinning one URL), fixed before merging.
- Follow-ups: the browser soak once a test environment exists; whether to unload the AI model after an idle period (a product call, not a leak).
