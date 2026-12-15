import type { DesignDocument } from "@/lib/document/schema";
import { pinImages, setAssetUrls, unpinImages } from "@/lib/editor/image-cache";
import { selectWholeDesign } from "@/lib/editor/store";
import type {
  EditorAsset,
  EditorStore,
  EditorStoreApi,
} from "@/lib/editor/store";

const EDITOR = "editor";

// The URLs of the photos these documents draw, hidden ones included (showing
// one again shouldn't decode it again). The editor's assets are the viewer's
// whole library plus the design's, so only what a page uses counts.
export const imageUrlsOf = (
  documents: readonly DesignDocument[],
  assets: readonly EditorAsset[]
): string[] => {
  const ids = new Set(
    documents.flatMap((document) =>
      document.elements.flatMap((element) =>
        (element.type === "image" || element.type === "frame") &&
        element.assetId
          ? [element.assetId]
          : []
      )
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
