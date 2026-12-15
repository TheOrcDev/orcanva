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
