import { describe, expect, it, vi } from "vitest";

import { goToSignUp } from "@/components/landing/handoff-flow";
import type { Stashed } from "@/components/landing/handoff-flow";
import {
  createLatestRequest,
  createObjectUrlKeeper,
  nextRestoring,
  restorePicture,
  startChoice,
} from "@/components/landing/picture-requests";
import type { Chosen, Restoring } from "@/components/landing/picture-requests";

describe("latest request", () => {
  it("lands only the newest of overlapping requests", () => {
    const requests = createLatestRequest();
    const large = requests.start();
    const small = requests.start();
    // The small picture decodes first and shows; the large one, finishing
    // last, must not replace it
    expect(small()).toBe(true);
    expect(large()).toBe(false);
  });

  it("lands nothing in flight once cancelled", () => {
    const requests = createLatestRequest();
    const pending = requests.start();
    requests.cancel();
    expect(pending()).toBe(false);
    expect(requests.start()()).toBe(true);
  });
});

// A stash read that settles when the test says
const pendingRead = <T>() => Promise.withResolvers<T | null>();
const notChosen = () => false;
const showsAnything = () => Promise.resolve(true);

describe("restoring a stashed picture", () => {
  it("shows it when nothing else was chosen", async () => {
    const requests = createLatestRequest();
    const shown: string[] = [];
    const result = await restorePicture(
      requests,
      () => Promise.resolve("stashed"),
      (picture, isLatest) => {
        if (isLatest()) {
          shown.push(picture);
        }
        return Promise.resolve(isLatest());
      }
    );
    expect(result).toBe("shown");
    expect(shown).toStrictEqual(["stashed"]);
  });

  it("loses to a picture chosen while the stash is read", async () => {
    const requests = createLatestRequest();
    const read = pendingRead<string>();
    const shown: string[] = [];
    const restoring = restorePicture(
      requests,
      () => read.promise,
      (picture) => {
        shown.push(picture);
        return Promise.resolve(true);
      }
    );
    // The viewer picks another picture before IndexedDB answers
    const chosen = requests.start();
    read.resolve("stashed");
    expect(await restoring).toBe("superseded");
    expect(shown).toStrictEqual([]);
    expect(chosen()).toBe(true);
  });

  it("loses to a picture chosen while it decodes", async () => {
    const requests = createLatestRequest();
    let chosen = notChosen;
    const result = await restorePicture(
      requests,
      () => Promise.resolve("stashed"),
      (_picture, isLatest) => {
        chosen = requests.start();
        return Promise.resolve(isLatest());
      }
    );
    expect(result).toBe("superseded");
    expect(chosen()).toBe(true);
  });

  it("says the picture is missing when there's none, the read fails, or it won't open", async () => {
    expect(
      await restorePicture(
        createLatestRequest(),
        () => Promise.resolve(null),
        showsAnything
      )
    ).toBe("missing");
    expect(
      await restorePicture(
        createLatestRequest(),
        () => Promise.reject(new Error("no IndexedDB")),
        showsAnything
      )
    ).toBe("missing");
    expect(
      await restorePicture(
        createLatestRequest(),
        () => Promise.resolve("broken"),
        () => Promise.resolve(false)
      )
    ).toBe("missing");
  });
});

// The mockup tool back from signing up: the stash is read while the viewer
// may choose a picture of their own, and "Use in a design" waits while
// `state` is "waiting". Each settles the way the tool does.
const backFromSigningUp = () => {
  const requests = createLatestRequest();
  const read = pendingRead<string>();
  let state: Restoring = "waiting";
  const restore = async () => {
    const result = await restorePicture(
      requests,
      () => read.promise,
      (_picture, isLatest) => Promise.resolve(isLatest())
    );
    state = nextRestoring(state, { from: "restoration", result });
  };
  const restoration = restore();
  return {
    // A picture the viewer chooses, which opens as `opens` says unless a
    // later one overtook it
    choose: (opens: boolean) => {
      const isLatest = requests.start();
      return () => {
        let result: Chosen = opens ? "shown" : "failed";
        if (!isLatest()) {
          result = "superseded";
        }
        state = nextRestoring(state, { from: "choice", result });
      };
    },
    finishRead: async (picture: string | null) => {
      read.resolve(picture);
      await restoration;
    },
    state: () => state,
  };
};

