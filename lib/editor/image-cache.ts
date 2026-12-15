import type { DesignDocument } from "@/lib/document/schema";
import type { EditorAsset } from "@/lib/editor/store";
import {
  IMAGE_PREPARE_TIMEOUT_MS,
  registerRenderPreparer,
  settleWithin,
} from "@/lib/export/prepare";

// Shared HTMLImageElement per URL. Images come from our same-origin storage
// proxy, so the canvas is never tainted and exports always work.
const cache = new Map<string, Promise<HTMLImageElement>>();
// Decoded images, the one used longest ago first
const loaded = new Map<string, HTMLImageElement>();

// Every image something on screen pins stays decoded: the open design's
// pages, a version preview. Of the rest (designs this tab had open before,
// library photos no page uses), keep the ones used most recently, so going
// back to the last design is quick but a long session doesn't hold every
// photo it saw.
const CLOSED_DESIGN_IMAGES = 16;

// assetId → URL for every asset the open editor knows, the viewer's whole
// library included; exports wait on these images
const assetUrls = new Map<string, string>();
// Who pins which image URLs: "editor", a version preview
const pins = new Map<string, ReadonlySet<string>>();

const isPinned = (url: string): boolean => {
  for (const urls of pins.values()) {
    if (urls.has(url)) {
      return true;
    }
  }
  return false;
};

const forgetClosedDesignImages = () => {
  const closed = [...loaded.keys()].filter((url) => !isPinned(url));
  // Only decoded images are in `loaded`, so a load in flight is never dropped
  const excess = Math.max(0, closed.length - CLOSED_DESIGN_IMAGES);
  for (const url of closed.slice(0, excess)) {
    loaded.delete(url);
    cache.delete(url);
  }
};

const markUsed = (url: string, image: HTMLImageElement) => {
  loaded.delete(url);
  loaded.set(url, image);
};

type LoadedListener = (image: HTMLImageElement) => void;

// What's on screen hears every successful decode of its URL, whoever asked
// for it, so an export retrying a picture that failed clears the failed
// node too. Only mounted watchers are here; each removes itself on unmount.
const listeners = new Map<string, Set<LoadedListener>>();

const notifyLoaded = (url: string, image: HTMLImageElement) => {
  for (const listener of listeners.get(url) ?? []) {
    listener(image);
  }
};

const onImageLoaded = (url: string, listener: LoadedListener): (() => void) => {
  let urlListeners = listeners.get(url);
  if (!urlListeners) {
    urlListeners = new Set();
    listeners.set(url, urlListeners);
  }
  const own = urlListeners;
  own.add(listener);
  return () => {
    own.delete(listener);
    if (own.size === 0 && listeners.get(url) === own) {
      listeners.delete(url);
    }
  };
};

// How many URLs something on screen watches (tests check none is left)
export const watchedImageCount = (): number => listeners.size;

export const getLoadedImage = (url: string): HTMLImageElement | undefined => {
  const image = loaded.get(url);
  if (image) {
    markUsed(url, image);
  }
  return image;
};

export const loadImage = (url: string): Promise<HTMLImageElement> => {
  let pending = cache.get(url);
  if (pending) {
    getLoadedImage(url);
    return pending;
  }
  const image = new Image();
  image.decoding = "async";
  image.src = url;
  pending = image.decode().then(() => {
    markUsed(url, image);
    forgetClosedDesignImages();
    notifyLoaded(url, image);
    return image;
  });
  // A failed URL isn't kept: the next load (an export's preparation, say)
  // tries it again
  pending.catch(() => cache.delete(url));
  cache.set(url, pending);
  return pending;
};

// Loads `url` for something on screen and reports the picture, or null when
// the load failed; a later successful load by anyone (an export retrying
// it) reports the picture, so a failure doesn't stick. Returns the stop,
// called on unmount.
export const watchImage = (
  url: string,
  report: (image: HTMLImageElement | null) => void
): (() => void) => {
  let active = true;
  let shown: HTMLImageElement | null = null;
  const show = (image: HTMLImageElement) => {
    if (active && image !== shown) {
      shown = image;
      report(image);
    }
  };
  const stop = onImageLoaded(url, show);
  const load = async () => {
    try {
      show(await loadImage(url));
    } catch {
      // A picture another load already brought stays
      if (active && !shown) {
        report(null);
      }
    }
  };
  load().catch(() => null);
  return () => {
    active = false;
    stop();
  };
};

// Only a lookup: being known doesn't keep an image decoded (pinImages does)
export const setAssetUrls = (assets: readonly EditorAsset[]) => {
  assetUrls.clear();
  for (const asset of assets) {
    assetUrls.set(asset.id, asset.url);
  }
};

// Keeps these images decoded for `owner`, in place of what it pinned before
export const pinImages = (owner: string, urls: Iterable<string>) => {
  pins.set(owner, new Set(urls));
  forgetClosedDesignImages();
};

export const unpinImages = (owner: string) => {
  pins.delete(owner);
  forgetClosedDesignImages();
};

// Looks up assets the editor hasn't seen yet (set by useAssetResolver)
let resolveAssets: ((ids: string[]) => Promise<void>) | null = null;

export const setAssetResolver = (
  resolver: ((ids: string[]) => Promise<void>) | null
) => {
  resolveAssets = resolver;
};

// The photos the document shows. A hidden element or one at 0% opacity adds
// no pixels (a download ignores its marks), so an export doesn't wait on
// its picture.
const photoIds = (document: DesignDocument): string[] =>
  document.elements.flatMap((element) =>
    (element.type === "image" ||
      element.type === "frame" ||
      element.type === "mockup") &&
    element.visible &&
    element.opacity > 0 &&
    element.assetId
      ? [element.assetId]
      : []
  );

// A collaborator's fresh upload: find its URL before drawing
const lookUpUnknown = async (ids: readonly string[]): Promise<void> => {
  const unknown = ids.filter((id) => !assetUrls.has(id));
  if (unknown.length > 0 && resolveAssets) {
    await resolveAssets(unknown);
  }
};

// Finds the document's photos the editor hasn't seen, within the export's
// wait, so a copy of the page drawn from the editor's assets has them
export const resolveDocumentAssets = (
  document: DesignDocument
): Promise<void> => settleWithin(lookUpUnknown(photoIds(document)));

const loadDocumentImages = async (document: DesignDocument): Promise<void> => {
  const ids = photoIds(document);
  await lookUpUnknown(ids);
  const urls = ids.flatMap((id) => assetUrls.get(id) ?? []);
  await Promise.allSettled(urls.map(loadImage));
};

// Within the export's wait for pictures: a stalled lookup or download
// leaves its node loading (a photo's placeholder, a mockup's empty screen),
// which downloads refuse with a clear error to try again (renderPage's
// failOnUnready); thumbnails and previews draw the placeholder
const waitForImages = (document: DesignDocument): Promise<void> =>
  settleWithin(loadDocumentImages(document), IMAGE_PREPARE_TIMEOUT_MS);

registerRenderPreparer(waitForImages);
