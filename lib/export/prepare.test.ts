import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PREPARE_TIMEOUT_MS, settleWithin } from "@/lib/export/prepare";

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
