import type { Size } from "@/lib/document/geometry";
import type {
  DesignElement,
  FrameElement,
  MockupElement,
} from "@/lib/document/schema";
import { insertElement } from "@/lib/editor/document-ops";
import { fillFrame } from "@/lib/editor/frames";
import { fillMockup } from "@/lib/editor/mockups";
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

// Puts a picture from the library in a frame or a mockup
export const fillAfterAdjusting = (
  store: EditorStoreApi,
  target: Pick<FrameElement | MockupElement, "id" | "type">,
  asset: EditorAsset
) =>
  changeAfterAdjusting(store, (doc) =>
    target.type === "frame"
      ? fillFrame(doc, target.id, asset)
      : fillMockup(doc, target.id, asset.id, asset)
  );
