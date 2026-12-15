import type { DesignDocument } from "@/lib/document/schema";

// Waits until everything the document draws is loaded (fonts, images), so
// exports and thumbnails never capture fallback fonts or missing images.
// Loaders register here as element types that need them are added.
const preparers: ((document: DesignDocument) => Promise<void>)[] = [];

export const registerRenderPreparer = (
  preparer: (document: DesignDocument) => Promise<void>
) => {
  if (!preparers.includes(preparer)) {
    preparers.push(preparer);
  }
};

// Waits that start once the preparers above have settled: a node redrawn
// with something that loaded late (a mockup's composite, once its picture
// decodes) paints only after React commits it, so the export waits for
// that paint too rather than catching the node still loading. Each gets
// the document being drawn, and waits only for its page's paints: a page of
// a multi-page download mustn't wait on a mockup stalled on another page.
type PaintWaiter = (document: DesignDocument) => Promise<void>;

const paintWaiters: PaintWaiter[] = [];

export const registerPaintWaiter = (waiter: PaintWaiter) => {
  if (!paintWaiters.includes(waiter)) {
    paintWaiters.push(waiter);
  }
};

// Longest an export waits on one preparer (effects, a mockup's composite,
// an asset lookup), so preparation always settles and the download's own
// checks can explain what's missing
export const PREPARE_TIMEOUT_MS = 10_000;

// Longest an export waits for pictures to download and decode. Longer than
// PREPARE_TIMEOUT_MS: a big photo on a slow connection is still coming, and
// an export used to wait for it however long it took; this only stops a
// request that stalled from holding the download forever.
export const IMAGE_PREPARE_TIMEOUT_MS = 60_000;

// Settles once `work` does or `timeoutMs` pass, whichever is first, never
// rejecting. The timer goes when `work` wins; when the deadline wins, `work`
// keeps only this race's small callbacks until it settles.
export const settleWithin = async (
  work: Promise<unknown>,
  timeoutMs: number = PREPARE_TIMEOUT_MS
): Promise<void> => {
  const deadline = Promise.withResolvers<undefined>();
  const timer = setTimeout(() => deadline.resolve(undefined), timeoutMs);
  try {
    await Promise.race([work, deadline.promise]);
  } catch {
    // A preparer that failed is done too: the render draws what it has
  } finally {
    clearTimeout(timer);
  }
};

export const nextFrame = (): Promise<undefined> => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  requestAnimationFrame(() => resolve(undefined));
  return promise;
};

// Loads, then paints: everything the document draws loads (each preparer
// within its own wait), React gets a frame to commit what loaded, and the
// paints that started wait at most PREPARE_TIMEOUT_MS more
export const prepareForRender = async (
  document: DesignDocument
): Promise<void> => {
  await Promise.all(preparers.map((prepare) => prepare(document)));
  // Let React commit, and Konva redraw, anything that just finished loading
  await nextFrame();
  await settleWithin(Promise.all(paintWaiters.map((wait) => wait(document))));
  await nextFrame();
};
