import type { DesignDocument } from "@/lib/document/schema";
import { findElement } from "@/lib/editor/document-ops";
import { selectDocument } from "@/lib/editor/store";
import type { EditorStore, EditorStoreApi } from "@/lib/editor/store";
import { findDevice } from "@/lib/mockups/catalog";

// Code fetched once, shared by everything waiting for it. A fetch that
// fails is tried again by the next `load`.
export interface Preload {
  done: () => boolean;
  load: () => Promise<void>;
}

export const preloadOnce = (fetch: () => Promise<unknown>): Preload => {
  let loading: Promise<void> | undefined;
  let loaded = false;
  const run = async () => {
    try {
      await fetch();
      loaded = true;
    } catch (error) {
      loading = undefined;
      throw error;
    }
  };
  return {
    done: () => loaded,
    load: () => {
      loading ??= run();
      return loading;
    },
  };
};

// Changes the design from a mockup's panel as an undo step of its own: an
// adjustment of the picture under way is kept first, so cancelling it
// doesn't take the change back (nor undoing the change, the adjustment)
export const changeAfterAdjusting = (
  store: EditorStoreApi,
  recipe: (document: DesignDocument) => DesignDocument
) => {
  const state = store.getState();
  state.finishCrop(true);
  state.change(recipe);
};

// After waiting for the controls: still a filled, unlocked mockup of a
// known device, with nothing else started meanwhile
const stillAdjustable = (state: EditorStore, id: string) => {
  const element = findElement(selectDocument(state), id);
  const busy =
    state.cropTargetId !== null ||
    state.eraseTargetId !== null ||
    state.pageCrop !== null ||
    state.commentMode ||
    state.previewVersionId !== null;
  return (
    !busy &&
    element?.type === "mockup" &&
    element.assetId !== null &&
    !element.locked &&
    findDevice(element.deviceId) !== undefined
  );
};

// Starts crop mode on an element. For a mockup it waits for its overlay and
// toolbar (`controls`, loaded apart from the editor), so Escape, the
// toolbar and pinching the picture work from the start. True when it
// started.
export const startAdjusting = async (
  store: EditorStoreApi,
  id: string,
  controls: Preload
): Promise<boolean> => {
  const element = findElement(selectDocument(store.getState()), id);
  if (element?.type !== "mockup" || controls.done()) {
    store.getState().startCrop(id);
    return true;
  }
  try {
    await controls.load();
  } catch {
    return false;
  }
  if (!stillAdjustable(store.getState(), id)) {
    return false;
  }
  store.getState().startCrop(id);
  return true;
};
