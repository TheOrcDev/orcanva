import type { DesignDocument } from "@/lib/document/schema";
import { PREPARE_TIMEOUT_MS, registerPaintWaiter } from "@/lib/export/prepare";

// Recomputes photo effects at most once per frame, and keeps track of
// photos whose effects aren't drawn for their current settings yet, so
// exports and thumbnails can wait for them. Each owner's work can carry a
// tag (the element it's for), so an export waits only for the work of the
// page it draws.

// Runs one owner's work: true when done, false to try again next frame
// (its photo node isn't ready)
type EffectsWork = () => boolean;

interface EffectsScheduler {
  // Does the owner's latest work on the next frame (earlier requests in
  // the same frame are dropped). `tag`: what the work is for.
  request: (owner: object, work: EffectsWork, tag?: string) => void;
  // The owner can't be worked on yet (its photo is loading) but will be
  hold: (owner: object, tag?: string) => void;
  // Nothing left to do for the owner
  release: (owner: object) => void;
  // Resolves once nothing is queued or held, or after `timeoutMs`. With
  // `tags`, only work tagged with one of them (or untagged) counts.
  settled: (timeoutMs: number, tags?: ReadonlySet<string>) => Promise<void>;
  // Owners it still keeps anything for (none once their work is done,
  // released, or given up on)
  readonly kept: number;
}

interface Waiter {
  tags: ReadonlySet<string> | undefined;
  resolve: () => void;
  // Its timeout, cleared when the work settles first
  timer?: ReturnType<typeof setTimeout>;
}

// A photo that never becomes ready stops being retried after this many
// frames (about two seconds)
export const MAX_RETRIES = 120;

export const createEffectsScheduler = (
  requestFrame: (run: () => void) => void
): EffectsScheduler => {
  const queued = new Map<object, EffectsWork>();
  const held = new Set<object>();
  const retries = new Map<object, number>();
  // What each queued or held owner's work is for; untagged work counts for
  // every wait
  const ownerTags = new Map<object, string>();
  let framed = false;
  let waiters: Waiter[] = [];

  const counts = (owner: object, tags: ReadonlySet<string> | undefined) => {
    const tag = ownerTags.get(owner);
    return tags === undefined || tag === undefined || tags.has(tag);
  };

  const busyFor = (tags: ReadonlySet<string> | undefined): boolean => {
    for (const owner of queued.keys()) {
      if (counts(owner, tags)) {
        return true;
      }
    }
    for (const owner of held) {
      if (counts(owner, tags)) {
        return true;
      }
    }
    return false;
  };

  const settle = () => {
    if (waiters.length === 0) {
      return;
    }
    const still: Waiter[] = [];
    for (const waiter of waiters) {
      if (busyFor(waiter.tags)) {
        still.push(waiter);
      } else {
        clearTimeout(waiter.timer);
        waiter.resolve();
      }
    }
    waiters = still;
  };

  const tagOwner = (owner: object, tag: string | undefined) => {
    if (tag === undefined) {
      ownerTags.delete(owner);
    } else {
      ownerTags.set(owner, tag);
    }
  };

  const flush = () => {
    framed = false;
    const due = [...queued];
    queued.clear();
    for (const [owner, work] of due) {
      let finished = true;
      try {
        finished = work();
      } catch {
        // A failed recompute draws nothing; it mustn't hold up exports
      }
      const tries = (retries.get(owner) ?? 0) + 1;
      if (finished || tries >= MAX_RETRIES) {
        retries.delete(owner);
        // Unless the work asked for more (hold or request) as it ran
        if (!(queued.has(owner) || held.has(owner))) {
          ownerTags.delete(owner);
        }
      } else {
        retries.set(owner, tries);
        queued.set(owner, work);
      }
    }
    if (queued.size > 0) {
      framed = true;
      requestFrame(flush);
    }
    settle();
  };

  return {
    hold: (owner, tag) => {
      queued.delete(owner);
      retries.delete(owner);
      held.add(owner);
      tagOwner(owner, tag);
      // A tag that moved off a waited-for page frees that wait
      settle();
    },
    get kept() {
      return new Set([
        ...queued.keys(),
        ...held,
        ...ownerTags.keys(),
        ...retries.keys(),
      ]).size;
    },
    release: (owner) => {
      queued.delete(owner);
      retries.delete(owner);
      held.delete(owner);
      ownerTags.delete(owner);
      settle();
    },
    request: (owner, work, tag) => {
      held.delete(owner);
      retries.delete(owner);
      queued.set(owner, work);
      tagOwner(owner, tag);
      settle();
      if (!framed) {
        framed = true;
        requestFrame(flush);
      }
    },
    settled: (timeoutMs, tags) => {
      if (!busyFor(tags)) {
        return Promise.resolve();
      }
      const { promise, resolve } = Promise.withResolvers<undefined>();
      const waiter: Waiter = { resolve: () => resolve(undefined), tags };
      waiter.timer = setTimeout(() => {
        // Gone from the list, so a wait that timed out keeps nothing
        waiters = waiters.filter((other) => other !== waiter);
        resolve(undefined);
      }, timeoutMs);
      waiters.push(waiter);
      return promise;
    },
  };
};

// The ids of the document's elements: the tags of the work its page waits
// for
export const elementIds = (document: DesignDocument): ReadonlySet<string> =>
  new Set(document.elements.map((element) => element.id));

export const photoEffectsScheduler = createEffectsScheduler((run) => {
  requestAnimationFrame(run);
});

// After the pictures (a late one still needs its effects painted), and only
// for the photos on the page being drawn: another page's stalled photo
// doesn't hold up this one
registerPaintWaiter((document) =>
  photoEffectsScheduler.settled(PREPARE_TIMEOUT_MS, elementIds(document))
);
