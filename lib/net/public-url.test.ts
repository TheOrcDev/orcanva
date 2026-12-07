import { describe, expect, it } from "vitest";

import {
  assertPublicHttpsUrl,
  isBlockedHostname,
  isBlockedIp,
} from "@/lib/net/public-url";

describe("isBlockedIp", () => {
  it("blocks loopback, private and link-local addresses", () => {
    for (const ip of [
      "127.0.0.1",
      "10.0.0.4",
      "192.168.1.1",
      "172.16.0.1",
      "169.254.169.254",
      "0.0.0.0",
      "::1",
      "fc00::1",
      "fe80::1",
      "::ffff:127.0.0.1",
    ]) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
  });

  it("allows public unicast addresses", () => {
    expect(isBlockedIp("1.1.1.1")).toBe(false);
    expect(isBlockedIp("8.8.8.8")).toBe(false);
  });
});

describe("assertPublicHttpsUrl", () => {
  it("accepts a public https URL", () => {
    expect(assertPublicHttpsUrl("https://example.com/logo.png").hostname).toBe(
      "example.com"
    );
  });

  it("refuses http, credentials, and private hosts", () => {
    expect(() => assertPublicHttpsUrl("http://example.com/a.png")).toThrow(
      /https/u
    );
    expect(() =>
      assertPublicHttpsUrl("https://user:pass@example.com/a.png")
    ).toThrow(/credentials/u);
    expect(() => assertPublicHttpsUrl("https://localhost/a.png")).toThrow(
      /private/u
    );
    expect(() => assertPublicHttpsUrl("https://127.0.0.1/a.png")).toThrow(
      /private/u
    );
    expect(isBlockedHostname("169.254.169.254")).toBe(true);
  });
});
