---
name: orcanva-memory-and-caches
description: Use when adding or changing a cache, a module-level map, an image or font registry, a listener, an animation frame or an object URL in Orcanva, or when proving memory stays flat with a soak. Lessons from plan 06.
---

# Orcanva memory and caches

A long editing session must not grow without bound. Plan 06 read every module cache for what its keys can be, and measured growth with Node soaks. The details are in [plan 06's ledger](../../../plans/delusional/06-find-every-memory-leak.md).

## Rules

- Judge a cache by what its keys can be. A cache keyed by a catalog (graphics shards, fonts) is bounded. One keyed by free-form input grows, like the whole CSS font with its size, which auto-fit changes at almost every step (PR #22).
- A cache keyed by free-form input is a fixed-size least-recently-used map from [lib/lru.ts](../../../lib/lru.ts): 512 font boxes in `lib/text/canvas.ts` and 256 colours in `lib/photo-effects/color.ts`. A soak's growth from round 2 to 10 went from 20.52 MB to 0.01 MB over 80,000 new keys (PR #22).
- An LRU write makes the key the newest, even when it overwrites, and a stored `undefined` counts as present. Both are pinned by tests that fail on their seeded breaks ([lru.test.ts](../../../lib/lru.test.ts), PR #22 review).
- Decoded images (`lib/editor/image-cache.ts`) are kept while an owner pins them: the editor pins the photos the open design's pages use, and a version preview pins its own. Of the rest, the 16 used most recently stay. Growth went from 40.11 MB to 0.06 MB over 160 new photos ([image-cache.test.ts](../../../lib/editor/image-cache.test.ts), PR #23).
- Pin only what a page shows, never the whole asset library. The first cut pinned every asset of a signed-in viewer, whose library can hold hundreds of photos, so it fixed nothing for them (PR #23 review, NOT PASS).
- Pins are per owner. When two owners pin one photo and one lets go, the photo stays. Dropping all pins at once was a seeded break that no test caught until this one ([image-cache.test.ts](../../../lib/editor/image-cache.test.ts), PR #23 re-review).
- A soak runs the real modules with `node --expose-gc --import tsx`. It reads the heap after a full GC and compares round 2 with the last round, so warm-up doesn't count ([scripts/soak-caches.ts](../../../scripts/soak-caches.ts), PR #22).
- A soak must be able to see a leak. Its keys must really be new: colours wrapped after 65,536 steps, so the first measurement of `main` was low (PR #22 review). The store soak also runs with the undo cap lifted, which grows 6.49 MB, to show it would catch growth ([scripts/soak-store.ts](../../../scripts/soak-store.ts), PR #24).
- Soak in the real shape of the user. The first image soak wasn't in the signed-in shape and passed the flawed first cut. It now uses a signed-in viewer with 200 photos across 10 designs, and shows that cut at 40.12 MB ([scripts/soak-images.ts](../../../scripts/soak-images.ts), PR #23 review).
- Every listener, animation frame and object URL is released by whatever made it, or is one-shot. All 14 files the static scan flagged were read and each releases; none needed a change. Read before "fixing" (PR #24).

## Open questions

- Does the live editor's heap stay flat in a browser (Konva stages, WebGL textures, Realtime sockets, the AI worker)? It isn't measured. It needs `.env.local` with a test database and storage, and a Playwright soak with heap snapshots. Until then it's "not measurable", not "leak-free".
- Should the one AI model that stays loaded by design be unloaded after an idle period? It's a product call for the owner, not a leak.
