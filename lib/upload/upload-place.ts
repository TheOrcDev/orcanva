import { isDeepEqual } from "@/lib/collab/equal";
import {
  createImageElement,
  createMockupElement,
} from "@/lib/document/factories";
import type { Point, Size } from "@/lib/document/geometry";
import { MAX_ELEMENTS } from "@/lib/document/schema";
import type { DesignDocument, DesignElement } from "@/lib/document/schema";
import { findElement, insertElement } from "@/lib/editor/document-ops";
import { fillFrame } from "@/lib/editor/frames";
import { fillMockup } from "@/lib/editor/mockups";
import { takesPicture } from "@/lib/editor/photo-drop";
import type { FillAim } from "@/lib/editor/photo-drop";
import type { EditorAsset, EditorStoreApi } from "@/lib/editor/store";
import { changedInOpenStep, selectDocument } from "@/lib/editor/store";
import { findDevice } from "@/lib/mockups/catalog";

// Where an upload goes, worked out when it starts: the page on screen then
// and the frame it was dropped on or the mockup picked in the panel as it was
// then. The upload takes a while, and by the time it's done the viewer may
// be on another page and the target may have changed, so the picture goes
// by these and not by what's on screen at the end (as a mockups-page
// handoff does, lib/mockups/handoff-target.ts).
export interface UploadSpot {
  pageId: string;
  target: UploadTarget | null;
}

interface UploadTarget {
  id: string;
  type: "frame" | "mockup";
  // The mockup's device (null for a frame)
  deviceId: string | null;
  // The picture it showed (null when empty)
  assetId: string | null;
  // How it showed it: everything filling it sets afresh (fillFrame,
  // fillMockup) besides the picture, so newer framing isn't lost
  look: TargetLook;
}

type FillTarget = Extract<DesignElement, { type: "frame" | "mockup" }>;

type TargetLook =
  | Pick<FillTarget, "crop">
  | Pick<
      Extract<FillTarget, { type: "frame" }>,
      "crop" | "filter" | "flipX" | "flipY"
    >;

const lookOf = (element: FillTarget): TargetLook =>
  element.type === "frame"
    ? {
        crop: element.crop,
        filter: element.filter,
        flipX: element.flipX,
        flipY: element.flipY,
      }
    : { crop: element.crop };

const targetOf = (element: FillTarget): UploadTarget => ({
  assetId: element.assetId,
  deviceId: element.type === "mockup" ? element.deviceId : null,
  id: element.id,
  look: lookOf(element),
  type: element.type,
});

// The page on screen and the target as they are now. A target that isn't
// on that page, isn't a frame or a mockup, or is locked takes nothing.
// Whether it must be visible depends on how the upload was aimed at it,
// which `placeUpload` checks when it lands.
export const recordSpot = (
  store: EditorStoreApi,
  targetId: string | undefined
): UploadSpot => {
  const state = store.getState();
  const element = targetId
    ? findElement(selectDocument(state), targetId)
    : undefined;
  return {
    pageId: state.activePageId,
    target:
      element && takesPicture(element, "panel") ? targetOf(element) : null,
  };
};

// The target is still ours to fill: there, still taking a picture aimed at
// it that way (unlocked, and visible for a drop on the canvas), the same
// device and showing what it showed, framed as it was, when the upload
// started. Otherwise someone changed it meanwhile and the picture mustn't
// go over that.
const isUnchanged = (
  element: DesignElement | undefined,
  target: UploadTarget,
  aim: FillAim
): element is FillTarget =>
  element !== undefined &&
  takesPicture(element, aim) &&
  element.type === target.type &&
  element.assetId === target.assetId &&
  (element.type !== "mockup" || element.deviceId === target.deviceId) &&
  isDeepEqual(lookOf(element), target.look);

const pageSize = (document: DesignDocument): Size => ({
  height: document.height,
  width: document.width,
});

interface Placement {
  // The element the picture is on
  id: string;
  // How many elements it adds
  added: number;
  recipe: (document: DesignDocument) => DesignDocument;
}

