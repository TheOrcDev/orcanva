import { describe, expect, it } from "vitest";

import { mockupDownloadName } from "@/lib/mockups/download-name";

describe("mockup download name", () => {
  it("uses the picture's name and the device id", () => {
    expect(mockupDownloadName("photo.jpg", "phone-front")).toBe(
      "photo-phone-front.png"
    );
  });

  it("uses image when the name is only an extension", () => {
    expect(mockupDownloadName(".png", "laptop-angle")).toBe(
      "image-laptop-angle.png"
    );
  });
});
