import type { DesignDocument, DesignElement } from "@/lib/document/schema";
import { pinImages, setAssetUrls, unpinImages } from "@/lib/editor/image-cache";
import { selectWholeDesign } from "@/lib/editor/store";
import type {
  EditorAsset,
  EditorStore,
  EditorStoreApi,
} from "@/lib/editor/store";

const EDITOR = "editor";

// The photo an element draws: an image's, a frame's or the one on a
// mockup's screen
const photoIdOf = (element: DesignElement): string | null => {
  switch (element.type) {
    case "frame":
    case "image":
    case "mockup": {
      return element.assetId;
    }
    default: {
      return null;
    }
  }
};

// The URLs of the photos these documents draw, hidden ones included (showing
// one again shouldn't decode it again). The editor's assets are the viewer's
// whole library plus the design's, so only what a page uses counts.
const imageUrlsOf = (
  documents: readonly DesignDocument[],
  assets: readonly EditorAsset[]
): string[] => {
  const ids = new Set(
    documents.flatMap((document) =>
      document.elements.flatMap((element) => {
        const id = photoIdOf(element);
        return id ? [id] : [];
      })
    )
  );
  return assets.flatMap((asset) => (ids.has(asset.id) ? [asset.url] : []));
};

const sync = (state: EditorStore) => {
  setAssetUrls(state.assets);
  pinImages(
    EDITOR,
    imageUrlsOf([selectWholeDesign(state), state.doc.document], state.assets)
  );
};

// Keeps the export preloader's assetId → URL map current, and the images the
// open design's pages use decoded, until the editor closes
export const watchEditorImages = (store: EditorStoreApi): (() => void) => {
  sync(store.getState());
  const unsubscribe = store.subscribe((state, previous) => {
    if (
      state.assets !== previous.assets ||
      state.pages !== previous.pages ||
      state.doc !== previous.doc
    ) {
      sync(state);
    }
  });
  return () => {
    unsubscribe();
    unpinImages(EDITOR);
  };
};

// Keeps a preview's images decoded while it's on screen; call the result
// when it closes
export const holdImages = (
  owner: string,
  documents: readonly DesignDocument[],
  assets: readonly EditorAsset[]
): (() => void) => {
  pinImages(owner, imageUrlsOf(documents, assets));
  return () => unpinImages(owner);
};
