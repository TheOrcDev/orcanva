import { describe, expect, it, vi } from "vitest";

import {
  MAX_RETRIES,
  createEffectsScheduler,
} from "@/lib/photo-effects/scheduler";

// Frames run when the test says so
const manualFrames = () => {
  const frames: (() => void)[] = [];
  return {
    next: () => {
      const due = frames.splice(0);
      for (const run of due) {
        run();
      }
    },
    pending: () => frames.length,
    request: (run: () => void) => {
      frames.push(run);
    },
  };
};

const PENDING = Symbol("pending");

const isSettled = async (promise: Promise<void>) => {
  const outcome = await Promise.race([
    promise.then(() => "settled" as const),
    // Settles after the promise would have, if it's already resolved
    Promise.resolve().then(() => PENDING),
  ]);
  return outcome !== PENDING;
};

describe("createEffectsScheduler", () => {
  it("runs each owner's latest work once on the next frame", () => {
    const frames = manualFrames();
    const scheduler = createEffectsScheduler(frames.request);
    const owner = {};
    const first = vi.fn(() => true);
    const latest = vi.fn(() => true);
    scheduler.request(owner, first);
    scheduler.request(owner, latest);
    scheduler.request({}, () => true);
    expect(frames.pending()).toBe(1);
    frames.next();
    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledOnce();
    expect(frames.pending()).toBe(0);
  });

  it("settles once the work is done", async () => {
    const frames = manualFrames();
    const scheduler = createEffectsScheduler(frames.request);
    expect(await isSettled(scheduler.settled(1000))).toBe(true);
    scheduler.request({}, () => true);
    const settled = scheduler.settled(1000);
    expect(await isSettled(settled)).toBe(false);
    frames.next();
    expect(await isSettled(settled)).toBe(true);
  });

  it("retries work whose photo isn't ready, then gives up", async () => {
    const frames = manualFrames();
    const scheduler = createEffectsScheduler(frames.request);
    const work = vi.fn(() => false);
    scheduler.request({}, work);
    const settled = scheduler.settled(60_000);
    for (let frame = 0; frame < MAX_RETRIES - 1; frame += 1) {
      frames.next();
    }
    expect(await isSettled(settled)).toBe(false);
    frames.next();
    expect(work).toHaveBeenCalledTimes(MAX_RETRIES);
    expect(await isSettled(settled)).toBe(true);
  });

  it("waits for a held photo until it's requested or released", async () => {
    const frames = manualFrames();
    const scheduler = createEffectsScheduler(frames.request);
    const loading = {};
    scheduler.hold(loading);
    const settled = scheduler.settled(60_000);
    frames.next();
    expect(await isSettled(settled)).toBe(false);
    scheduler.request(loading, () => true);
    frames.next();
    expect(await isSettled(settled)).toBe(true);

    const failed = {};
    scheduler.hold(failed);
    const again = scheduler.settled(60_000);
    scheduler.release(failed);
    expect(await isSettled(again)).toBe(true);
  });

  it("doesn't wait for work cancelled before its frame came", async () => {
    const frames = manualFrames();
    const scheduler = createEffectsScheduler(frames.request);
    const gone = {};
    const work = vi.fn(() => false);
    scheduler.request(gone, work);
    const settled = scheduler.settled(60_000);
    // Its node unmounted (see usePhotoEffects)
    scheduler.release(gone);
    expect(await isSettled(settled)).toBe(true);
    frames.next();
    expect(work).not.toHaveBeenCalled();
    expect(frames.pending()).toBe(0);
  });

  it("stops waiting after the timeout, and survives failing work", async () => {
    vi.useFakeTimers();
    const frames = manualFrames();
    const scheduler = createEffectsScheduler(frames.request);
    scheduler.hold({});
    const settled = scheduler.settled(500);
    vi.advanceTimersByTime(500);
    expect(await isSettled(settled)).toBe(true);
    vi.useRealTimers();

    const broken = createEffectsScheduler(frames.request);
    broken.request({}, () => {
      throw new Error("lost context");
    });
    frames.next();
    expect(await isSettled(broken.settled(1000))).toBe(true);
  });
});

describe("waiting for one page's work", () => {
  it("doesn't wait for work tagged for elements not on the page", async () => {
    const frames = manualFrames();
    const scheduler = createEffectsScheduler(frames.request);
    // A photo on another page, still loading
    scheduler.hold({}, "elsewhere");
    expect(await isSettled(scheduler.settled(60_000, new Set(["here"])))).toBe(
      true
    );
    expect(await isSettled(scheduler.settled(60_000, new Set()))).toBe(true);
    // Untagged work counts for every page
    const untagged = {};
    scheduler.hold(untagged);
    expect(await isSettled(scheduler.settled(60_000, new Set(["here"])))).toBe(
      false
    );
    scheduler.release(untagged);
  });

  it("waits for work tagged for the page's elements, up to the timeout", async () => {
    vi.useFakeTimers();
    try {
      const frames = manualFrames();
      const scheduler = createEffectsScheduler(frames.request);
      const loading = {};
      scheduler.hold(loading, "here");
      scheduler.hold({}, "elsewhere");
      const page = new Set(["here"]);

      const done = scheduler.settled(60_000, page);
      expect(await isSettled(done)).toBe(false);
      scheduler.request(loading, () => true, "here");
      frames.next();
      // The other page's photo still loads; this page's work is done
      expect(await isSettled(done)).toBe(true);

      scheduler.hold(loading, "here");
      const stalled = scheduler.settled(500, page);
      vi.advanceTimersByTime(499);
      expect(await isSettled(stalled)).toBe(false);
      vi.advanceTimersByTime(1);
      expect(await isSettled(stalled)).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("frees a page's wait when the work moves to another element", async () => {
    const frames = manualFrames();
    const scheduler = createEffectsScheduler(frames.request);
    const owner = {};
    scheduler.hold(owner, "here");
    const done = scheduler.settled(60_000, new Set(["here"]));
    expect(await isSettled(done)).toBe(false);
    scheduler.request(owner, () => true, "elsewhere");
    expect(await isSettled(done)).toBe(true);
  });

  it("keeps nothing for work that finished, gave up, or was released", () => {
    const frames = manualFrames();
    const scheduler = createEffectsScheduler(frames.request);
    scheduler.request({}, () => true, "done");
    scheduler.request({}, () => false, "never-ready");
    const released = {};
    scheduler.hold(released, "unmounted");
    scheduler.release(released);
    expect(scheduler.kept).toBe(2);
    for (let frame = 0; frame < MAX_RETRIES; frame += 1) {
      frames.next();
    }
    expect(scheduler.kept).toBe(0);
  });
});
