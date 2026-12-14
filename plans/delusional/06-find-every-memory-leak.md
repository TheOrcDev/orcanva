# 06. find every memory leak

Status: planned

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

## Result (fill in after the run)

- After value:
- Real gain vs target:
- Why the gap:
- Review findings closed:
- Follow-ups:
