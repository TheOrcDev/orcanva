import { describe, expect, it } from "vitest";

import {
  createLatestRequest,
  createObjectUrlKeeper,
  restorePicture,
} from "@/components/landing/picture-requests";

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
