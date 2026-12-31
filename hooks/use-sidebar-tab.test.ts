import { beforeEach, expect, it, vi } from "vitest";

import {
  endPictureTarget,
  getPictureTarget,
  requestSidebarTab,
  syncPictureTarget,
  usePictureTarget,
  useSidebarRequest,
} from "@/hooks/use-sidebar-tab";

// Exercise the client subscriptions, including their unmount callbacks.
// Server rendering always returns a null picture target.
const { cleanups } = vi.hoisted(() => ({ cleanups: [] as (() => void)[] }));
vi.mock("react", () => ({
  useSyncExternalStore: (
    subscribe: (listener: () => void) => () => void,
    read: () => unknown
  ) => {
    cleanups.push(subscribe(() => {}));
    return read();
  },
}));

const isMockup = () => true;

beforeEach(() => {
  endPictureTarget();
});

it("ends a pick when leaving the editor or switching layouts, not when a picture control unmounts", () => {
  useSidebarRequest();
  requestSidebarTab("uploads", "mockup-1");
  expect(usePictureTarget()).toBe("mockup-1");

  // Hiding the Add picture control must leave the new pick intact.
  cleanups.pop()?.();
  expect(getPictureTarget()).toBe("mockup-1");
  // Back navigation or a layout change removes the sidebar or mobile bar.
  cleanups.pop()?.();
  expect(getPictureTarget()).toBeNull();
});

it("ends a mockup's picture target when the sidebar leaves Uploads, so opening it again adds pictures", () => {
  requestSidebarTab("uploads", "mockup-1");
  expect(getPictureTarget()).toBe("mockup-1");

  // The sidebar (or a phone's tab bar) switching to Layers
  endPictureTarget();
  expect(getPictureTarget()).toBeNull();

  // Opening Uploads again, by a request without a mockup
  requestSidebarTab("uploads");
  expect(getPictureTarget()).toBeNull();
});

it("ends the picture target once something else is selected, and selecting the mockup again doesn't bring it back", () => {
  requestSidebarTab("uploads", "mockup-1");
  syncPictureTarget(["mockup-1"], isMockup);
  expect(getPictureTarget()).toBe("mockup-1");

  syncPictureTarget(["text-1"], isMockup);
  expect(getPictureTarget()).toBeNull();

  syncPictureTarget(["mockup-1"], isMockup);
  expect(getPictureTarget()).toBeNull();
});

it("ends the picture target when the mockup is deselected, joined by another selection, or deleted", () => {
  for (const [selectedIds, exists] of [
    [[], true],
    [["mockup-1", "text-1"], true],
    [["mockup-1"], false],
  ] as const) {
    requestSidebarTab("uploads", "mockup-1");
    syncPictureTarget(selectedIds, () => exists);
    expect(getPictureTarget()).toBeNull();
  }
});

it("keeps a newer target when an older one's selection check runs", () => {
  requestSidebarTab("uploads", "mockup-2");
  endPictureTarget("mockup-1");
  expect(getPictureTarget()).toBe("mockup-2");
});
