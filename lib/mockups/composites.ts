// The editor's mockup composites: what size each is drawn at, and a cache
// that lets mockups showing the same device, picture, crop and size share
// one canvas. A device's composite is up to 2,000 px a side (16 MB of
// pixels), so forty copies of one mockup mustn't hold forty of them.
import type { Size } from "@/lib/document/geometry";
import type { DesignDocument, ImageCrop } from "@/lib/document/schema";
import { drawsPicture } from "@/lib/editor/draws-picture";
import { findDevice } from "@/lib/mockups/catalog";

// The largest pixel ratio a download draws a page at: 2× for PNG, JPG and
// WebP and for a PDF's pages (components/editor/export-popover.tsx), and up
// to 4× for the agent's download tool (lib/webmcp/tools.ts). A composite has
// at least this many pixels per design pixel (or the whole art), so no
// download is softer than the device art allows.
export const MAX_EXPORT_PIXEL_RATIO = 4;
// Screens denser than this get no sharper mockups
const MAX_SCREEN_PIXEL_RATIO = 3;
// A composite's size is a whole number of eighths of the art, so a resize
// or a zoom only redraws when it crosses one, and close sizes share
const RASTER_STEPS = 8;

// Canvas pixels per design pixel on screen: the zoom times the screen's
// density (capped)
export const screenPixelRatio = (zoom: number, devicePixelRatio: number) =>
  zoom * Math.min(MAX_SCREEN_PIXEL_RATIO, Math.max(1, devicePixelRatio || 1));

// The fraction of the device art a mockup drawn `drawn` big on the page is
// composited at: enough pixels for the largest download and for the screen
// (`screenRatio`, screenPixelRatio), rounded up to an eighth, and never
// more than the art
export const mockupRasterScale = (
  art: Size,
  drawn: Size,
  screenRatio: number
): number => {
  const ratio = Math.max(MAX_EXPORT_PIXEL_RATIO, screenRatio);
  const needed = Math.max(
    (drawn.width * ratio) / art.width,
    (drawn.height * ratio) / art.height
  );
  return Math.min(
    1,
    Math.max(1, Math.ceil(needed * RASTER_STEPS)) / RASTER_STEPS
  );
};

// The art's size at `scale` (mockupRasterScale), in its proportions
export const rasterSizeAt = (art: Size, scale: number): Size =>
  scale >= 1
    ? art
    : {
        height: Math.max(1, Math.ceil(art.height * scale)),
        width: Math.max(1, Math.ceil(art.width * scale)),
      };

// A number per picture object (the image cache hands every node showing an
// asset the same one), weakly held
const pictureIds = new WeakMap<object, number>();
let nextPictureId = 0;

const pictureId = (picture: object): number => {
  let id = pictureIds.get(picture);
  if (id === undefined) {
    id = nextPictureId;
    nextPictureId += 1;
    pictureIds.set(picture, id);
  }
  return id;
};

interface CompositeLook {
  deviceId: string;
  // Null: the empty screen, whatever the crop
  photo: object | null;
  crop: ImageCrop | null;
  size: Size;
}

// Mockups with the same key draw the same pixels
export const compositeKey = ({
  crop,
  deviceId,
  photo,
  size,
}: CompositeLook): string => {
  const raster = `${size.width}x${size.height}`;
  if (!photo) {
    return `${deviceId}|empty|${raster}`;
  }
  const framing = crop
    ? `${crop.x},${crop.y},${crop.width},${crop.height}`
    : "cover";
  return `${deviceId}|${pictureId(photo)}|${framing}|${raster}`;
};

interface CompositeCacheOptions<Value> {
  // A new value for a key nobody holds. `previous` is the one its first
  // holder showed before, if any, to show until it's drawn.
  create: (previous: Value | undefined) => Value;
  // Evicted: free what it holds now
  dispose: (value: Value) => void;
  // Its last holder let go; it's kept, idle, until evicted
  idle?: (value: Value) => void;
  // Idle values kept past their last holder (a crop undone, a node that
  // remounts), the least recently used evicted first
  maxIdle: number;
}

export interface CompositeCache<Value> {
  // Holds `to` and lets go of `from` (null: nothing held yet). `fresh`:
  // the value is new to `to`, made or moved over from `from` when nobody
  // else held that, so it must be drawn.
  swap: (from: string | null, to: string) => { value: Value; fresh: boolean };
  release: (key: string) => void;
  // How many hold `key` (0 when idle or not kept)
  holders: (key: string) => number;
  // Values kept, held or idle
  readonly size: number;
}

interface Entry<Value> {
  value: Value;
  refs: number;
}

// A refcounted cache: a value lives while something holds it, then a few
// stay idle before they're disposed. Maps keep insertion order, and going
// idle re-inserts, so the first idle entry is the least recently used.
export const createCompositeCache = <Value>({
  create,
  dispose,
  idle,
  maxIdle,
}: CompositeCacheOptions<Value>): CompositeCache<Value> => {
  const entries = new Map<string, Entry<Value>>();
  let idleCount = 0;

  const evict = () => {
    for (const [key, entry] of entries) {
      if (idleCount <= maxIdle) {
        return;
      }
      if (entry.refs === 0) {
        entries.delete(key);
        idleCount -= 1;
        dispose(entry.value);
      }
    }
  };

  const release = (key: string) => {
    const entry = entries.get(key);
    if (!entry || entry.refs === 0) {
      return;
    }
    entry.refs -= 1;
    if (entry.refs > 0) {
      return;
    }
    entries.delete(key);
    entries.set(key, entry);
    idleCount += 1;
    idle?.(entry.value);
    evict();
  };

  const swap = (from: string | null, to: string) => {
    const existing = entries.get(to);
    if (existing && from === to) {
      return { fresh: false, value: existing.value };
    }
    if (existing) {
      if (existing.refs === 0) {
        idleCount -= 1;
      }
      existing.refs += 1;
      if (from !== null) {
        release(from);
      }
      return { fresh: false, value: existing.value };
    }
    const previous = from === null ? undefined : entries.get(from);
    if (from !== null && previous?.refs === 1) {
      // Only this holder showed it: draw the new look over it in place
      entries.delete(from);
      entries.set(to, previous);
      return { fresh: true, value: previous.value };
    }
    const value = create(previous?.value);
    entries.set(to, { refs: 1, value });
    if (from !== null) {
      release(from);
    }
    return { fresh: true, value };
  };

  return {
    holders: (key) => entries.get(key)?.refs ?? 0,
    release,
    get size() {
      return entries.size;
    },
    swap,
  };
};

// The tags of the mockup work an export of a page waits for
// (hooks/use-mockup-canvas.ts): each drawn mockup's element (its picture
// loading) and its device (device art loading, composites). Another page's
// mockup, even of the same device, never holds it up with its picture, and
// a page without mockups waits for none. A hidden mockup, or one at 0%,
// isn't mounted, so it has none.
export const pageMockupTags = (document: DesignDocument): ReadonlySet<string> =>
  new Set(
    document.elements.flatMap((element) =>
      element.type === "mockup" && drawsPicture(element)
        ? [element.id, findDevice(element.deviceId)?.id ?? element.deviceId]
        : []
    )
  );
