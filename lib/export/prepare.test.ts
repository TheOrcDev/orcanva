import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createDocument, createTextElement } from "@/lib/document/factories";
import { PREPARE_TIMEOUT_MS, settleWithin } from "@/lib/export/prepare";
import {
  createEffectsScheduler,
  elementIds,
} from "@/lib/photo-effects/scheduler";

// A promise nothing ever settles
const stalled = () => Promise.withResolvers<undefined>().promise;

// Whether `promise` has settled, after the microtasks queued so far
const settledYet = async (promise: Promise<unknown>): Promise<boolean> => {
  let settled = false;
  const watch = async () => {
    await promise;
    settled = true;
  };
  watch().catch(() => null);
  await vi.advanceTimersByTimeAsync(0);
  return settled;
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("settleWithin", () => {
  it("gives up on work that never settles once the export's wait is over", async () => {
    const waiting = settleWithin(stalled());
    await vi.advanceTimersByTimeAsync(PREPARE_TIMEOUT_MS - 1);
    expect(await settledYet(waiting)).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await expect(waiting).resolves.toBeUndefined();
  });

  it("settles with the work, leaving no timer behind", async () => {
    const work = Promise.withResolvers<undefined>();
    const waiting = settleWithin(work.promise);
    work.resolve(undefined);

    expect(await settledYet(waiting)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("never rejects, so one failed preparer doesn't fail the others", async () => {
    const waiting = settleWithin(Promise.reject(new Error("offline")));

    await expect(waiting).resolves.toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });
});

// A frame every 16 ms, on the fake clock
const FRAME_MS = 16;
// How long the picture takes: past PREPARE_TIMEOUT_MS, within the
// pictures' own wait
const LATE_PICTURE_MS = 30_000;

// Resolves after `ms` on the fake clock
const later = (ms: number): Promise<undefined> => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  setTimeout(() => resolve(undefined), ms);
  return promise;
};

// prepare.ts keeps its preparers in module state: a fresh copy per test
const freshPrepare = async () => {
  vi.resetModules();
  return await import("@/lib/export/prepare");
};

const page = createDocument({ height: 100, width: 100 });

describe("prepareForRender", () => {
  beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", (draw: () => void) =>
      setTimeout(draw, FRAME_MS)
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("waits for a mockup's paint once its late picture has loaded", async () => {
    const prepare = await freshPrepare();
    // The mockups' scheduler (hooks/use-mockup-canvas.ts): the node waits
    // while its picture loads
    const scheduler = createEffectsScheduler((run) => {
      requestAnimationFrame(run);
    });
    const mockup = {};
    scheduler.hold(mockup);
    let painted = false;
    prepare.registerRenderPreparer(async () => {
      await later(LATE_PICTURE_MS);
      // React commits the mockup's new picture a moment later, and its
      // composite paints on the frame after that
      setTimeout(() => {
        scheduler.request(mockup, () => {
          painted = true;
          return true;
        });
      }, 1);
    });
    prepare.registerPaintWaiter(() => scheduler.settled(PREPARE_TIMEOUT_MS));

    let paintedWhenDone: boolean | null = null;
    const watch = async () => {
      await prepare.prepareForRender(page);
      paintedWhenDone = painted;
    };
    watch().catch(() => null);
    await vi.advanceTimersByTimeAsync(LATE_PICTURE_MS);
    expect(paintedWhenDone).toBeNull();

    await vi.advanceTimersByTimeAsync(FRAME_MS * 4);
    expect(paintedWhenDone).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("starts the paint waits only after every preparer settles", async () => {
    const prepare = await freshPrepare();
    const order: string[] = [];
    prepare.registerRenderPreparer(async () => {
      await later(LATE_PICTURE_MS);
      order.push("pictures");
    });
    prepare.registerPaintWaiter(() => {
      order.push("paints");
      return Promise.resolve();
    });

    const done = prepare.prepareForRender(page);
    await vi.advanceTimersByTimeAsync(LATE_PICTURE_MS + FRAME_MS * 2);

    await expect(done).resolves.toBeUndefined();
    expect(order).toEqual(["pictures", "paints"]);
  });

  it("stops waiting for a paint that never comes", async () => {
    const prepare = await freshPrepare();
    prepare.registerPaintWaiter(() => stalled());
    const done = prepare.prepareForRender(page);
    await vi.advanceTimersByTimeAsync(FRAME_MS + PREPARE_TIMEOUT_MS - 1);
    expect(await settledYet(done)).toBe(false);

    await vi.advanceTimersByTimeAsync(FRAME_MS + 1);
    await expect(done).resolves.toBeUndefined();
  });

  it("waits only for the paints of the page it draws, up to the export's wait", async () => {
    const prepare = await freshPrepare();
    const scheduler = createEffectsScheduler((run) => {
      requestAnimationFrame(run);
    });
    prepare.registerPaintWaiter((document) =>
      scheduler.settled(PREPARE_TIMEOUT_MS, elementIds(document))
    );
    const heading = createTextElement("heading", page);
    const textPage = { ...page, elements: [heading] };
    // A photo on the active page whose picture stalled
    const stuck = {};
    scheduler.hold(stuck, "photo-on-another-page");

    // Two frames: one before the paint waits, one after
    const done = prepare.prepareForRender(textPage);
    await vi.advanceTimersByTimeAsync(FRAME_MS * 2);
    expect(await settledYet(done)).toBe(true);

    // On the page being drawn, it's waited for, but not past the wait
    scheduler.hold(stuck, heading.id);
    const waiting = prepare.prepareForRender(textPage);
    await vi.advanceTimersByTimeAsync(FRAME_MS + PREPARE_TIMEOUT_MS - 1);
    expect(await settledYet(waiting)).toBe(false);
    await vi.advanceTimersByTimeAsync(FRAME_MS + 1);
    await expect(waiting).resolves.toBeUndefined();
    scheduler.release(stuck);
    expect(scheduler.kept).toBe(0);
  });
});
