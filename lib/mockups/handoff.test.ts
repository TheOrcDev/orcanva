import { describe, expect, it } from "vitest";
import { z } from "zod";

import { findDevice } from "@/lib/mockups/catalog";
import {
  HANDOFF_MAX_AGE,
  fitsInDesign,
  handoffDesignId,
  isHandoffToken,
  newHandoffToken,
  stashMockup,
  takeHandoff,
  takeMockup,
} from "@/lib/mockups/handoff";
import type { HandoffStore } from "@/lib/mockups/handoff";
import { MAX_UPLOAD_BYTES } from "@/lib/storage/keys";

// Each store call settles a tick later, like IndexedDB, so calls can
// interleave
const tick = async () => {
  await Promise.resolve();
};

// The stashes by token, in memory, as IndexedDB keeps them
const memoryStore = (initial: Record<string, unknown> = {}) => {
  const slots = new Map<string, unknown>(Object.entries(initial));
  const store: HandoffStore = {
    take: async (token) => {
      await tick();
      const value = slots.get(token);
      slots.delete(token);
      return value;
    },
    write: async (token, value, isStale) => {
      await tick();
      slots.set(token, value);
      for (const [key, stashed] of slots) {
        if (key !== token && isStale(stashed)) {
          slots.delete(key);
        }
      }
    },
  };
  return { slots, store };
};

const NOW = 1_800_000_000_000;
const CROP = { height: 0.5, width: 0.25, x: 0.1, y: 0.2 };
const TOKEN = "0f8e4c1a-2b3d-4e5f-8a9b-0c1d2e3f4a5b";
const OTHER_TOKEN = "1a2b3c4d-5e6f-4a7b-9c8d-7e6f5a4b3c2d";

const entry = (name = "screen.png") => ({
  blob: new Blob([name], { type: "image/png" }),
  crop: CROP,
  deviceId: "phone-front",
  name,
});

