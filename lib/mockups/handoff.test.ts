import { describe, expect, it } from "vitest";

import {
  HANDOFF_MAX_AGE,
  fitsInDesign,
  stashMockup,
  takeMockup,
} from "@/lib/mockups/handoff";
import type { HandoffStore, MockupHandoff } from "@/lib/mockups/handoff";
import { MAX_UPLOAD_BYTES } from "@/lib/storage/keys";

// The one slot, in memory, as IndexedDB keeps it
const memoryStore = (initial?: unknown) => {
  let value: unknown = initial;
  const store: HandoffStore = {
    clear: () => {
      value = undefined;
      return Promise.resolve();
    },
    read: () => Promise.resolve(value),
    write: (next: MockupHandoff) => {
      value = next;
      return Promise.resolve();
    },
  };
  return { peek: () => value, store };
};

const NOW = 1_800_000_000_000;
const CROP = { height: 0.5, width: 0.25, x: 0.1, y: 0.2 };

const entry = () => ({
  blob: new Blob(["picture"], { type: "image/png" }),
  crop: CROP,
  deviceId: "phone-front",
  name: "screen.png",
});

describe("mockup handoff", () => {
  it("hands back what was stashed for the same device, once", async () => {
    const { peek, store } = memoryStore();
    const stashed = entry();
    await stashMockup(stashed, { now: NOW, store });
    expect(peek()).toMatchObject({ createdAt: NOW, deviceId: "phone-front" });

    const taken = await takeMockup("phone-front", { now: NOW + 1000, store });
    expect(taken).toMatchObject({
      createdAt: NOW,
      crop: CROP,
      deviceId: "phone-front",
      name: "screen.png",
    });
    expect(taken?.blob).toBe(stashed.blob);
    expect(peek()).toBeUndefined();
    expect(await takeMockup("phone-front", { now: NOW, store })).toBeNull();
  });

  it("keeps a null crop", async () => {
    const { store } = memoryStore();
    await stashMockup({ ...entry(), crop: null }, { now: NOW, store });
    const taken = await takeMockup("phone-front", { now: NOW, store });
    expect(taken?.crop).toBeNull();
  });

  it("ignores a stash for another device, and empties it", async () => {
    const { peek, store } = memoryStore();
    await stashMockup(entry(), { now: NOW, store });
    expect(await takeMockup("laptop-open", { now: NOW, store })).toBeNull();
    expect(peek()).toBeUndefined();
  });

  it("ignores a stash older than an hour, and empties it", async () => {
    const { peek, store } = memoryStore();
    await stashMockup(entry(), { now: NOW, store });
    expect(
      await takeMockup("phone-front", { now: NOW + HANDOFF_MAX_AGE, store })
    ).not.toBeNull();

    await stashMockup(entry(), { now: NOW, store });
    expect(
      await takeMockup("phone-front", {
        now: NOW + HANDOFF_MAX_AGE + 1,
        store,
      })
    ).toBeNull();
    expect(peek()).toBeUndefined();
  });

  it("ignores a stash from the future (a clock that moved back)", async () => {
    const { store } = memoryStore();
    await stashMockup(entry(), { now: NOW, store });
    expect(await takeMockup("phone-front", { now: NOW - 1, store })).toBeNull();
  });

  it("ignores nothing and anything that isn't a stash", async () => {
    expect(
      await takeMockup("phone-front", { now: NOW, store: memoryStore().store })
    ).toBeNull();
    const broken = [
      null,
      "picture",
      { ...entry(), blob: "not a blob", createdAt: NOW },
      { ...entry(), createdAt: String(NOW) },
      { ...entry(), createdAt: NOW, crop: { height: 2, width: 1, x: 0, y: 0 } },
      { ...entry(), createdAt: NOW, name: undefined },
    ];
    const slots = broken.map((value) => memoryStore(value));
    const taken = await Promise.all(
      slots.map(({ store }) => takeMockup("phone-front", { now: NOW, store }))
    );
    expect(taken).toStrictEqual(broken.map(() => null));
    expect(slots.every(({ peek }) => peek() === undefined)).toBe(true);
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
