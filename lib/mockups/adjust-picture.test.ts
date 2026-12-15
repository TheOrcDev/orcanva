import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createDocument,
  createImageElement,
  createMockupElement,
  createBoxElement,
} from "@/lib/document/factories";
import type { MockupElement } from "@/lib/document/schema";
import {
  findElement,
  insertElement,
  removeElements,
} from "@/lib/editor/document-ops";
import { clearMockup, setMockupCrop, switchDevice } from "@/lib/editor/mockups";
import { createEditorStore, selectDocument } from "@/lib/editor/store";
import type { EditorStoreApi } from "@/lib/editor/store";
import {
  changeAfterAdjusting,
  preloadOnce,
  readiness,
  startAdjusting,
} from "@/lib/mockups/adjust-picture";
import type { AdjustControls } from "@/lib/mockups/adjust-picture";
import { findDevice } from "@/lib/mockups/catalog";
import type { DeviceMockup } from "@/lib/mockups/catalog";

const PAGE = { height: 720, width: 1280 };
const PICTURE_ID = "3f0e8a52-6c2b-4d4e-9a1f-1b2c3d4e5f60";
const PHOTO = { height: 1600, width: 900 };
const CROP = { height: 0.5, width: 0.5, x: 0.25, y: 0.25 };

const deviceOf = (id: string): DeviceMockup => {
  const device = findDevice(id);
  if (!device) {
    throw new Error(`No device ${id}`);
  }
  return device;
};

const PHONE = deviceOf("phone-front");
const LAPTOP = deviceOf("laptop-front");

// A design with a filled phone on it
const setup = () => {
  const mockup = createMockupElement(PAGE, PHONE, PICTURE_ID, PHOTO);
  const document = insertElement(createDocument(PAGE), mockup);
  const store = createEditorStore({
    assets: [],
    designId: "d",
    document,
    hasThumbnail: false,
    libraryIds: [],
    name: "Mockups",
    pages: [{ document, id: "d", position: "a0" }],
    role: "owner",
    viewer: null,
    visibility: "public",
  });
  return { id: mockup.id, store };
};

const mockupOf = (store: EditorStoreApi, id: string) =>
  findElement(selectDocument(store.getState()), id) as MockupElement;

// A preload that finishes (or fails) when the test says so
const deferred = () => {
  let fetch = Promise.withResolvers<null>();
  let fetches = 0;
  const controls = preloadOnce(() => {
    fetches += 1;
    fetch = Promise.withResolvers<null>();
    return fetch.promise;
  });
  return {
    controls,
    fail: () => fetch.reject(new Error("chunk failed")),
    fetches: () => fetches,
    finish: () => fetch.resolve(null),
  };
};

const PARTS = ["overlay", "toolbar"] as const;

// Controls whose code and mounting the test drives
const pendingControls = (timeoutMs = 60_000) => {
  const load = deferred();
  const mounted = readiness(PARTS);
  const controls: AdjustControls = { code: load.controls, mounted, timeoutMs };
  const mountAll = () => {
    for (const part of PARTS) {
      mounted.mount(part);
    }
  };
  return { controls, load, mountAll };
};

// Loaded and mounted: an adjustment starts at once
const readyControls = () => {
  const pending = pendingControls();
  pending.mountAll();
  return pending.controls;
};

// The controls arrive: their code loads, then they mount
const arrive = async (pending: ReturnType<typeof pendingControls>) => {
  pending.load.finish();
  await pending.load.controls.load();
  pending.mountAll();
};

describe("changes from a mockup's panel while its picture is adjusted", () => {
  it("keep a device switch when the adjustment is cancelled", () => {
    const { id, store } = setup();
    const before = mockupOf(store, id);
    store.getState().startCrop(id);
    store.getState().change((doc) => setMockupCrop(doc, id, CROP));

    changeAfterAdjusting(store, (doc) => switchDevice(doc, id, LAPTOP));
    // Cancel (Escape) now has nothing left to take back
    store.getState().finishCrop(false);

    expect(store.getState().cropTargetId).toBeNull();
    expect(mockupOf(store, id).deviceId).toBe(LAPTOP.id);

    // Two undo steps: the switch, then the adjustment
    store.getState().undo();
    expect(mockupOf(store, id).deviceId).toBe(PHONE.id);
    expect(mockupOf(store, id).crop).toStrictEqual(CROP);
    store.getState().undo();
    expect(mockupOf(store, id).crop).toStrictEqual(before.crop);
  });

  it("keep removing the picture when the adjustment is cancelled", () => {
    const { id, store } = setup();
    store.getState().startCrop(id);
    store.getState().change((doc) => setMockupCrop(doc, id, CROP));

    changeAfterAdjusting(store, (doc) => clearMockup(doc, id));
    store.getState().finishCrop(false);

    expect(mockupOf(store, id).assetId).toBeNull();
    store.getState().undo();
    expect(mockupOf(store, id).assetId).toBe(PICTURE_ID);
    expect(mockupOf(store, id).crop).toStrictEqual(CROP);
  });
});