// The picture fills the target when it's unchanged. When it isn't, a
// mockup's picture goes in a new mockup of that device (as the mockups
// page's handoff does) and a frame's in a new image, so newer work stays.
const placementOn = (
  document: DesignDocument,
  target: UploadTarget | null,
  // The target as it is now, when it's on this page
  element: DesignElement | undefined,
  asset: EditorAsset,
  name: string,
  at: Point | undefined,
  aim: FillAim
): Placement => {
  if (target && isUnchanged(element, target, aim)) {
    return {
      added: 0,
      id: target.id,
      recipe: (doc) =>
        target.type === "frame"
          ? fillFrame(doc, target.id, asset)
          : fillMockup(doc, target.id, asset.id, asset),
    };
  }
  const device =
    aim === "panel" && target?.type === "mockup" && target.deviceId
      ? findDevice(target.deviceId)
      : undefined;
  const fresh = device
    ? createMockupElement(pageSize(document), device, asset.id, asset)
    : createImageElement({ ...asset, name }, pageSize(document), at);
  return {
    added: 1,
    id: fresh.id,
    recipe: (doc) => insertElement(doc, fresh),
  };
};

const shows = (
  store: EditorStoreApi,
  pageId: string,
  id: string,
  assetId: string
): boolean =>
  store
    .getState()
    .pages.find((page) => page.id === pageId)
    ?.doc.document.elements.some(
      (element) =>
        element.id === id &&
        (element.type === "image" ||
          element.type === "frame" ||
          element.type === "mockup") &&
        element.assetId === assetId
    ) ?? false;

type PlaceResult =
  | { status: "placed"; id: string }
  // The design has no room for another element
  | { status: "full" }
  // Nothing could change (e.g. the editor is outdated)
  | { status: "unchanged" };

// Puts the uploaded picture on the page the upload started on (the page on
// screen when that page is gone), as an undo step of its own (never part
// of a drag or crop under way), selecting it when that page is on screen.
// `at` is where it was dropped on the canvas: a target it was dropped on
// must still be visible to be filled. Without it the upload came from a
// panel, for the element selected there, which may be hidden.
export const placeUpload = (
  store: EditorStoreApi,
  spot: UploadSpot,
  asset: EditorAsset,
  name: string,
  at: Point | undefined
): PlaceResult => {
  const state = store.getState();
  const recorded = state.pages.find((page) => page.id === spot.pageId);
  const page =
    recorded ?? state.pages.find((entry) => entry.id === state.activePageId);
  if (!page) {
    return { status: "unchanged" };
  }
  const before = page.doc.document;
  // The target and the drop point belong to the recorded page; on the
  // page on screen instead the picture goes in the middle. A target that a
  // change still under way (a drag, a crop) has changed counts as changed:
  // cancelling that change would take the picture off it too.
  const element =
    recorded && spot.target && !changedInOpenStep(state, spot.target.id)
      ? findElement(before, spot.target.id)
      : undefined;
  const aim: FillAim = at ? "canvas" : "panel";
  const { added, id, recipe } = placementOn(
    before,
    spot.target,
    element,
    asset,
    name,
    recorded ? at : undefined,
    aim
  );

  if (page.id === state.activePageId) {
    // `change` refuses past the element limit and says so
    state.change(recipe, { ownStep: true });
  } else {
    // Another page than the one on screen: only that page changes
    const elements = state.pages.reduce(
      (count, entry) => count + entry.doc.document.elements.length,
      0
    );
    if (elements + added > MAX_ELEMENTS) {
      return { status: "full" };
    }
    state.changeAllPages(
      (document) => (document === before ? recipe(document) : document),
      { ownStep: true }
    );
  }

  if (!shows(store, page.id, id, asset.id)) {
    return { status: "unchanged" };
  }
  const after = store.getState();
  if (page.id === after.activePageId) {
    after.select([id]);
  }
  return { id, status: "placed" };
};
