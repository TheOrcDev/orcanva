// Regression test for 7973966 (fix(seo)): the proxy ran Neon Auth's
// middleware on every page, and that middleware sends any path outside its
// public routes to sign-in, so /robots.txt, /sitemap.xml and every mistyped
// URL answered 307 to /auth/sign-in. Only the routes that read the session
// may reach the middleware.
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { middleware } = vi.hoisted(() => ({
  middleware: vi.fn(async () => {}),
}));

vi.mock("@/lib/auth/server", () => ({
  getAuth: () => ({ middleware: () => middleware }),
}));

const { proxy } = await import("@/proxy");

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

  it.each([
    "/",
    "/studio",
    "/studio/private",
    "/design/abc123",
    "/settings",
    "/auth/sign-in",
  ])(
    "runs the auth middleware on %s, which reads the session",
    async (path) => {
      await proxy(request(path));
      expect(middleware).toHaveBeenCalledOnce();
    }
  );

  it("leaves Server Actions to check the session themselves", async () => {
    await proxy(request("/studio", { "next-action": "abc" }));
    expect(middleware).not.toHaveBeenCalled();
  });
});
