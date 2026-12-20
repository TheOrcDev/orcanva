import { describe, expect, it } from "vitest";

import { HANDOFF_MAX_AGE, stashMockup } from "@/lib/mockups/handoff";
import type { HandoffStore } from "@/lib/mockups/handoff";
import {
  arrivingHandoff,
  hasHandoffParams,
} from "@/lib/mockups/handoff-arrival";
import { mockupDesignPath } from "@/lib/routes";

// The stashes by token, in memory, as IndexedDB keeps them, counting the
// takes
const memoryStore = () => {
  const slots = new Map<string, unknown>();
  const taken: string[] = [];
  const store: HandoffStore = {
    take: async (token) => {
      await Promise.resolve();
      taken.push(token);
      const value = slots.get(token);
      slots.delete(token);
      return value;
    },
    write: async (token, value) => {
      await Promise.resolve();
      slots.set(token, value);
    },
  };
  return { slots, store, taken };
};

const NOW = 1_800_000_000_000;
const TOKEN = "0f8e4c1a-2b3d-4e5f-8a9b-0c1d2e3f4a5b";
const OTHER_TOKEN = "1a2b3c4d-5e6f-4a7b-9c8d-7e6f5a4b3c2d";
const PICTURE = {
  blob: new Blob(["screen"], { type: "image/png" }),
  crop: null,
  deviceId: "phone-front",
  name: "screen.png",
};

const searchOf = (path: string) =>
  new URL(path, "https://orcanva.test").searchParams;

const arriving = (
  path: string,
  store: HandoffStore,
  now: number = NOW
): ReturnType<typeof arrivingHandoff> =>
  arrivingHandoff(searchOf(path), { now, store });

describe("arrivingHandoff", () => {
  it("places the picture stashed under the URL's token, once", async () => {
    const { slots, store } = memoryStore();
    await stashMockup(TOKEN, PICTURE, { now: NOW, store });
    const path = mockupDesignPath("d1", "phone-front", TOKEN);

    const arrival = await arriving(path, store);
    expect(arrival?.device.id).toBe("phone-front");
    expect(arrival?.picture?.blob).toBe(PICTURE.blob);
    expect(slots.size).toBe(0);
    // Back, a reload of the old URL or a second tab: already taken
    expect(await arriving(path, store)).toBeNull();
  });

  it("opens a stash made with the retired laptop on the original device", async () => {
    const { store } = memoryStore();
    await stashMockup(
      TOKEN,
      { blob: null, deviceId: "laptop-open" },
      { now: NOW, store }
    );
    const arrival = await arriving(
      mockupDesignPath("d1", "laptop-open", TOKEN),
      store
    );
    expect(arrival?.device.id).toBe("laptop-open");
    expect(arrival?.picture).toBeNull();
  });

  it("changes nothing for a link without a token, and reads no stash", async () => {
    const { store, taken } = memoryStore();
    await stashMockup(TOKEN, PICTURE, { now: NOW, store });
    expect(await arriving("/design/d1?mockup=phone-front", store)).toBeNull();
    expect(
      await arriving("/design/d1?mockup=phone-front&handoff=", store)
    ).toBeNull();
    expect(taken).toStrictEqual([]);
  });

  it("changes nothing for a malformed token, and reads no stash", async () => {
    const { store, taken } = memoryStore();
    const arrivals = await Promise.all(
      ["picture", `${TOKEN}x`, TOKEN.toUpperCase()].map((token) =>
        arriving(mockupDesignPath("d1", "phone-front", token), store)
      )
    );
    expect(arrivals).toStrictEqual([null, null, null]);
    expect(taken).toStrictEqual([]);
  });

  it("changes nothing for a token with no stash", async () => {
    const { store } = memoryStore();
    await stashMockup(TOKEN, PICTURE, { now: NOW, store });
    expect(
      await arriving(mockupDesignPath("d1", "phone-front", OTHER_TOKEN), store)
    ).toBeNull();
  });

  it("changes nothing for a stash over an hour old", async () => {
    const { store } = memoryStore();
    await stashMockup(TOKEN, PICTURE, { now: NOW, store });
    expect(
      await arriving(
        mockupDesignPath("d1", "phone-front", TOKEN),
        store,
        NOW + HANDOFF_MAX_AGE + 1
      )
    ).toBeNull();
  });

  it("changes nothing for a stash for another device", async () => {
    const { store } = memoryStore();
    await stashMockup(TOKEN, PICTURE, { now: NOW, store });
    expect(
      await arriving(mockupDesignPath("d1", "laptop-open", TOKEN), store)
    ).toBeNull();
  });

  it("changes nothing for an unknown device, and reads no stash", async () => {
    const { store, taken } = memoryStore();
    await stashMockup(TOKEN, PICTURE, { now: NOW, store });
    expect(
      await arriving(mockupDesignPath("d1", "toaster", TOKEN), store)
    ).toBeNull();
    expect(await arriving(`/design/d1?handoff=${TOKEN}`, store)).toBeNull();
    expect(taken).toStrictEqual([]);
  });

  it("changes nothing when the browser has no IndexedDB", async () => {
    const store: HandoffStore = {
      take: () => Promise.reject(new Error("No IndexedDB")),
      write: () => Promise.reject(new Error("No IndexedDB")),
    };
    expect(
      await arriving(mockupDesignPath("d1", "phone-front", TOKEN), store)
    ).toBeNull();
  });
});

describe("hasHandoffParams", () => {
  it("spots either parameter, so both leave the URL", () => {
    expect(hasHandoffParams(searchOf("/design/d1"))).toBe(false);
    expect(hasHandoffParams(searchOf("/design/d1?mockup=x"))).toBe(true);
    expect(hasHandoffParams(searchOf("/design/d1?handoff=x"))).toBe(true);
  });
});