describe("preloadOnce", () => {
  it("fetches once for everyone waiting, and again after a failure", async () => {
    const load = deferred();
    const first = load.controls.load();
    const second = load.controls.load();
    expect(load.fetches()).toBe(1);
    load.fail();
    await expect(first).rejects.toThrow("chunk failed");
    await expect(second).rejects.toThrow("chunk failed");
    expect(load.controls.done()).toBe(false);

    const retry = load.controls.load();
    expect(load.fetches()).toBe(2);
    load.finish();
    await retry;
    expect(load.controls.done()).toBe(true);
    await load.controls.load();
    expect(load.fetches()).toBe(2);
  });
});

describe("preloadOnce's value", () => {
  it("is there once the code arrives, telling who listens, and not after a failure", async () => {
    let attempt = 0;
    const code = preloadOnce(() => {
      attempt += 1;
      return attempt === 1
        ? Promise.reject(new Error("chunk failed"))
        : Promise.resolve("controls");
    });
    const heard = vi.fn();
    const stop = code.subscribe(heard);

    await expect(code.load()).rejects.toThrow("chunk failed");
    expect(code.value()).toBeUndefined();
    expect(heard).not.toHaveBeenCalled();

    await code.load();
    expect(code.value()).toBe("controls");
    expect(heard).toHaveBeenCalledOnce();
    stop();
  });
});

describe("readiness", () => {
  it("is ready only while every part is mounted", async () => {
    const mounted = readiness(PARTS);
    const waiting = mounted.wait(60_000);
    const unmountOverlay = mounted.mount("overlay");
    expect(mounted.isReady()).toBe(false);
    const unmountToolbar = mounted.mount("toolbar");
    expect(mounted.isReady()).toBe(true);
    await expect(waiting).resolves.toBe(true);

    // Strict mode mounts twice: one unmount leaves it mounted
    const again = mounted.mount("toolbar");
    unmountToolbar();
    expect(mounted.isReady()).toBe(true);
    again();
    unmountOverlay();
    expect(mounted.isReady()).toBe(false);
  });

  it("gives up after its time", async () => {
    const mounted = readiness(PARTS);
    mounted.mount("overlay");
    await expect(mounted.wait(5)).resolves.toBe(false);
  });
});

// The timer that gives up is held up (a busy main thread: only it is
// faked, and never run) while the clock moves on past the deadline
const stalledTimer = () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  let now = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  return {
    pass: (ms: number) => {
      now += ms;
    },
  };
};

