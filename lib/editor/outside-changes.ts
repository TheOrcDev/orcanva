import { createImageElement } from "@/lib/document/factories";
import type { Size } from "@/lib/document/geometry";
import type {
  DesignElement,
  FrameElement,
  MockupElement,
} from "@/lib/document/schema";
import { findElement, insertElement } from "@/lib/editor/document-ops";
import { fillFrame } from "@/lib/editor/frames";
import { fillMockup } from "@/lib/editor/mockups";
import { isFillTarget } from "@/lib/editor/photo-drop";
import type { FillAim } from "@/lib/editor/photo-drop";
import { selectDocument } from "@/lib/editor/store";
import type { EditorAsset, EditorStoreApi } from "@/lib/editor/store";
import { changeAfterAdjusting } from "@/lib/mockups/adjust-picture";

// Changes from outside a crop's own controls (a click in a sidebar panel, a
// drop on the canvas), which can come while a crop or a mockup's "Adjust
// picture" is under way. Each keeps that adjustment first
// (`changeAfterAdjusting`), so it's an undo step of its own that
// cancelling the adjustment can't take back.

// Builds an element for the page size, adds it on top and selects it
export const insertAfterAdjusting = (
  store: EditorStoreApi,
  build: (page: Size) => DesignElement
): DesignElement => {
  const document = selectDocument(store.getState());
  const element = build({ height: document.height, width: document.width });
  changeAfterAdjusting(store, (doc) => insertElement(doc, element));
  store.getState().select([element.id]);
  return element;
};

// What a library picture meant for a frame or a mockup did: filled it,
// was added as an image of its own because the target no longer takes it,
// or nothing (the design can't change)
type FillOutcome = "filled" | "inserted" | "unchanged";

// Puts a picture from the library in a frame or a mockup. The target is
// checked again once the adjustment is kept, against the design as it is
// then, by how the picture was aimed at it (`isFillTarget`): a lock or
// delete that waited for the adjustment (or a collaborator's), or a hide
// for a picture dropped on the canvas, makes the picture an image of its
// own instead, built by `fallback` and selected; a target it filled is
// selected. One sent from a panel to the selected element ("panel") may
// fill it while it's hidden, as the panel's upload does.
export const fillAfterAdjusting = (
  store: EditorStoreApi,
  target: Pick<FrameElement | MockupElement, "id" | "type">,
  asset: EditorAsset,
  fallback: (page: Size) => DesignElement = (page) =>
    createImageElement(asset, page),
  aim: FillAim = "canvas"
): FillOutcome => {
  // Set by the recipe, which runs inside changeAfterAdjusting
  const result: { outcome: FillOutcome; inserted?: DesignElement } = {
    outcome: "unchanged",
  };
  changeAfterAdjusting(store, (doc) => {
    const current = findElement(doc, target.id);
    if (current?.type === target.type && isFillTarget(current, asset.id, aim)) {
      result.outcome = "filled";
      return current.type === "frame"
        ? fillFrame(doc, current.id, asset)
        : fillMockup(doc, current.id, asset.id, asset);
    }
    result.inserted = fallback({ height: doc.height, width: doc.width });
    result.outcome = "inserted";
    return insertElement(doc, result.inserted);
  });
  const { inserted, outcome } = result;
  if (!inserted) {
    if (outcome === "filled") {
      store.getState().select([target.id]);
    }
    return outcome;
  }
  // Refused (the element limit): nothing to select
  if (!findElement(selectDocument(store.getState()), inserted.id)) {
    return "unchanged";
  }
  store.getState().select([inserted.id]);
  return outcome;
};
