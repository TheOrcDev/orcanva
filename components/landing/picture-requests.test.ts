import { describe, expect, it } from "vitest";

import {
  createLatestRequest,
  createObjectUrlKeeper,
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
