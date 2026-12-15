import type { DesignDocument } from "@/lib/document/schema";
import { findElement } from "@/lib/editor/document-ops";
import { selectDocument } from "@/lib/editor/store";
import type { EditorStore, EditorStoreApi } from "@/lib/editor/store";
import { findDevice } from "@/lib/mockups/catalog";

// Code fetched once, shared by everything waiting for it. A fetch that
// fails is tried again by the next `load`.
export interface Preload<T = unknown> {
  done: () => boolean;
  load: () => Promise<void>;
  // Told once the code has arrived (useSyncExternalStore)
  subscribe: (listener: () => void) => () => void;
  // What arrived, or undefined until then
  value: () => T | undefined;
}

export const preloadOnce = <T>(fetch: () => Promise<T>): Preload<T> => {
  let loading: Promise<void> | undefined;
  let value: T | undefined;
  const listeners = new Set<() => void>();
  const run = async () => {
    try {
      value = await fetch();
    } catch (error) {
      loading = undefined;
      throw error;
    }
    for (const listener of listeners) {
      listener();
    }
  };
  return {
    done: () => value !== undefined,
    load: () => {
      loading ??= run();
      return loading;
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    value: () => value,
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

// Whether the parts of the controls (`parts`, here the overlay and the
// toolbar) are mounted on the page, so their keys and pinch are handled.
// Each part calls `mount` as it mounts and the returned function as it
// unmounts; `wait` is true once all are, or false after `ms`.
export interface Readiness {
  isReady: () => boolean;
  mount: (part: string) => () => void;
  wait: (ms: number) => Promise<boolean>;
}

export const readiness = (parts: readonly string[]): Readiness => {
  const mounted = new Map<string, number>();
  // Each waiting `wait`, with its timeout
  const waiters = new Map<
    (ready: boolean) => void,
    ReturnType<typeof setTimeout>
  >();
  const isReady = () => parts.every((part) => (mounted.get(part) ?? 0) > 0);
  const count = (part: string, step: number) => {
    mounted.set(part, (mounted.get(part) ?? 0) + step);
  };
  return {
    isReady,
    mount: (part) => {
      count(part, 1);
      if (isReady()) {
        for (const [wake, timer] of waiters) {
          clearTimeout(timer);
          wake(true);
        }
        waiters.clear();
      }
      return () => count(part, -1);
    },
    wait: (ms) => {
      if (isReady()) {
        return Promise.resolve(true);
      }
      const { promise, resolve } = Promise.withResolvers<boolean>();
      const timer = setTimeout(() => {
        waiters.delete(resolve);
        resolve(false);
      }, ms);
      waiters.set(resolve, timer);
      return promise;
    },
  };
};

// What a mockup's adjustment waits for: its code, then its overlay and
// toolbar on the page (not started if they aren't within `timeoutMs`)
export interface AdjustControls {
  code: Preload;
  mounted: Readiness;
  timeoutMs: number;
}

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

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, index) => id === b[index]);

// What the person did meanwhile that drops a waiting adjustment: another
// selection, or a crop, erase, page crop, comment mode or version preview
// started (or ended)
const interrupts = (state: EditorStore, before: EditorStore) =>
  !sameIds(state.selectedIds, before.selectedIds) ||
  state.cropTargetId !== before.cropTargetId ||
  state.eraseTargetId !== before.eraseTargetId ||
  state.pageCrop !== before.pageCrop ||
  state.commentMode !== before.commentMode ||
  state.previewVersionId !== before.previewVersionId;

// The adjustment waiting on each store, so a later request drops it
const waiting = new WeakMap<EditorStoreApi, () => void>();

// One waiting request: `cancelled` settles (false) once it's dropped, by
// the store changing, `signal` (Escape) or a later request
const watchRequest = (store: EditorStoreApi, signal?: AbortSignal) => {
  const { promise, resolve } = Promise.withResolvers<false>();
  let live = true;
  const cancel = () => {
    live = false;
    resolve(false);
  };
  waiting.set(store, cancel);
  const unsubscribe = store.subscribe((state, before) => {
    if (interrupts(state, before)) {
      cancel();
    }
  });
  signal?.addEventListener("abort", cancel);
  if (signal?.aborted) {
    cancel();
  }
  return {
    cancelled: promise,
    live: () => live,
    stop: () => {
      unsubscribe();
      signal?.removeEventListener("abort", cancel);
      if (waiting.get(store) === cancel) {
        waiting.delete(store);
      }
    },
  };
};

// Whether `deadline` (a performance.now() time) has passed. The timer that
// gives up can run late (a busy main thread), so readiness checks this too.
const pastDeadline = (deadline: number) => performance.now() > deadline;

// The code, then the overlay and toolbar, by `deadline`: a chunk arriving
// late (or never) doesn't start crop mode, nor does readiness that comes
// after the deadline while its timer is still held up
const controlsReady = async (controls: AdjustControls, deadline: number) => {
  const expired = Promise.withResolvers<false>();
  const timer = setTimeout(() => expired.resolve(false), controls.timeoutMs);
  const ready = async () => {
    try {
      await controls.code.load();
    } catch {
      return false;
    }
    if (pastDeadline(deadline)) {
      return false;
    }
    const mounted = await controls.mounted.wait(
      Math.max(0, deadline - performance.now())
    );
    return mounted && !pastDeadline(deadline);
  };
  try {
    return await Promise.race([ready(), expired.promise]);
  } finally {
    clearTimeout(timer);
  }
};

// Starts crop mode on an element. For a mockup it waits until its overlay
// and toolbar (`controls`, loaded apart from the editor) are mounted, so
// Escape, the toolbar and pinching the picture work from the start. A wait
// is dropped when the selection changes, something else starts, `signal`
// aborts (Escape) or another start comes; it never selects anything back.
// True when it started.
export const startAdjusting = async (
  store: EditorStoreApi,
  id: string,
  controls: AdjustControls,
  signal?: AbortSignal
): Promise<boolean> => {
  waiting.get(store)?.();
  // Another element's crop under way is kept first, as startCrop does, so
  // this one isn't refused as busy while it waits for its controls
  const { cropTargetId } = store.getState();
  if (cropTargetId !== null && cropTargetId !== id) {
    store.getState().finishCrop(true);
  }
  const element = findElement(selectDocument(store.getState()), id);
  if (element?.type !== "mockup" || controls.mounted.isReady()) {
    store.getState().startCrop(id);
    return true;
  }
  // Monotonic, from the request: one deadline for the download and mount
  const deadline = performance.now() + controls.timeoutMs;
  const request = watchRequest(store, signal);
  try {
    const ready = await Promise.race([
      request.cancelled,
      controlsReady(controls, deadline),
    ]);
    const startable =
      ready &&
      !pastDeadline(deadline) &&
      request.live() &&
      stillAdjustable(store.getState(), id);
    if (!startable) {
      return false;
    }
  } finally {
    request.stop();
  }
  store.getState().startCrop(id);
  return true;
};
