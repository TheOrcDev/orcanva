// Regression test for 7973966 (fix(seo)): the proxy ran Neon Auth's
// middleware on every page, and that middleware sends any path outside its
// public routes to sign-in, so /robots.txt, /sitemap.xml and every mistyped
// URL answered 307 to /auth/sign-in. Only the routes that read the session
// may reach the middleware, and each of those must be one of its public
// routes, or signed-out visitors are sent to sign-in there too.
import type { ProxyMatcher } from "next/dist/build/analysis/get-page-static-info";
import { getMiddlewareRouteMatcher } from "next/dist/shared/lib/router/utils/middleware-route-matcher";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { createdWith, middleware } = vi.hoisted(() => ({
  // Every options object the proxy builds the middleware with. The proxy
  // builds it once and keeps it, so this is not cleared between tests.
  createdWith: [] as { publicRoutes: string[] }[],
  middleware: vi.fn(async () => {}),
}));

vi.mock("@/lib/auth/server", () => ({
  getAuth: () => ({
    middleware: (options: { publicRoutes: string[] }) => {
      createdWith.push(options);
      return middleware;
    },
  }),
}));

const { config, proxy } = await import("@/proxy");

// Not in Next's type declarations, but it is how Next compiles a proxy's
// `config.matcher` (build/analysis/get-page-static-info)
const { getMiddlewareMatchers } =
  (await import("next/dist/build/analysis/get-page-static-info")) as unknown as {
    getMiddlewareMatchers: (
      matcher: string[],
      nextConfig: object
    ) => ProxyMatcher[];
  };

const SESSION_PATHS = [
  "/",
  "/studio",
  "/studio/private",
  "/design/abc123",
  "/settings",
  "/new/youtube-thumbnail",
  "/auth/sign-in",
];

const request = (path: string, headers?: Record<string, string>) =>
  new NextRequest(new URL(path, "https://www.orcanva.app"), { headers });

describe("proxy", () => {
  beforeEach(() => {
    middleware.mockClear();
  });

  it.each([
    "/robots.txt",
    "/sitemap.xml",
    "/no-such-page",
    "/studio-not-a-route",
    "/designs",
  ])("lets %s skip the auth middleware", async (path) => {
    await proxy(request(path));
    expect(middleware).not.toHaveBeenCalled();
  });

  it.each(SESSION_PATHS)(
    "runs the auth middleware on %s, which reads the session",
    async (path) => {
      await proxy(request(path));
      expect(middleware).toHaveBeenCalledOnce();
    }
  );

  it("makes every session route public, so the middleware never sends it to sign-in", async () => {
    await proxy(request("/studio"));
    const [options] = createdWith;
    expect(options?.publicRoutes).toEqual(
      expect.arrayContaining([
        "/",
        "/studio",
        "/design",
        "/settings",
        "/new",
        "/auth",
      ])
    );
  });

  it("leaves Server Actions to check the session themselves", async () => {
    await proxy(request("/studio", { "next-action": "abc" }));
    expect(middleware).not.toHaveBeenCalled();
  });
});

describe("proxy config.matcher", () => {
  // Next's own runtime matcher, which builds each RegExp without the "u"
  // flag; the matcher has no has/missing conditions, so it never reads the
  // request or query
  const matches = getMiddlewareRouteMatcher(
    getMiddlewareMatchers(config.matcher, {})
  );
  const matched = (path: string) => matches(path, {} as never, {});

  it.each(SESSION_PATHS)("sends %s through the proxy", (path) => {
    expect(matched(path)).toBe(true);
  });

  it.each([
    "/api/designs",
    "/api/designs/abc123/save",
    "/_next/static/chunks/main.js",
    "/favicon.ico",
    "/opengraph-image-abc123",
  ])("keeps %s out of the proxy", (path) => {
    expect(matched(path)).toBe(false);
  });

  // Added after the fix, with the graphics tab (968fb6f) and template
  // photos (0aa367f): static files that must not pay for a proxy call
  it.each(["/graphics/catalog.json", "/template-files/preview.webp"])(
    "keeps the static file %s out of the proxy",
    (path) => {
      expect(matched(path)).toBe(false);
    }
  );
});
