import { describe, expect, it } from "vitest";

import {
  DEVICE_PARAM,
  HANDOFF_PARAM,
  MOCKUP_PARAM,
  USE_PARAM,
  mockupDesignPath,
  mockupPagePath,
  newDesignPath,
} from "@/lib/routes";

const paramsOf = (path: string) => new URL(path, "https://x.test").searchParams;

describe("newDesignPath", () => {
  it("opens a preset, with a template when given", () => {
    expect(newDesignPath("instagram-post")).toBe("/new/instagram-post");
    expect(newDesignPath("instagram-post", "a b")).toBe(
      "/new/instagram-post?template=a%20b"
    );
  });
});

describe("mockupPagePath", () => {
  it("links a device", () => {
    expect(mockupPagePath("phone-front")).toBe("/mockups?device=phone-front");
  });

  it("reopens Use in a design with the stashed picture's token", () => {
    const params = paramsOf(
      mockupPagePath("laptop-angle", { handoff: "t-1", use: true })
    );
    expect(params.get(DEVICE_PARAM)).toBe("laptop-angle");
    expect(params.get(USE_PARAM)).toBe("1");
    expect(params.get(HANDOFF_PARAM)).toBe("t-1");
  });

  it("leaves out what it isn't given", () => {
    const params = paramsOf(mockupPagePath("phone-front", { use: false }));
    expect(params.has(USE_PARAM)).toBe(false);
    expect(params.has(HANDOFF_PARAM)).toBe(false);
  });
});

describe("mockupDesignPath", () => {
  it("names the device and the handoff, which the editor needs to act", () => {
    const path = mockupDesignPath("d1", "phone-front", "t-2");
    expect(new URL(path, "https://x.test").pathname).toBe("/design/d1");
    const params = paramsOf(path);
    expect(params.get(MOCKUP_PARAM)).toBe("phone-front");
    expect(params.get(HANDOFF_PARAM)).toBe("t-2");
  });
});
