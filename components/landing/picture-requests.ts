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
