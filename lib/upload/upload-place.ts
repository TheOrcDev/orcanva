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
import type { EditorAsset, EditorStoreApi } from "@/lib/editor/store";
import { selectDocument } from "@/lib/editor/store";
import { findDevice } from "@/lib/mockups/catalog";

// Where an upload goes, worked out when it starts: the page on screen then
// and, when it was dropped on one, the frame or mockup it fills as it was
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
}

type FillTarget = Extract<DesignElement, { type: "frame" | "mockup" }>;

const targetOf = (element: FillTarget): UploadTarget => ({
  assetId: element.assetId,
  deviceId: element.type === "mockup" ? element.deviceId : null,
  id: element.id,
  type: element.type,
});

// The page on screen and the target as they are now. A target that isn't
// on that page, isn't a frame or a mockup, or is locked takes nothing.
export const recordSpot = (
  store: EditorStoreApi,
  targetId: string | undefined
): UploadSpot => {
  const state = store.getState();
  const element = targetId
    ? findElement(selectDocument(state), targetId)
    : undefined;
  const fillable =
    (element?.type === "frame" || element?.type === "mockup") &&
    !element.locked;
  return {
    pageId: state.activePageId,
    target: fillable ? targetOf(element) : null,
  };
};

// The target is still ours to fill: there, unlocked, the same device and
// showing what it showed when the upload started. Otherwise someone
// changed it meanwhile and the picture mustn't go over that.
const isUnchanged = (
  element: DesignElement | undefined,
  target: UploadTarget
): element is FillTarget =>
  (element?.type === "frame" || element?.type === "mockup") &&
  element.type === target.type &&
  !element.locked &&
  element.assetId === target.assetId &&
  (element.type !== "mockup" || element.deviceId === target.deviceId);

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
  at: Point | undefined
): Placement => {
  if (target && isUnchanged(element, target)) {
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
    target?.type === "mockup" && target.deviceId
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
// screen when that page is gone), as one undo step, selecting it when that
// page is on screen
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
  // page on screen instead the picture goes in the middle
  const element =
    recorded && spot.target ? findElement(before, spot.target.id) : undefined;
  const { added, id, recipe } = placementOn(
    before,
    spot.target,
    element,
    asset,
    name,
    recorded ? at : undefined
  );

  if (page.id === state.activePageId) {
    // `change` refuses past the element limit and says so
    state.change(recipe);
  } else {
    // Another page than the one on screen: only that page changes
    const elements = state.pages.reduce(
      (count, entry) => count + entry.doc.document.elements.length,
      0
    );
    if (elements + added > MAX_ELEMENTS) {
      return { status: "full" };
    }
    state.changeAllPages((document) =>
      document === before ? recipe(document) : document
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
