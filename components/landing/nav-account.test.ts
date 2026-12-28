// PR #39 review: each marketing page mounts its own nav, and a new one hid
// the avatar (or "Sign in") until the page had loaded and gone idle, though
// the session was already known. Rendering to a string shows what a mount
// draws first, before any effect.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({
  current: { data: null, isPending: true } as {
    data: { user: { email: string; name: string } } | null;
    isPending: boolean;
  },
}));

vi.mock("@/lib/auth/client", () => ({
  authClient: { useSession: () => session.current },
}));

const signedInAs = (name: string) => ({
  data: { user: { email: "orc@example.com", name } },
  isPending: false,
});
const GUEST = { data: null, isPending: false };

// Fresh modules each time, as a full page load has
const openSite = async () => {
  vi.resetModules();
  const { NavAccount } = await import("@/components/landing/nav-account");
  const { loadNavSession } =
    await import("@/components/landing/load-nav-session");
  return {
    loadNavSession,
    mount: () => renderToStaticMarkup(createElement(NavAccount)),
  };
};

beforeEach(() => {
  session.current = GUEST;
});

describe("NavAccount", () => {
  it("holds the space for Sign in until the session script is there", async () => {
    const { mount } = await openSite();
    session.current = signedInAs("Grom");
    const html = mount();
    expect(html).toContain("Sign in");
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain("Grom");
  });

  it("shows the avatar, or Sign in, from the first render of the next page", async () => {
    const { loadNavSession, mount } = await openSite();
    await loadNavSession();
    session.current = signedInAs("Grom");
    expect(mount()).toContain("Account: Grom");
    session.current = GUEST;
    expect(mount()).toContain("Sign in");
    expect(mount()).not.toContain("aria-hidden");
  });

  it("only ever shows who the auth client says is signed in", async () => {
    const { loadNavSession, mount } = await openSite();
    await loadNavSession();
    session.current = signedInAs("Grom");
    mount();
    session.current = signedInAs("Thrall");
    expect(mount()).toContain("Account: Thrall");
    expect(mount()).not.toContain("Grom");
    session.current = { data: null, isPending: true };
    expect(mount()).not.toContain("Thrall");
  });
});