describe("startAdjusting", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("doesn't start when the controls mount after the deadline, before its timer ran", async () => {
    const clock = stalledTimer();
    const { id, store } = setup();
    const pending = pendingControls(10);
    const started = startAdjusting(store, id, pending.controls);
    pending.load.finish();
    await pending.load.controls.load();
    await Promise.resolve();

    clock.pass(25);
    pending.mountAll();
    await expect(started).resolves.toBe(false);
    expect(store.getState().cropTargetId).toBeNull();
  });

  it("doesn't start when the code loads after the deadline, before its timer ran", async () => {
    const clock = stalledTimer();
    const { id, store } = setup();
    const pending = pendingControls(10);
    const started = startAdjusting(store, id, pending.controls);

    clock.pass(25);
    pending.mountAll();
    pending.load.finish();
    await expect(started).resolves.toBe(false);
    expect(store.getState().cropTargetId).toBeNull();
  });

  it("starts when the controls are ready in time with its timer held up", async () => {
    const clock = stalledTimer();
    const { id, store } = setup();
    const pending = pendingControls(10);
    const started = startAdjusting(store, id, pending.controls);

    clock.pass(5);
    await arrive(pending);
    await expect(started).resolves.toBe(true);
    expect(store.getState().cropTargetId).toBe(id);
  });

  it("keeps another element's crop first, then waits and starts", async () => {
    const { id, store } = setup();
    const image = createImageElement(
      { height: 100, id: PICTURE_ID, name: "photo", width: 100 },
      PAGE
    );
    store.getState().change((doc) => insertElement(doc, image));
    store.getState().startCrop(image.id);
    const pending = pendingControls();

    const started = startAdjusting(store, id, pending.controls);
    // The image's crop is kept and let go at once, not left running
    expect(store.getState().cropTargetId).toBeNull();
    await arrive(pending);

    await expect(started).resolves.toBe(true);
    expect(store.getState().cropTargetId).toBe(id);
  });

  it("waits for a mockup's controls to load and mount before crop mode starts", async () => {
    const { id, store } = setup();
    const pending = pendingControls();
    const started = startAdjusting(store, id, pending.controls);

    pending.load.finish();
    await pending.load.controls.load();
    await Promise.resolve();
    // Loaded, but the overlay and toolbar aren't on the page yet
    expect(store.getState().cropTargetId).toBeNull();

    pending.mountAll();
    await expect(started).resolves.toBe(true);
    expect(store.getState().cropTargetId).toBe(id);
  });

  it("doesn't start when the controls never mount", async () => {
    const { id, store } = setup();
    const pending = pendingControls(5);
    const started = startAdjusting(store, id, pending.controls);
    pending.load.finish();
    await expect(started).resolves.toBe(false);
    expect(store.getState().cropTargetId).toBeNull();
  });

  it("doesn't start when the code arrives after the deadline, which counts its download", async () => {
    vi.useFakeTimers();
    const { id, store } = setup();
    const pending = pendingControls(5000);
    let settled: boolean | undefined;
    const started = startAdjusting(store, id, pending.controls).then(
      (outcome) => {
        settled = outcome;
        return outcome;
      }
    );

    // The chunk stalls past the deadline: the request settles anyway
    await vi.advanceTimersByTimeAsync(5000);
    expect(settled).toBe(false);

    // and the code and controls arriving late don't start crop mode
    await arrive(pending);
    await vi.runAllTimersAsync();
    await expect(started).resolves.toBe(false);
    expect(store.getState().cropTargetId).toBeNull();
  });

  it("starts when the code and the controls both arrive within the deadline", async () => {
    vi.useFakeTimers();
    const { id, store } = setup();
    const pending = pendingControls(5000);
    const started = startAdjusting(store, id, pending.controls);

    await vi.advanceTimersByTimeAsync(4000);
    await arrive(pending);
    await expect(started).resolves.toBe(true);
    expect(store.getState().cropTargetId).toBe(id);
  });

  it("starts at once when the controls are mounted, or for other elements", async () => {
    const { id, store } = setup();
    await startAdjusting(store, id, readyControls());
    expect(store.getState().cropTargetId).toBe(id);
    store.getState().finishCrop(true);

    const rect = createBoxElement("rect", PAGE);
    store.getState().change((doc) => insertElement(doc, rect));
    const pending = startAdjusting(store, rect.id, pendingControls().controls);
    expect(store.getState().cropTargetId).toBe(rect.id);
    await expect(pending).resolves.toBe(true);
  });

  it("doesn't start when the controls fail to load", async () => {
    const { id, store } = setup();
    const pending = pendingControls();
    const started = startAdjusting(store, id, pending.controls);
    pending.load.fail();
    await expect(started).resolves.toBe(false);
    expect(store.getState().cropTargetId).toBeNull();
  });

  it("is dropped, never selecting the mockup back, when another layer is selected meanwhile", async () => {
    const { id, store } = setup();
    const rect = createBoxElement("rect", PAGE);
    store.getState().change((doc) => insertElement(doc, rect));
    store.getState().select([id]);
    const pending = pendingControls();
    const started = startAdjusting(store, id, pending.controls);

    store.getState().select([rect.id]);
    await arrive(pending);
    await expect(started).resolves.toBe(false);
    expect(store.getState().cropTargetId).toBeNull();
    expect(store.getState().selectedIds).toStrictEqual([rect.id]);
  });

  it("is dropped by Escape, before the controls arrive", async () => {
    const { id, store } = setup();
    store.getState().select([id]);
    const pending = pendingControls();
    const escape = new AbortController();
    const started = startAdjusting(store, id, pending.controls, escape.signal);

    escape.abort();
    // Settles without waiting for the controls
    await expect(started).resolves.toBe(false);
    await arrive(pending);
    expect(store.getState().cropTargetId).toBeNull();
  });

  it("is dropped by a crop started (and ended) meanwhile", async () => {
    const { id, store } = setup();
    const rect = createBoxElement("rect", PAGE);
    store.getState().change((doc) => insertElement(doc, rect));
    store.getState().select([id]);
    const pending = pendingControls();
    const started = startAdjusting(store, id, pending.controls);

    store.getState().startCrop(rect.id);
    store.getState().finishCrop(true);
    store.getState().select([id]);
    await arrive(pending);
    await expect(started).resolves.toBe(false);
    expect(store.getState().cropTargetId).toBeNull();
  });

  it("is dropped by a later request, which starts in its place", async () => {
    const { id, store } = setup();
    store.getState().select([id]);
    const pending = pendingControls();
    const first = startAdjusting(store, id, pending.controls);
    const second = startAdjusting(store, id, pending.controls);

    await arrive(pending);
    await expect(first).resolves.toBe(false);
    await expect(second).resolves.toBe(true);
    expect(store.getState().cropTargetId).toBe(id);
  });

  it("doesn't start when the mockup changed or something else began meanwhile", async () => {
    const changes: ((store: EditorStoreApi, id: string) => void)[] = [
      (store, id) =>
        store.getState().change((doc) => removeElements(doc, [id])),
      (store, id) => store.getState().change((doc) => clearMockup(doc, id)),
      (store) => store.getState().setCommentMode(true),
      (store) => store.getState().startPageCrop(),
    ];
    const outcomes = await Promise.all(
      changes.map(async (change) => {
        const { id, store } = setup();
        const pending = pendingControls();
        const started = startAdjusting(store, id, pending.controls);
        change(store, id);
        await arrive(pending);
        return {
          cropping: store.getState().cropTargetId,
          started: await started,
        };
      })
    );
    for (const outcome of outcomes) {
      expect(outcome).toStrictEqual({ cropping: null, started: false });
    }
  });
});
