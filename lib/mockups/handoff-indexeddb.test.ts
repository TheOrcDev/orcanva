// The browser store behind stashMockup and takeMockup, on a real IndexedDB
// implementation: one stash per token, taken once in one transaction
import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";

import {
  newHandoffToken,
  stashMockup,
  takeMockup,
} from "@/lib/mockups/handoff";

const NOW = 1_700_000_000_000;
const HOUR = 60 * 60 * 1000;

const entry = (text: string, deviceId = "phone-front") => ({
  blob: new Blob([text], { type: "image/png" }),
  crop: null,
  deviceId,
  name: `${text}.png`,
});

describe("the IndexedDB handoff store", () => {
  it("hands a stash back once, by its token", async () => {
    const token = newHandoffToken();
    await stashMockup(token, entry("one"), { now: NOW });
    const taken = await takeMockup(token, "phone-front", { now: NOW + 1 });
    expect(taken?.name).toBe("one.png");
    expect(await taken?.blob.text()).toBe("one");
    expect(await takeMockup(token, "phone-front", { now: NOW + 2 })).toBeNull();
  });

  it("keeps two stashes for the same device apart", async () => {
    const first = newHandoffToken();
    const second = newHandoffToken();
    await stashMockup(first, entry("first"), { now: NOW });
    await stashMockup(second, entry("second"), { now: NOW });
    const takenSecond = await takeMockup(second, "phone-front", { now: NOW });
    const takenFirst = await takeMockup(first, "phone-front", { now: NOW });
    expect(takenSecond?.name).toBe("second.png");
    expect(takenFirst?.name).toBe("first.png");
  });

  it("gives a stash to only one of two readers at once", async () => {
    const token = newHandoffToken();
    await stashMockup(token, entry("once"), { now: NOW });
    const results = await Promise.all([
      takeMockup(token, "phone-front", { now: NOW }),
      takeMockup(token, "phone-front", { now: NOW }),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("consumes a stash for another device without handing it over", async () => {
    const token = newHandoffToken();
    await stashMockup(token, entry("laptop", "laptop-front"), { now: NOW });
    expect(await takeMockup(token, "phone-front", { now: NOW })).toBeNull();
    expect(await takeMockup(token, "laptop-front", { now: NOW })).toBeNull();
  });

  it("keeps another tab's newer stash when an older write commits after it", async () => {
    // Tab A read the clock first, but tab B's write got to IndexedDB first:
    // A sees B's stash as a little in the future, which isn't stale
    const tabA = newHandoffToken();
    const tabB = newHandoffToken();
    await stashMockup(tabB, entry("b"), { now: NOW + 5 });
    await stashMockup(tabA, entry("a"), { now: NOW });
    const takenB = await takeMockup(tabB, "phone-front", { now: NOW + 6 });
    const takenA = await takeMockup(tabA, "phone-front", { now: NOW + 6 });
    expect(takenB?.name).toBe("b.png");
    expect(takenA?.name).toBe("a.png");
  });

  it("drops stashes older than an hour when it stashes another", async () => {
    const stale = newHandoffToken();
    const fresh = newHandoffToken();
    await stashMockup(stale, entry("stale"), { now: NOW });
    await stashMockup(fresh, entry("fresh"), { now: NOW + 2 * HOUR });
    // Read as if the clock allowed it: the stale one is gone, not just old
    expect(await takeMockup(stale, "phone-front", { now: NOW })).toBeNull();
    const taken = await takeMockup(fresh, "phone-front", {
      now: NOW + 2 * HOUR,
    });
    expect(taken?.name).toBe("fresh.png");
  });
});
