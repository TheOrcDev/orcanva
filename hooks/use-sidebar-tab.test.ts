import { beforeEach, expect, it } from "vitest";

import {
  endPictureTarget,
  getPictureTarget,
  requestSidebarTab,
  syncPictureTarget,
} from "@/hooks/use-sidebar-tab";

const isMockup = () => true;

beforeEach(() => {
  endPictureTarget();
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