describe("waiting for a stashed picture", () => {
  it("stops waiting when a picture chosen meanwhile won't open", async () => {
    const page = backFromSigningUp();
    // A pasted PNG that won't decode, before IndexedDB answers
    const settle = page.choose(false);
    settle();
    expect(page.state()).toBe("failed");
    await page.finishRead("stashed");
    expect(page.state()).toBe("failed");
  });

  it("stops waiting when a picture chosen meanwhile won't open after the read", async () => {
    const page = backFromSigningUp();
    const settle = page.choose(false);
    await page.finishRead("stashed");
    // Overtaken, the restoration leaves the wait to the choice
    expect(page.state()).toBe("waiting");
    settle();
    expect(page.state()).toBe("failed");
  });

  it("hands on a picture chosen meanwhile that shows", async () => {
    const page = backFromSigningUp();
    const settle = page.choose(true);
    await page.finishRead("stashed");
    settle();
    expect(page.state()).toBe("done");
  });

  it("keeps waiting while an overtaken choice settles", async () => {
    const page = backFromSigningUp();
    const first = page.choose(false);
    const second = page.choose(true);
    first();
    expect(page.state()).toBe("waiting");
    second();
    await page.finishRead("stashed");
    expect(page.state()).toBe("done");
  });

  it("shows the stashed picture, or says it's lost, when nothing overtakes it", async () => {
    const shown = backFromSigningUp();
    await shown.finishRead("stashed");
    expect(shown.state()).toBe("done");
    const lost = backFromSigningUp();
    await lost.finishRead(null);
    expect(lost.state()).toBe("lost");
  });

  it("leaves the wait to a restoration run again", () => {
    // Strict Mode runs the effect twice: the first run is overtaken by the
    // second, which decides
    let state: Restoring = "waiting";
    state = nextRestoring(state, { from: "restoration", result: "superseded" });
    expect(state).toBe("waiting");
    state = nextRestoring(state, { from: "restoration", result: "shown" });
    expect(state).toBe("done");
  });

  it("says a picture chosen once the wait is over won't open", () => {
    expect(nextRestoring("lost", { from: "choice", result: "failed" })).toBe(
      "failed"
    );
    expect(nextRestoring("failed", { from: "choice", result: "shown" })).toBe(
      "done"
    );
    // A restoration can't land once the wait is over
    expect(
      nextRestoring("failed", { from: "restoration", result: "shown" })
    ).toBe("failed");
  });
});

const fakeUrls = () => {
  let next = 0;
  const alive = new Set<string>();
  return {
    alive,
    create: () => {
      next += 1;
      const url = `blob:${next}`;
      alive.add(url);
      return url;
    },
    revoke: (url: string) => {
      alive.delete(url);
    },
  };
};

describe("object URL keeper", () => {
  it("keeps one URL alive, and none once closed", () => {
    const urls = fakeUrls();
    const keeper = createObjectUrlKeeper(urls);
    keeper.show(new Blob(["a"]));
    const second = keeper.show(new Blob(["b"]));
    expect([...urls.alive]).toStrictEqual([second]);
    keeper.close();
    expect(urls.alive.size).toBe(0);
  });

  it("leaves no URL alive for a picture shown after closing", () => {
    const urls = fakeUrls();
    const keeper = createObjectUrlKeeper(urls);
    keeper.close();
    keeper.show(new Blob(["late"]));
    expect(urls.alive.size).toBe(0);
  });

  it("keeps URLs again once reopened", () => {
    const urls = fakeUrls();
    const keeper = createObjectUrlKeeper(urls);
    keeper.close();
    keeper.open();
    const url = keeper.show(new Blob(["a"]));
    expect([...urls.alive]).toStrictEqual([url]);
  });
});

describe("a picture the viewer chooses", () => {
  it("starts as the newest picture being opened", () => {
    const opening = createLatestRequest();
    const signingUp = createLatestRequest();
    const earlier = opening.start();
    const chosen = startChoice(opening, signingUp);
    expect(earlier()).toBe(false);
    expect(chosen()).toBe(true);
  });

  it("drops a guest's sign-up at once, before the new picture decodes", async () => {
    const opening = createLatestRequest();
    const signingUp = createLatestRequest();
    const stash = Promise.withResolvers<Stashed>();
    const go = vi.fn<() => void>();
    const leaving = goToSignUp({
      go,
      isCurrent: signingUp.start(),
      stash: () => stash.promise,
    });
    // A replacement is dropped, and the old picture's stash finishes while
    // it's still decoding: only starting it has happened
    startChoice(opening, signingUp);
    stash.resolve("stashed");
    expect(await leaving).toBe("dropped");
    expect(go).not.toHaveBeenCalled();
  });
});
