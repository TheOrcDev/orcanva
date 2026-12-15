import type { PageView } from "@/lib/collab/changeset";
import { createMockupElement } from "@/lib/document/factories";
import type { Size } from "@/lib/document/geometry";
import { MAX_ELEMENTS } from "@/lib/document/schema";
import type {
  DesignDocument,
  ImageCrop,
  MockupElement,
} from "@/lib/document/schema";
import { insertElement } from "@/lib/editor/document-ops";
import { fillMockup, setMockupCrop } from "@/lib/editor/mockups";
import { changedInOpenStep, selectDocument } from "@/lib/editor/store";
import type { EditorStoreApi } from "@/lib/editor/store";
import type { DeviceMockup } from "@/lib/mockups/catalog";

// Where a handed-over picture goes, worked out when the handoff starts
// (hooks/use-mockup-handoff.ts): the page on screen then and the empty
// mockup put there for it. The upload takes a while, and by the time it's
// done the viewer may be on another page and a collaborator may have
// changed that mockup, so the picture goes by these and not by what's on
// screen at the end.
export interface HandoffTarget {
  pageId: string;
  mockupId: string;
  deviceId: string;
}

// The uploaded picture and how it was framed on the mockups page
interface HandoffPicture {
  assetId: string;
  photo: Size;
  crop: ImageCrop | null;
}

const pageSize = (document: DesignDocument): Size => ({
  height: document.height,
  width: document.width,
});

// A mockup of `deviceId` that's free to take a picture: there, unlocked and
// empty
const isOpenMockup = (
  element: DesignDocument["elements"][number] | undefined,
  deviceId: string
): element is MockupElement =>
  element?.type === "mockup" &&
  element.deviceId === deviceId &&
  !element.locked &&
  element.assetId === null;

// The page's first mockup of that device free to take a picture
const openMockupOf = (
  document: DesignDocument,
  deviceId: string
): MockupElement | undefined =>
  document.elements.find((element): element is MockupElement =>
    isOpenMockup(element, deviceId)
  );

// An empty mockup to put the picture on as the handoff starts: the page's
// own when it has one (a design made by "New design" on the mockups page),
// a new one in the middle otherwise, as an undo step of its own (never part
// of a drag or crop under way, so cancelling that leaves it). Returns where
// it is, for the picture to go there once it's uploaded, whatever page is
// on screen by then.
export const placeHandoffMockup = (
  store: EditorStoreApi,
  device: DeviceMockup
): HandoffTarget => {
  const state = store.getState();
  const document = selectDocument(state);
  const pageId = state.activePageId;
  const existing = openMockupOf(document, device.id);
  if (existing) {
    state.select([existing.id]);
    return { deviceId: device.id, mockupId: existing.id, pageId };
  }
  const element = createMockupElement(pageSize(document), device);
  state.change((doc) => insertElement(doc, element), { ownStep: true });
  state.select([element.id]);
  return { deviceId: device.id, mockupId: element.id, pageId };
};

// Where the picture lands: on the target mockup when it's still on its
// page, still that device, unlocked and empty. Otherwise it's not ours to
// change any more (deleted, switched to a device the crop wasn't chosen
// for, locked, or filled by someone else), so a new mockup with the
// picture goes on the target's page beside it, never over newer work. When
// that page is gone too, the page on screen takes it, since the viewer
// still asked for the picture. `mockupId` null means a new mockup. A
// target that `busy` says a change under way (a drag) has changed is left
// too: cancelling that change would take the picture off it. (The target
// is empty, so there's no framing on it to lose and its crop isn't
// checked.)
export const handoffPlacement = (
  pages: readonly PageView[],
  activePageId: string,
  target: HandoffTarget,
  busy: (id: string) => boolean = () => false
): { pageId: string; mockupId: string | null } => {
  const page = pages.find((entry) => entry.id === target.pageId);
  if (!page) {
    return { mockupId: null, pageId: activePageId };
  }
  const mockup = page.doc.document.elements.find(
    (element) => element.id === target.mockupId
  );
  return isOpenMockup(mockup, target.deviceId) && !busy(mockup.id)
    ? { mockupId: mockup.id, pageId: page.id }
    : { mockupId: null, pageId: page.id };
};

// The picture on the mockup, framed as it was on the mockups page
const showPicture = (
  document: DesignDocument,
  id: string,
  { assetId, crop, photo }: HandoffPicture
): DesignDocument => {
  const filled = fillMockup(document, id, assetId, photo);
  return crop ? setMockupCrop(filled, id, crop) : filled;
};

// Puts the uploaded picture where handoffPlacement says, as an undo step
// of its own (never part of a drag or crop under way, so cancelling that
// leaves the picture), selecting it when it's on the page on screen.
// Resolves to the mockup's id, or null when nothing could change (the
// element limit).
export const putHandoffPicture = (
  store: EditorStoreApi,
  target: HandoffTarget,
  device: DeviceMockup,
  picture: HandoffPicture
): string | null => {
  const state = store.getState();
  const { mockupId, pageId } = handoffPlacement(
    state.pages,
    state.activePageId,
    target,
    (id) => changedInOpenStep(state, id)
  );
  const page = state.pages.find((entry) => entry.id === pageId);
  if (!page) {
    return null;
  }
  const before = page.doc.document;
  const fresh =
    mockupId === null ? createMockupElement(pageSize(before), device) : null;
  const id = mockupId ?? fresh?.id;
  if (id === undefined) {
    return null;
  }
  const recipe = (document: DesignDocument) =>
    showPicture(fresh ? insertElement(document, fresh) : document, id, picture);

  if (pageId === state.activePageId) {
    // `change` refuses past the element limit and says so
    state.change(recipe, { ownStep: true });
  } else {
    // Another page than the one on screen: only that page changes
    const elements = state.pages.reduce(
      (count, entry) => count + entry.doc.document.elements.length,
      0
    );
    if (fresh && elements + 1 > MAX_ELEMENTS) {
      return null;
    }
    state.changeAllPages(
      (document) => (document === before ? recipe(document) : document),
      { ownStep: true }
    );
  }

  const after = store.getState();
  const landed = after.pages
    .find((entry) => entry.id === pageId)
    ?.doc.document.elements.some(
      (element) =>
        element.id === id &&
        element.type === "mockup" &&
        element.assetId === picture.assetId
    );
  if (!landed) {
    return null;
  }
  if (pageId === after.activePageId) {
    after.select([id]);
  }
  return id;
};
