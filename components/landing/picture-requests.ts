// Bookkeeping for the pictures a landing tool opens, kept apart from React
// so it can be tested on its own.

// Only the newest of overlapping requests lands, and none after its owner
// went away. `start()` begins one and returns whether it's still the one
// to show: a big picture that finishes decoding after a smaller one chosen
// later doesn't replace it. `cancel()` drops whatever is in flight (on
// unmount, or when the tool resets).
export const createLatestRequest = () => {
  let latest = 0;
  return {
    cancel: () => {
      latest += 1;
    },
    start: (): (() => boolean) => {
      latest += 1;
      const mine = latest;
      return () => mine === latest;
    },
  };
};

type LatestRequest = ReturnType<typeof createLatestRequest>;

// Starts opening a picture the viewer chose (picked, dropped or pasted) as
// the newest of `opening`, and drops what `replaced` has in flight for the
// picture showing (a guest's sign-up stashing it) at once, as it's chosen:
// dropped only once the new one decodes, a stash finishing meanwhile would
// still leave with the old picture.
export const startChoice = (
  opening: LatestRequest,
  replaced: LatestRequest
): (() => boolean) => {
  replaced.cancel();
  return opening.start();
};

// How taking back a stashed picture ended: it shows, it's gone (nothing
// was stashed, it couldn't be read, or it won't open), or a picture chosen
// meanwhile (or the tool going away) overtook it
type Restored = "shown" | "missing" | "superseded";

// Takes back a stashed picture as one of `requests`, registered before the
// stash is read, so a picture chosen while it's read wins and the restored
// one doesn't replace it. `take` reads it (null: none); `show` opens it,
// checking `isLatest` before it lands, and says whether it showed.
export const restorePicture = async <Picture>(
  requests: LatestRequest,
  take: () => Promise<Picture | null>,
  show: (picture: Picture, isLatest: () => boolean) => Promise<boolean>
): Promise<Restored> => {
  const isLatest = requests.start();
  const picture = await take().catch(() => null);
  if (!isLatest()) {
    return "superseded";
  }
  if (picture === null) {
    return "missing";
  }
  if (await show(picture, isLatest)) {
    return "shown";
  }
  return isLatest() ? "missing" : "superseded";
};

// How a picture the viewer chose (picked, dropped or pasted) ended: it
// shows, it won't open, or a picture chosen later (or the tool going away)
// overtook it
export type Chosen = "shown" | "failed" | "superseded";

// Where "Use in a design" stands with the picture it takes back after
// signing up: "waiting" for it, "done" (a picture shows: the stashed one,
// or one chosen meanwhile, which is the one to hand on), "lost" (the
// stashed one didn't come back) or "failed" (a picture chosen meanwhile
// overtook it and won't open). Only "waiting" holds the dialog's choices.
export type Restoring = "waiting" | "done" | "lost" | "failed";

export type RestoringEvent =
  | { from: "restoration"; result: Restored }
  | { from: "choice"; result: Chosen };

// The next state on how a restoration or a choice ended. An overtaken
// restoration leaves the state to what overtook it: a choice, which ends
// the wait however it ends, or the restoration run again (Strict Mode).
// Once the wait is over, a choice that won't open still says so, since the
// stashed picture is gone either way.
export const nextRestoring = (
  current: Restoring,
  event: RestoringEvent
): Restoring => {
  if (event.result === "superseded") {
    return current;
  }
  if (event.from === "choice") {
    return event.result === "shown" ? "done" : "failed";
  }
  if (current !== "waiting") {
    return current;
  }
  return event.result === "shown" ? "done" : "lost";
};

// One blob URL alive at a time: showing the next revokes the last, and
// closing revokes it too. A picture shown after closing (a decode that
// finished as the page went) gets a URL that's revoked at once, since
// nothing is left to revoke it later.
export const createObjectUrlKeeper = ({
  create = (blob: Blob) => URL.createObjectURL(blob),
  revoke = (url: string) => URL.revokeObjectURL(url),
} = {}) => {
  let shown: string | null = null;
  let open = true;
  return {
    close: () => {
      if (shown) {
        revoke(shown);
      }
      shown = null;
      open = false;
    },
    // Again after `close`, as Strict Mode remounts
    open: () => {
      open = true;
    },
    show: (blob: Blob): string => {
      if (shown) {
        revoke(shown);
        shown = null;
      }
      const url = create(blob);
      if (open) {
        shown = url;
      } else {
        revoke(url);
      }
      return url;
    },
  };
};