describe("mockup handoff", () => {
  it("resumes a guest picture on the device resolved from the retired laptop URL", async () => {
    const { store } = memoryStore();
    const deviceId = "laptop-open";
    const picture = { ...entry(), deviceId };
    await stashMockup(TOKEN, picture, { now: NOW, store });
    const device = findDevice(deviceId);
    expect(
      await takeMockup(TOKEN, device?.id ?? "", { now: NOW, store })
    ).toMatchObject(picture);
  });
  it("hands back what was stashed under the token for the same device, once", async () => {
    const { slots, store } = memoryStore();
    const stashed = entry();
    await stashMockup(TOKEN, stashed, { now: NOW, store });
    expect(slots.get(TOKEN)).toMatchObject({
      createdAt: NOW,
      deviceId: "phone-front",
    });

    const taken = await takeMockup(TOKEN, "phone-front", {
      now: NOW + 1000,
      store,
    });
    expect(taken).toMatchObject({
      createdAt: NOW,
      crop: CROP,
      deviceId: "phone-front",
      name: "screen.png",
    });
    expect(taken?.blob).toBe(stashed.blob);
    expect(slots.size).toBe(0);
    expect(
      await takeMockup(TOKEN, "phone-front", { now: NOW, store })
    ).toBeNull();
  });

  it("keeps two tabs' pictures for the same device apart", async () => {
    const { store } = memoryStore();
    await stashMockup(TOKEN, entry("first.png"), { now: NOW, store });
    await stashMockup(OTHER_TOKEN, entry("second.png"), { now: NOW, store });

    const second = await takeMockup(OTHER_TOKEN, "phone-front", {
      now: NOW,
      store,
    });
    const first = await takeMockup(TOKEN, "phone-front", { now: NOW, store });
    expect(second?.name).toBe("second.png");
    expect(first?.name).toBe("first.png");
  });

  it("gives a stash to one of two readers at once", async () => {
    const { store } = memoryStore();
    await stashMockup(TOKEN, entry(), { now: NOW, store });
    const taken = await Promise.all([
      takeMockup(TOKEN, "phone-front", { now: NOW, store }),
      takeMockup(TOKEN, "phone-front", { now: NOW, store }),
    ]);
    expect(taken.filter((handoff) => handoff !== null)).toHaveLength(1);
  });

  it("keeps a null crop", async () => {
    const { store } = memoryStore();
    await stashMockup(TOKEN, { ...entry(), crop: null }, { now: NOW, store });
    const taken = await takeMockup(TOKEN, "phone-front", { now: NOW, store });
    expect(taken?.crop).toBeNull();
  });

  it("ignores a stash for another device, and empties it", async () => {
    const { slots, store } = memoryStore();
    await stashMockup(TOKEN, entry(), { now: NOW, store });
    expect(
      await takeMockup(TOKEN, "laptop-open", { now: NOW, store })
    ).toBeNull();
    expect(slots.size).toBe(0);
  });

  it("ignores a stash older than an hour, and empties it", async () => {
    const { slots, store } = memoryStore();
    await stashMockup(TOKEN, entry(), { now: NOW, store });
    expect(
      await takeMockup(TOKEN, "phone-front", {
        now: NOW + HANDOFF_MAX_AGE,
        store,
      })
    ).not.toBeNull();

    await stashMockup(TOKEN, entry(), { now: NOW, store });
    expect(
      await takeMockup(TOKEN, "phone-front", {
        now: NOW + HANDOFF_MAX_AGE + 1,
        store,
      })
    ).toBeNull();
    expect(slots.size).toBe(0);
  });

  it("takes a stash from a little in the future, not from over an hour ahead", async () => {
    // Another tab's clock reading, or a clock set back a little
    const { store } = memoryStore();
    await stashMockup(TOKEN, entry(), { now: NOW, store });
    expect(
      await takeMockup(TOKEN, "phone-front", { now: NOW - 1, store })
    ).not.toBeNull();

    await stashMockup(TOKEN, entry(), { now: NOW, store });
    expect(
      await takeMockup(TOKEN, "phone-front", {
        now: NOW - HANDOFF_MAX_AGE - 1,
        store,
      })
    ).toBeNull();
  });

  it("keeps another tab's newer stash when it stashes", async () => {
    // This tab read the clock before the other did, but writes after it
    const newer = { ...entry(), createdAt: NOW + 5 };
    const { slots, store } = memoryStore({ [OTHER_TOKEN]: newer });
    await stashMockup(TOKEN, entry(), { now: NOW, store });
    expect(slots.get(OTHER_TOKEN)).toBe(newer);
  });

  it("drops stashes nobody took within the hour when it stashes", async () => {
    const recent = { ...entry(), createdAt: NOW - 1000 };
    const { slots, store } = memoryStore({
      abandoned: { ...entry(), createdAt: NOW - HANDOFF_MAX_AGE - 1 },
      broken: "picture",
      // From a clock that was far ahead, since fixed
      farAhead: { ...entry(), createdAt: NOW + HANDOFF_MAX_AGE + 1 },
      // The one slot of the version before tokens
      picture: { ...entry(), createdAt: NOW - 2 * HANDOFF_MAX_AGE },
      recent,
    });
    await stashMockup(TOKEN, entry(), { now: NOW, store });
    expect(new Set(slots.keys())).toStrictEqual(new Set(["recent", TOKEN]));
    expect(slots.get("recent")).toBe(recent);
  });

  it("ignores nothing and anything that isn't a stash", async () => {
    expect(
      await takeMockup(TOKEN, "phone-front", {
        now: NOW,
        store: memoryStore().store,
      })
    ).toBeNull();
    const broken = [
      null,
      "picture",
      { ...entry(), blob: "not a blob", createdAt: NOW },
      { ...entry(), createdAt: String(NOW) },
      { ...entry(), createdAt: NOW, crop: { height: 2, width: 1, x: 0, y: 0 } },
      { ...entry(), createdAt: NOW, name: undefined },
    ];
    const memories = broken.map((value) => memoryStore({ [TOKEN]: value }));
    const taken = await Promise.all(
      memories.map(({ store }) =>
        takeMockup(TOKEN, "phone-front", { now: NOW, store })
      )
    );
    expect(taken).toStrictEqual(broken.map(() => null));
    expect(memories.every(({ slots }) => slots.size === 0)).toBe(true);
  });

  it("hands back a stash with only the device, but never as a picture", async () => {
    const { store } = memoryStore();
    await stashMockup(
      TOKEN,
      { blob: null, deviceId: "phone-front" },
      { now: NOW, store }
    );
    expect(
      await takeHandoff(TOKEN, "phone-front", { now: NOW, store })
    ).toStrictEqual({ blob: null, createdAt: NOW, deviceId: "phone-front" });

    // The mockups page wants a picture back from signing up: none
    await stashMockup(
      TOKEN,
      { blob: null, deviceId: "phone-front" },
      { now: NOW, store }
    );
    expect(
      await takeMockup(TOKEN, "phone-front", { now: NOW, store })
    ).toBeNull();
  });

  it("ignores a device-only stash that's stale or for another device", async () => {
    const { slots, store } = memoryStore();
    const deviceOnly = { blob: null, deviceId: "phone-front" } as const;
    await stashMockup(TOKEN, deviceOnly, { now: NOW, store });
    expect(
      await takeHandoff(TOKEN, "laptop-open", { now: NOW, store })
    ).toBeNull();
    await stashMockup(TOKEN, deviceOnly, { now: NOW, store });
    expect(
      await takeHandoff(TOKEN, "phone-front", {
        now: NOW + HANDOFF_MAX_AGE + 1,
        store,
      })
    ).toBeNull();
    expect(
      await takeHandoff(TOKEN, "phone-front", {
        now: NOW,
        store: memoryStore({
          [TOKEN]: { blob: null, createdAt: String(NOW), deviceId: "x" },
        }).store,
      })
    ).toBeNull();
    expect(slots.size).toBe(0);
  });

  it("takes pictures up to the upload limit into a design", () => {
    expect(fitsInDesign(entry().blob)).toBe(true);
    expect(fitsInDesign(new Blob([new Uint8Array(MAX_UPLOAD_BYTES)]))).toBe(
      true
    );
    expect(fitsInDesign(new Blob([new Uint8Array(MAX_UPLOAD_BYTES + 1)]))).toBe(
      false
    );
  });
});

describe("handoff tokens", () => {
  it("makes tokens it accepts, and accepts nothing else", () => {
    expect(isHandoffToken(newHandoffToken())).toBe(true);
    expect(isHandoffToken(TOKEN)).toBe(true);
    expect(isHandoffToken(null)).toBe(false);
    expect(isHandoffToken("")).toBe(false);
    expect(isHandoffToken("picture")).toBe(false);
    expect(isHandoffToken(`${TOKEN}x`)).toBe(false);
  });

  it("gives one design id per viewer and token", async () => {
    const id = await handoffDesignId("viewer-a", TOKEN);
    expect(z.uuid().safeParse(id).success).toBe(true);
    expect(await handoffDesignId("viewer-a", TOKEN)).toBe(id);
    expect(await handoffDesignId("viewer-b", TOKEN)).not.toBe(id);
    expect(await handoffDesignId("viewer-a", OTHER_TOKEN)).not.toBe(id);
  });
});
