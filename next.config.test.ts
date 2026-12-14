// Regression test for 089e14b (fix(seo)): production also answered on
// orcanva.vercel.app with the same pages, a duplicate site to search
// engines. Every page there must move to the same path on www for good,
// while /api/ stays so editors open on the old address keep saving.
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import { afterAll, describe, expect, it, vi } from "vitest";

const VERCEL_HOST = "orcanva.vercel.app";

// SITE_URL is read when next.config loads; clear it so the default applies
vi.stubEnv("SITE_URL", "");
const { default: nextConfig } = await import("@/next.config");
afterAll(() => {
  vi.unstubAllEnvs();
});

const vercelRedirect = async () => {
  const redirects = (await nextConfig.redirects?.()) ?? [];
  return redirects.find((redirect) =>
    redirect.has?.some(
      (condition) =>
        condition.type === "host" && condition.value === VERCEL_HOST
    )
  );
};

describe("next.config redirects", () => {
  it("moves pages on the Vercel host to the same path on www, permanently", async () => {
    const redirect = await vercelRedirect();
    expect(redirect).toBeDefined();
    expect(redirect?.permanent).toBe(true);
    expect(redirect?.destination).toBe("https://www.orcanva.app/:path*");
    // Only the host decides: no header, cookie or query condition on top
    expect(redirect?.has).toEqual([{ type: "host", value: VERCEL_HOST }]);
  });

  it("matches every page but leaves the API on the old address", async () => {
    const redirect = await vercelRedirect();
    // The same options Next uses for redirect sources (router-utils/filesystem)
    const matches = getPathMatch(redirect?.source ?? "", {
      removeUnnamedParams: true,
      strict: true,
    });
    // The captured path is what :path* fills in on www
    expect(matches("/")).toEqual({ path: "" });
    expect(matches("/studio")).toEqual({ path: "studio" });
    expect(matches("/design/abc123")).toEqual({ path: "design/abc123" });
    expect(matches("/robots.txt")).toEqual({ path: "robots.txt" });
    for (const path of ["/api/designs", "/api/designs/abc123/save"]) {
      expect(matches(path), path).toBe(false);
    }
  });
});
